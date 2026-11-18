-- Leituras necessárias para uma rolagem em uma única viagem Edge -> PostgreSQL.
-- Apenas a Edge Function (service_role) pode consultar este snapshot; todas as
-- autorizações continuam verificadas no handler e na RPC de gravação.
create function public.load_dice_context_v1(
 p_actor uuid,p_command uuid,p_personal uuid,p_campaign_character uuid,
 p_campaign uuid,p_type text,p_critical_source uuid default null
) returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object(
  'account',(select jsonb_build_object('active',a.active,'must_change_password',a.must_change_password,'role',a.role) from public.managed_accounts a where a.user_id=p_actor),
  'prior',(select to_jsonb(r) from public.dice_rolls r where r.actor_id=p_actor and r.command_id=p_command),
  'expired',(select e.request_hash from private.expired_dice_commands e where e.actor_id=p_actor and e.command_id=p_command),
  'campaign',(select jsonb_build_object('owner_id',c.owner_id) from public.campaigns c where p_campaign is not null and c.id=p_campaign),
  'member',(select true from public.campaign_members m where p_campaign is not null and m.campaign_id=p_campaign and m.user_id=p_actor),
  'personal',(select jsonb_build_object('id',c.id,'owner_id',c.owner_id,'name',c.name,'revision',c.revision,'sheet_data',c.sheet_data)
   from public.characters c where p_personal is not null and c.id=p_personal),
  'campaignCharacter',(select jsonb_build_object('id',c.id,'campaign_id',c.campaign_id,'owner_id',c.owner_id,
   'kind',c.kind,'name',c.name,'revision',c.revision,'sheet_data',c.sheet_data)
   from public.campaign_characters c where p_campaign_character is not null and c.id=p_campaign_character),
  'link',(select true from public.campaign_characters c join public.characters source on source.id=p_personal
   where p_personal is not null and p_campaign is not null and c.campaign_id=p_campaign
    and c.source_character_id=p_personal and c.owner_id=source.owner_id and c.link_state='live'),
  'instances',(select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from (
   select content.id,content.data,content.revision from public.content_instances content
   where p_type<>'manual'
    and (p_personal is not null and content.character_id=p_personal
     or p_campaign_character is not null and content.campaign_character_id=p_campaign_character)
    and (p_campaign_character is null or not exists (
     select 1 from public.campaign_characters creature
     where creature.id=p_campaign_character and creature.kind='creature'))
   order by content.id
   limit 501
  ) i),
  'critical',(select jsonb_build_object('actor_id',r.actor_id,'character_id',r.character_id,
   'campaign_character_id',r.campaign_character_id,'campaign_id',r.campaign_id,
   'action_type',r.action_type,'result',r.result) from public.dice_rolls r
   where p_critical_source is not null and r.id=p_critical_source)
 )
$$;
revoke all on function public.load_dice_context_v1(uuid,uuid,uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.load_dice_context_v1(uuid,uuid,uuid,uuid,uuid,text,uuid) to service_role;

-- O gatilho de retenção filtra exatamente por esta expressão em cada insert.
create index dice_rolls_retention_scope_idx on public.dice_rolls (
 (coalesce('personal:'||character_id::text,'sheet:'||campaign_character_id::text,
  'campaign:'||campaign_id::text,'actor:'||actor_id::text)),created_at desc,id desc
);

create or replace function private.trim_dice_history() returns trigger language plpgsql security definer set search_path='' as $$
declare scope_key text; expired_ids uuid[];
begin
 scope_key:=coalesce('personal:'||new.character_id::text,'sheet:'||new.campaign_character_id::text,
  'campaign:'||new.campaign_id::text,'actor:'||new.actor_id::text);
 perform pg_advisory_xact_lock(hashtextextended(scope_key,0));
 select array_agg(id) into expired_ids from (
  select id from public.dice_rolls r where
   coalesce('personal:'||r.character_id::text,'sheet:'||r.campaign_character_id::text,
    'campaign:'||r.campaign_id::text,'actor:'||r.actor_id::text)=scope_key
   order by created_at desc,id desc offset 5) older;
 if expired_ids is null then return null; end if;
 insert into private.expired_dice_commands(actor_id,command_id,request_hash)
 select actor_id,command_id,request_hash from public.dice_rolls where id=any(expired_ids)
 on conflict do nothing;
 delete from public.dice_rolls r where r.id=any(expired_ids)
  and not exists(select 1 from public.tabletop_attack_requests q where q.attack_roll_id=r.id or q.damage_roll_id=r.id)
  and not exists(select 1 from public.encounter_participants p where p.initiative_roll_id=r.id)
  and not exists(select 1 from public.dice_rolls child where child.critical_source_roll_id=r.id)
  and not (r.action_type='attack' and r.result #>> '{details,critical,isCritical}'='true'
   and not exists(select 1 from public.dice_rolls child where child.critical_source_roll_id=r.id));
 return null;
end $$;

-- SHARE preserva a revisão durante a transação e permite rolagens simultâneas.
-- Ataques da mesma arma e consumo de crítico continuam serializados pelo lock próprio.
create or replace function public.record_dice_roll_v2(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,
 p_campaign uuid,p_visibility text,p_type text,p_name text,p_result jsonb,
 p_revision bigint,p_critical_source uuid
) returns public.dice_rolls language plpgsql security invoker set search_path='' as $$
declare saved public.dice_rolls; source_roll public.dice_rolls; actual bigint; attack_key text;
begin
 select * into saved from public.dice_rolls where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused with different request'; end if;
  return saved;
 end if;
 if p_personal is not null and p_campaign_character is not null then raise exception 'Invalid target'; end if;
 if p_type in ('attack','damage') then
  attack_key:=p_result #>> '{details,attack}';
  if attack_key is null then raise exception 'Attack unavailable'; end if;
  perform pg_advisory_xact_lock(hashtextextended(
   'dice-critical:'||p_actor::text||':'||coalesce(p_personal::text,p_campaign_character::text)||':'||attack_key,0));
 end if;
 if p_personal is not null then
  select revision into actual from public.characters where id=p_personal for share;
  if not found then raise exception 'Sheet unavailable'; end if;
 elsif p_campaign_character is not null then
  select revision into actual from public.campaign_characters where id=p_campaign_character for share;
  if not found then raise exception 'Sheet unavailable'; end if;
 end if;
 if (p_personal is not null or p_campaign_character is not null)
  and (p_revision is null or actual is distinct from p_revision) then raise exception 'Sheet revision changed'; end if;
 if p_critical_source is not null then
  if p_type<>'damage' then raise exception 'Critical source only applies to damage'; end if;
  select * into source_roll from public.dice_rolls where id=p_critical_source;
  if not found or source_roll.actor_id is distinct from p_actor
    or source_roll.character_id is distinct from p_personal
    or source_roll.campaign_character_id is distinct from p_campaign_character
    or source_roll.campaign_id is distinct from p_campaign
    or source_roll.action_type<>'attack'
    or source_roll.result #>> '{details,critical,isCritical}' is distinct from 'true'
    or source_roll.result #>> '{details,attack}' is null
    or source_roll.result #>> '{details,attack}' is distinct from attack_key
    or source_roll.result #>> '{details,revision}' is distinct from p_revision::text
    or exists(select 1 from public.dice_rolls later
      where later.actor_id=p_actor and later.action_type='attack'
       and later.character_id is not distinct from p_personal
       and later.campaign_character_id is not distinct from p_campaign_character
       and later.result #>> '{details,attack}'=attack_key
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
