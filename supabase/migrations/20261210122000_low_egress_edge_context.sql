begin;

-- The context read uses existing service_role grants. Writing still passes
-- through record_resource_action, including its independent authorization.
create function public.load_resource_action_context_v1(
 p_actor uuid,p_personal uuid default null,p_campaign_character uuid default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare actor_role text; target record; campaign_owner uuid; items jsonb;
begin
 if pg_catalog.num_nonnulls(p_personal,p_campaign_character)<>1 then
  return jsonb_build_object('status','sheet');
 end if;
 select role into actor_role from public.managed_accounts
 where user_id=p_actor and active and not must_change_password;
 if not found then return jsonb_build_object('status','account'); end if;

 if p_personal is not null then
  select owner_id,revision,sheet_data into target from public.characters where id=p_personal;
  if not found then return jsonb_build_object('status','sheet'); end if;
  if target.owner_id is distinct from p_actor and
   (actor_role not in ('master','admin') or not exists(
    select 1 from public.campaign_characters link join public.campaigns c on c.id=link.campaign_id
    where link.source_character_id=p_personal and link.owner_id=target.owner_id
     and link.link_state='live' and c.owner_id=p_actor
   )) then return jsonb_build_object('status','forbidden'); end if;
  select coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) into items from (
   select id,data from public.content_instances where character_id=p_personal limit 501
  ) item;
 else
  select owner_id,campaign_id,revision,sheet_data into target from public.campaign_characters where id=p_campaign_character;
  if not found then return jsonb_build_object('status','sheet'); end if;
  select owner_id into campaign_owner from public.campaigns where id=target.campaign_id;
  if not found then return jsonb_build_object('status','campaign'); end if;
  if not (campaign_owner is not distinct from p_actor and actor_role in ('master','admin')) and
   (target.owner_id is distinct from p_actor or not exists(
    select 1 from public.campaign_members where campaign_id=target.campaign_id and user_id=p_actor
   )) then return jsonb_build_object('status','forbidden'); end if;
  select coalesce(jsonb_agg(to_jsonb(item)),'[]'::jsonb) into items from (
   select id,data from public.content_instances where campaign_character_id=p_campaign_character limit 501
  ) item;
 end if;
 return jsonb_build_object('status','ready','row',jsonb_build_object('revision',target.revision,'sheet_data',target.sheet_data),'instances',items);
end $$;
revoke all on function public.load_resource_action_context_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.load_resource_action_context_v1(uuid,uuid,uuid) to service_role;

create or replace function public.load_dice_context_v1(
 p_actor uuid,p_command uuid,p_personal uuid,p_campaign_character uuid,
 p_campaign uuid,p_type text,p_critical_source uuid default null
) returns jsonb language sql security invoker set search_path='' as $$
 -- The handler checks account, prior and expiration before reading any sheet.
 with account as materialized (
  select active,must_change_password,role from public.managed_accounts where user_id=p_actor
 ), prior as materialized (
  select to_jsonb(r) as value from public.dice_rolls r
  where r.actor_id=p_actor and r.command_id=p_command
   and exists(select 1 from account where active and not must_change_password)
 ), expired as materialized (
  select e.request_hash from private.expired_dice_commands e
  where e.actor_id=p_actor and e.command_id=p_command and not exists(select 1 from prior)
   and exists(select 1 from account where active and not must_change_password)
 ), fresh as materialized (
  select 1 from account where active and not must_change_password
   and not exists(select 1 from prior)
   and not exists(select 1 from expired where request_hash ~ '^[0-9a-f]{64}$')
 )
 select jsonb_build_object(
  'account',(select to_jsonb(a) from account a),
  'prior',(select value from prior),
  'expired',(select request_hash from expired)
 ) || coalesce((select jsonb_build_object(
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
   select content.id,content.data from public.content_instances content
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
 ) from fresh),'{}'::jsonb)
$$;

create or replace function public.load_encounter_start_v2(p_actor uuid,p_encounter uuid,p_revision bigint) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; reservation uuid;
begin
 e:=private.authorize_encounter_start(p_actor,p_encounter);
 perform pg_advisory_xact_lock(hashtextextended('encounter:'||e.campaign_id::text,0));
 e:=private.authorize_encounter_start(p_actor,p_encounter);
 if e.status in ('waiting','active') then return jsonb_build_object('id',e.id,'status',e.status,'revision',e.revision); end if;
 if e.status<>'prepared' or e.revision is distinct from p_revision then raise exception 'O combate foi alterado'; end if;
 if exists(select 1 from public.encounter_live_state where campaign_id=e.campaign_id and encounter_id is not null)
 then raise exception 'Já existe um combate em andamento nesta campanha'; end if;
 perform private.check_encounter_ready(e.id);
 insert into private.encounter_start_reservations(campaign_id,encounter_id,expires_at)
 values(e.campaign_id,e.id,clock_timestamp()+interval '30 seconds')
 on conflict(campaign_id) do update set encounter_id=excluded.encounter_id,claim=gen_random_uuid(),expires_at=excluded.expires_at
 where encounter_start_reservations.expires_at<=clock_timestamp()
 returning claim into reservation;
 if not found then raise exception 'Já existe um início de combate em processamento nesta campanha'; end if;
 return (with automatic as materialized (
   select p.id,p.display_name,p.campaign_character_id from public.encounter_participants p
   where p.encounter_id=e.id and p.kind in ('npc','creature')
  ), sheets as materialized (
   select c.id,c.kind,c.revision,c.name,
    case when c.kind='creature' then
     jsonb_build_object('modules',jsonb_build_object('creature_v1',c.sheet_data #> '{modules,creature_v1}'))
    else c.sheet_data end sheet_data,
    case when c.kind='npc' then private.encounter_inventory(c.id) else '[]'::jsonb end instances
   from public.campaign_characters c where c.id in (select campaign_character_id from automatic)
  )
  select jsonb_build_object('id',e.id,'status',e.status,'revision',e.revision,'claim',reservation,
   'automatic',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from automatic p),'[]'::jsonb),
   'sheets',coalesce((select jsonb_object_agg(c.id,jsonb_build_object('kind',c.kind,'revision',c.revision,
    'sheet_data',c.sheet_data,'instances',c.instances,'inventory',md5(c.instances::text))
    || case when c.kind='creature' then jsonb_build_object('name',c.name) else '{}'::jsonb end) from sheets c),'{}'::jsonb))
 );
end $$;

create or replace function public.start_encounter_v2(p_actor uuid,p_encounter uuid,p_revision bigint,p_claim uuid,p_rolls jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; applied integer; expected integer;
begin
 e:=private.authorize_encounter_start(p_actor,p_encounter);
 perform pg_advisory_xact_lock(hashtextextended('encounter:'||e.campaign_id::text,0));
 e:=private.authorize_encounter_start(p_actor,p_encounter);
 select * into e from public.campaign_encounters where id=p_encounter for update;
 if not found then raise exception 'Combate indisponível'; end if;
 if e.status in ('waiting','active') then return jsonb_build_object('id',e.id,'status',e.status,'revision',e.revision); end if;
 if e.status<>'prepared' or e.revision is distinct from p_revision then raise exception 'O combate foi alterado'; end if;
 if not exists(select 1 from private.encounter_start_reservations
  where campaign_id=e.campaign_id and encounter_id=e.id and claim=p_claim and expires_at>clock_timestamp())
 then raise exception 'O pedido para iniciar o combate expirou. Tente novamente'; end if;
 if exists(select 1 from public.encounter_live_state where campaign_id=e.campaign_id and encounter_id is not null)
 then raise exception 'Já existe um combate em andamento nesta campanha'; end if;
 perform 1 from public.campaign_characters c where c.id in
  (select campaign_character_id from public.encounter_participants where encounter_id=e.id)
  order by c.id for share;
 perform private.check_encounter_ready(e.id);
 with links as (
  select p.id,(select t.id from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
   where s.campaign_id=e.campaign_id and t.campaign_character_id=p.campaign_character_id
    and not exists(select 1 from public.encounter_participants bound where bound.encounter_id=e.id and bound.token_id=t.id)
   order by (s.status='active') desc,s.created_at,t.id limit 1) token_id
  from public.encounter_participants p where p.encounter_id=e.id and p.token_id is null
   and (p.kind<>'creature' or p.instance_number=1)
 )
 update public.encounter_participants p set token_id=links.token_id from links where p.id=links.id and links.token_id is not null;
 if jsonb_typeof(p_rolls) is distinct from 'array' then raise exception 'Rolagens indisponíveis'; end if;
 expected:=jsonb_array_length(p_rolls);
 if expected<>(select count(*) from public.encounter_participants where encounter_id=e.id and kind<>'player_character')
  or (select count(distinct value->>'id') from jsonb_array_elements(p_rolls))<>expected
 then raise exception 'Rolagens incompletas'; end if;
 -- The campaign lock and locked sheet revisions still protect this snapshot.
 -- Validate the complete set before any initiative update is issued.
 with submitted as materialized (
  select (r.value->>'id')::uuid as id,(r.value->>'revision')::bigint as revision,
   r.value->>'inventory' as inventory,r.value->'result' as result
  from jsonb_array_elements(p_rolls) r
 ), participants as materialized (
  select p.id,p.campaign_character_id,p.kind from public.encounter_participants p
  where p.encounter_id=e.id and p.kind<>'player_character'
 ), candidates as materialized (
  select p.id,r.result
  from participants p join submitted r on r.id=p.id
  join public.campaign_characters c on c.id=p.campaign_character_id
  where c.revision=r.revision
   and (p.kind<>'npc' or md5(private.encounter_inventory(c.id)::text)=r.inventory)
   and jsonb_typeof(r.result->'total')='number'
 ), updated as (
  update public.encounter_participants p set
   initiative_total=(s.result->>'total')::numeric,initiative_source='roll',automatic_initiative=s.result
  from candidates s where p.id=s.id and (select count(*) from candidates)=expected
  returning p.id
 )
 select count(*) into applied from updated;
 if applied<>expected then raise exception 'Uma ficha ou rolagem mudou. Tente iniciar novamente'; end if;
 update public.encounter_participants p set
  instance_pv_current=(c.sheet_data #>> '{modules,creature_v1,hp,current}')::integer,
  instance_pv_max=(c.sheet_data #>> '{modules,creature_v1,hp,max}')::integer,
  instance_conditions=private.tabletop_team_conditions(case when jsonb_typeof(c.sheet_data->'conditions')='array' then c.sheet_data else '{}'::jsonb end)
 from public.campaign_characters c where c.id=p.campaign_character_id and p.encounter_id=e.id and p.kind='creature';
 update public.campaign_encounters set status='waiting',started_at=now() where id=e.id returning * into e;
 insert into public.encounter_live_cards(participant_id,encounter_id,campaign_id,card)
 select p.id,e.id,e.campaign_id,private.encounter_card(p,false)
 from public.encounter_participants p where p.encounter_id=e.id and p.kind in ('npc','creature');
 perform private.signal_encounter(e.campaign_id,e.id);
 delete from private.encounter_start_reservations where campaign_id=e.campaign_id and claim=p_claim;
 return jsonb_build_object('id',e.id,'status',e.status,'revision',e.revision);
end $$;

commit;
