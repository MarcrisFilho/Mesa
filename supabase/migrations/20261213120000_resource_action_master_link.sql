begin;

-- Corrige o erro "Edge Function returned a non-2xx status code" ao mudar a
-- vida (PV/PE/SAN) de um personagem de jogador pelo Painel do Mestre.
-- O game-action já autorizava o mestre (load_resource_action_context_v1),
-- mas esta função só aceitava o dono da ficha pessoal e recusava a ação.
-- Única mudança em relação a 20261110120000_resource_integrity.sql: o bloco
-- de autorização da ficha pessoal.

create or replace function public.record_resource_action(
  p_actor uuid,
  p_command uuid,
  p_hash text,
  p_personal uuid,
  p_campaign_character uuid,
  p_key text,
  p_delta numeric,
  p_max numeric,
  p_reason text,
  p_revision bigint
)
returns public.game_actions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved public.game_actions%rowtype;
  old_row record;
  current_value numeric;
  next_value numeric;
  updated_revision bigint;
  dest_campaign uuid;
  actor_role text;
  allowed boolean;
begin
  -- Validar explicitamente NULL antes de usar comparações e GREATEST/LEAST.
  -- No PostgreSQL, GREATEST(0, NULL) devolve 0, não NULL.
  if p_actor is null
     or p_command is null
     or p_hash is null
     or p_hash !~ '^[0-9a-f]{64}$'
     or p_key is null
     or p_delta is null
     or p_max is null
     or p_revision is null
  then
    raise exception 'Missing resource parameters';
  end if;

  if pg_catalog.num_nonnulls(p_personal, p_campaign_character) <> 1
     or p_key not in ('pv', 'pe', 'sanidade')
     or p_delta = 0
     or p_delta <> pg_catalog.trunc(p_delta)
     or pg_catalog.abs(p_delta) > 1000000
     or p_max < 0
     or p_max > 1000000000
     or p_revision < 0
     or pg_catalog.length(coalesce(p_reason, '')) > 240
     or p_delta::text in ('NaN', 'Infinity', '-Infinity')
     or p_max::text in ('NaN', 'Infinity', '-Infinity')
  then
    raise exception 'Invalid resource command';
  end if;

  -- Serializa reenvios do MESMO comando mesmo quando dois pedidos apontam
  -- para fichas diferentes. A trava dura somente até o fim da transação.
  -- A constraint UNIQUE (actor_id, command_id) deve ser verificada no esquema.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'mesa.resource.command:' || p_actor::text || ':' || p_command::text,
      0
    )
  );

  select * into saved
  from public.game_actions
  where actor_id = p_actor and command_id = p_command;

  if found then
    if saved.request_hash is distinct from p_hash then
      raise exception 'Command reused';
    end if;
    return saved;
  end if;

  -- Uma ficha por operação. O bloqueio de linha serializa comandos
  -- diferentes que alteram a mesma ficha.
  if p_personal is not null then
    select id, owner_id, revision, sheet_data
      into old_row
      from public.characters
     where id = p_personal
       for update;
  else
    select id, owner_id, revision, sheet_data, campaign_id
      into old_row
      from public.campaign_characters
     where id = p_campaign_character
       for update;
    dest_campaign := old_row.campaign_id;
  end if;

  if not found then
    raise exception 'Sheet unavailable';
  end if;

  -- Defesa adicional, inclusive para comandos legados que não utilizem
  -- a trava consultiva acima.
  select * into saved
  from public.game_actions
  where actor_id = p_actor and command_id = p_command;

  if found then
    if saved.request_hash is distinct from p_hash then
      raise exception 'Command reused';
    end if;
    return saved;
  end if;

  -- Defense in depth: authorize AGAIN under the database transaction.
  -- The caller is the trusted game-action backend, but never rely only on
  -- permissions validated before the RPC started.
  select a.role into actor_role
    from public.managed_accounts a
   where a.user_id = p_actor
     and a.active is true
     and a.must_change_password is false
   for share;
  if not found then
    raise exception 'Actor unavailable or not ready';
  end if;

  if p_personal is not null then
    allowed := old_row.owner_id = p_actor;
    -- O mestre da campanha também altera a ficha pessoal de um jogador
    -- vinculada (link 'live') a uma campanha dele, como já permite
    -- load_resource_action_context_v1. Sem isso o Painel do Mestre
    -- recebia "Unauthorized resource target" ao mudar PV/PE/SAN.
    if not allowed and actor_role in ('admin', 'master') then
      select true into allowed
        from public.campaign_characters link
        join public.campaigns c on c.id = link.campaign_id
       where link.source_character_id = p_personal
         and link.owner_id = old_row.owner_id
         and link.link_state = 'live'
         and c.owner_id = p_actor
       limit 1;
      allowed := coalesce(allowed, false);
    end if;
  else
    allowed := false;
    -- O dono da campanha só pode ser alterado por operação administrativa.
    -- Não travar a campanha aqui: a remoção de membro a trava antes da ficha,
    -- e inverter essa ordem criaria um deadlock com esta RPC.
    if actor_role in ('admin', 'master') then
      select true into allowed
        from public.campaigns c
       where c.id = dest_campaign and c.owner_id = p_actor;
      allowed := coalesce(allowed, false);
    end if;
    if not allowed and old_row.owner_id = p_actor then
      select true into allowed
        from public.campaign_members m
       where m.campaign_id = dest_campaign and m.user_id = p_actor;
      allowed := coalesce(allowed, false);
    end if;
  end if;
  if not coalesce(allowed, false) then
    raise exception 'Unauthorized resource target';
  end if;

  if old_row.revision is distinct from p_revision then
    raise exception 'Sheet revision changed';
  end if;

  if pg_catalog.jsonb_typeof(
       old_row.sheet_data #> array['resources', p_key, 'current']
     ) is distinct from 'number'
  then
    raise exception 'Current resource undefined';
  end if;

  current_value := (
    old_row.sheet_data #>> array['resources', p_key, 'current']
  )::numeric;

  if p_delta < 0 then
    -- A perda aplica o delta no valor ATUAL, sem truncar o excedente
    -- pelo p_max (que pode estar abaixo do recurso atual).
    next_value := greatest(0, current_value + p_delta);
  else
    -- Recuperação não supera o máximo informado; se o valor atual já
    -- excede esse máximo, NÃO reduz o recurso nem permite recuperação extra.
    next_value := least(
      current_value + p_delta,
      greatest(current_value, p_max)
    );
  end if;

  -- Usar a revisão REAL devolvida pelo UPDATE (incluindo triggers).
  -- A condição de revisão fornece proteção adicional contra alterações
  -- que não seguiram o mesmo protocolo de bloqueio.
  if p_personal is not null then
    update public.characters
       set sheet_data = pg_catalog.jsonb_set(
         sheet_data,
         array['resources', p_key, 'current'],
         pg_catalog.to_jsonb(next_value)
       )
     where id = p_personal and revision = p_revision
     returning revision into updated_revision;
  else
    update public.campaign_characters
       set sheet_data = pg_catalog.jsonb_set(
         sheet_data,
         array['resources', p_key, 'current'],
         pg_catalog.to_jsonb(next_value)
       )
     where id = p_campaign_character and revision = p_revision
     returning revision into updated_revision;
  end if;

  if not found then
    raise exception 'Sheet revision changed during update';
  end if;

  -- Uma alteração efetiva exige exatamente uma nova revisão.
  -- No-op pode manter a revisão ou incrementá-la, conforme o trigger atual.
  if updated_revision is null
     or updated_revision < p_revision
     or updated_revision > p_revision + 1
     or (next_value is distinct from current_value
         and updated_revision <> p_revision + 1)
  then
    raise exception 'Sheet revision trigger is inconsistent';
  end if;

  -- INSERT na mesma transação: erro ao registrar a ação desfaz o UPDATE.
  insert into public.game_actions (
    actor_id,
    command_id,
    request_hash,
    character_id,
    campaign_character_id,
    campaign_id,
    action_type,
    resource_key,
    before_value,
    delta,
    after_value,
    resulting_revision,
    reason
  )
  values (
    p_actor,
    p_command,
    p_hash,
    p_personal,
    p_campaign_character,
    dest_campaign,
    'resource',
    p_key,
    current_value,
    p_delta,
    next_value,
    updated_revision,
    coalesce(p_reason, '')
  )
  returning * into saved;

  return saved;
end;
$$;

-- A RPC só pode ser chamada pelo backend de confiança.
revoke all on function public.record_resource_action(
  uuid, uuid, text, uuid, uuid, text, numeric, numeric, text, bigint
) from public, anon, authenticated;

grant execute on function public.record_resource_action(
  uuid, uuid, text, uuid, uuid, text, numeric, numeric, text, bigint
) to service_role;

commit;
