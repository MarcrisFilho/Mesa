-- Uma rolagem crítica confirmada pode alimentar somente um dano da mesma ficha.
-- A função antiga permanece para clientes já publicados durante a troca da Edge Function.
begin;
alter table public.dice_rolls add column critical_source_roll_id uuid references public.dice_rolls(id) on delete set null;
create unique index dice_rolls_critical_source_once on public.dice_rolls(critical_source_roll_id) where critical_source_roll_id is not null;

create function public.record_dice_roll_v2(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,
 p_campaign uuid,p_visibility text,p_type text,p_name text,p_result jsonb,
 p_revision bigint,p_critical_source uuid
) returns public.dice_rolls language plpgsql security invoker set search_path='' as $$
declare saved public.dice_rolls; source_roll public.dice_rolls; actual bigint;
begin
 select * into saved from public.dice_rolls where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused with different request'; end if;
  return saved;
 end if;
 -- Uma ficha não pode apontar simultaneamente para o original e para uma cópia de campanha.
 if p_personal is not null and p_campaign_character is not null then raise exception 'Invalid target'; end if;
 -- Serializa todas as rolagens da mesma ficha nesta RPC. Isso impede que
 -- um novo ataque seja gravado em paralelo ao consumo do crítico anterior.
 if p_personal is not null then
  select revision into actual from public.characters where id=p_personal for update;
  if not found then raise exception 'Sheet unavailable'; end if;
 elsif p_campaign_character is not null then
  select revision into actual from public.campaign_characters where id=p_campaign_character for update;
  if not found then raise exception 'Sheet unavailable'; end if;
 end if;
 if (p_personal is not null or p_campaign_character is not null)
  and (p_revision is null or actual is distinct from p_revision) then raise exception 'Sheet revision changed'; end if;
 if p_critical_source is not null then
  if p_type<>'damage' then raise exception 'Critical source only applies to damage'; end if;
  select * into source_roll from public.dice_rolls where id=p_critical_source for update;
  if not found or source_roll.actor_id is distinct from p_actor
    or source_roll.character_id is distinct from p_personal
    or source_roll.campaign_character_id is distinct from p_campaign_character
    or source_roll.campaign_id is distinct from p_campaign
    or source_roll.action_type<>'attack'
    or source_roll.result #>> '{details,critical,isCritical}' is distinct from 'true'
    or source_roll.result #>> '{details,attack}' is null
    or source_roll.result #>> '{details,attack}' is distinct from p_result #>> '{details,attack}'
    or source_roll.result #>> '{details,revision}' is distinct from p_revision::text
    or exists(select 1 from public.dice_rolls later
      where later.actor_id=p_actor and later.action_type='attack'
       and later.character_id is not distinct from p_personal
       and later.campaign_character_id is not distinct from p_campaign_character
       and later.result #>> '{details,attack}'=source_roll.result #>> '{details,attack}'
       and later.id<>source_roll.id and later.created_at>=source_roll.created_at)
  then raise exception 'Critical source is stale or invalid'; end if;
 end if;
 insert into public.dice_rolls(actor_id,command_id,request_hash,character_id,campaign_character_id,campaign_id,visibility,action_type,name,result,critical_source_roll_id)
 values(p_actor,p_command,p_hash,p_personal,p_campaign_character,p_campaign,p_visibility,p_type,p_name,p_result,p_critical_source)
 on conflict(actor_id,command_id) do nothing returning * into saved;
 if not found then
  select * into saved from public.dice_rolls where actor_id=p_actor and command_id=p_command;
  if saved.request_hash<>p_hash then raise exception 'Command reused with different request'; end if;
 end if;
 return saved;
end $$;
revoke all on function public.record_dice_roll_v2(uuid,uuid,text,uuid,uuid,uuid,text,text,text,jsonb,bigint,uuid) from public,anon,authenticated;
grant execute on function public.record_dice_roll_v2(uuid,uuid,text,uuid,uuid,uuid,text,text,text,jsonb,bigint,uuid) to service_role;
grant select,insert(critical_source_roll_id) on public.dice_rolls to service_role;
-- O combate dirigido do tabletop foi retirado. Histórico antigo permanece legível.
revoke execute on function public.request_tabletop_attack(uuid,uuid,uuid,uuid,text,uuid) from service_role;
revoke execute on function public.resolve_tabletop_attack(uuid,uuid,uuid,boolean,uuid,numeric,numeric,numeric,bigint,text) from service_role;
commit;
