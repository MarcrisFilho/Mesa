begin;

alter table public.dice_rolls drop constraint dice_rolls_action_type_check;
alter table public.dice_rolls add constraint dice_rolls_action_type_check
 check(action_type in ('manual','skill','attack','damage','attribute'));

alter table public.campaign_encounters drop constraint campaign_encounters_status_check;
alter table public.campaign_encounters add constraint campaign_encounters_status_check
 check(status in ('prepared','waiting','active','completed'));
alter table public.campaign_encounters add column combat_v2 boolean not null default false,
 add column started_at timestamptz, add column ended_at timestamptz;
create unique index encounter_one_live_per_campaign on public.campaign_encounters(campaign_id)
 where combat_v2 and status in ('waiting','active');

create table public.encounter_teams (
 id uuid primary key, encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
 position smallint not null check(position between 1 and 4),
 name text not null check(length(btrim(name)) between 1 and 60 and name ~ '[^[:space:]]'),
 color text not null check(color ~ '^#[0-9a-fA-F]{6}$'),
 unique(encounter_id,position), unique(encounter_id,id)
);
alter table public.encounter_teams enable row level security;
revoke all on public.encounter_teams from public,anon,authenticated;

alter table public.encounter_participants
 add column team_id uuid,
 add column token_id uuid references public.tabletop_tokens(id) on delete set null,
 add column instance_number integer check(instance_number>0),
 add column instance_pv_current integer check(instance_pv_current between 0 and 1000000),
 add column instance_pv_max integer check(instance_pv_max between 0 and 1000000),
 add column instance_conditions jsonb not null default '[]',
 add column instance_revision bigint not null default 1,
 add column automatic_initiative jsonb,
 add foreign key(encounter_id,team_id) references public.encounter_teams(encounter_id,id) on delete cascade,
 add check(instance_pv_current<=instance_pv_max);
alter table public.encounter_participants drop constraint encounter_participants_campaign_character_id_fkey;
alter table public.encounter_participants add foreign key(campaign_character_id)
 references public.campaign_characters(id) on delete set null;
create index encounter_participant_sheet_idx on public.encounter_participants(campaign_character_id);
create index encounter_participant_token_idx on public.encounter_participants(token_id) where token_id is not null;
create unique index encounter_unique_link on public.encounter_participants(encounter_id,campaign_character_id)
 where team_id is not null and kind in ('player_character','npc');
create unique index encounter_unique_instance on public.encounter_participants(encounter_id,campaign_character_id,instance_number)
 where kind='creature' and team_id is not null;
create unique index encounter_unique_token on public.encounter_participants(encounter_id,token_id) where token_id is not null;

create or replace function private.guard_encounter_participant() returns trigger language plpgsql set search_path='' as $$
declare destination uuid; v2 boolean;
begin
 select campaign_id,combat_v2 into destination,v2 from public.campaign_encounters where id=new.encounter_id;
 if not found then raise exception 'Combate indisponível'; end if;
 if new.campaign_character_id is not null and not exists(
  select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=destination and c.kind=new.kind)
 then raise exception 'Ficha indisponível nesta campanha'; end if;
 if v2 and (new.team_id is null or new.kind='temporary' or (new.kind='creature') is distinct from (new.instance_number is not null))
 then raise exception 'Equipe ou participante inválido'; end if;
 if new.campaign_character_id is null and new.kind<>'temporary' and tg_op='INSERT'
 then raise exception 'Ficha obrigatória'; end if;
 if new.campaign_character_id is null and new.kind<>'temporary' then
  new.token_id:=null; new.visibility:='master';
 end if;
 if new.token_id is not null and not exists(
  select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.id=new.token_id and t.campaign_character_id=new.campaign_character_id and s.campaign_id=destination)
 then raise exception 'Token indisponível'; end if;
 return new;
end $$;

-- O fluxo V2 usa comandos atômicos. A leitura direta das tabelas antigas
-- fica reservada ao mestre. Jogadores usam somente a projeção do encontro.
alter policy encounters_read on public.campaign_encounters using(
 private.account_ready() and private.is_campaign_master(campaign_id));
alter policy participants_read on public.encounter_participants using(
 private.account_ready() and exists(select 1 from public.campaign_encounters e where e.id=encounter_id
  and private.is_campaign_master(e.campaign_id)));
revoke insert(campaign_id,session_id,title,description,visibility),update(session_id,title,description,visibility),delete
 on public.campaign_encounters from authenticated;
revoke insert(encounter_id,campaign_character_id,display_name,kind,visibility),update(display_name,visibility),delete
 on public.encounter_participants from authenticated;
revoke execute on function public.set_encounter_initiative(uuid,uuid,numeric,bigint,uuid),
 public.set_encounter_order(uuid,uuid[],bigint,uuid),public.command_encounter(uuid,text,bigint,uuid) from authenticated;

create table public.encounter_live_state (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 encounter_id uuid references public.campaign_encounters(id) on delete set null,
 revision bigint not null default 1
);
alter table public.encounter_live_state enable row level security;
revoke all on public.encounter_live_state from public,anon,authenticated;
grant select on public.encounter_live_state to authenticated;
create policy encounter_live_state_read on public.encounter_live_state for select to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id) or private.is_campaign_member(campaign_id)));

create table private.encounter_start_reservations (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
 claim uuid not null default gen_random_uuid(),
 expires_at timestamptz not null
);
revoke all on private.encounter_start_reservations from public,anon,authenticated;

create function private.encounter_participant_shared(p public.encounter_participants) returns boolean
 language sql stable set search_path='' as $$
 select p.visibility='campaign' and p.campaign_character_id is not null
 and (p.kind<>'player_character' or exists(select 1 from public.tabletop_team_status t where t.link_id=p.campaign_character_id))
 and (p.token_id is null or exists(select 1 from public.tabletop_tokens t
  where t.id=p.token_id and t.visibility='campaign' and t.name_visible))
$$;

create function private.encounter_number(value text) returns numeric
 language sql immutable set search_path='' as $$
 select case when length(value)<=32 and value ~ '^-?[0-9]+([.][0-9]+)?$' then value::numeric end
$$;

create function private.encounter_card(p public.encounter_participants, p_prepared boolean) returns jsonb
 language sql stable set search_path='' as $$
 select jsonb_build_object(
  'name',case when p.kind='creature' then p.display_name else coalesce(t.name,c.name,p.display_name) end,
  'portrait_asset_id',a.id,
  'portrait_kind',a.slot,
  'instance_revision',case when p.kind='creature' then p.instance_revision end,
  'pv_current',case when p.kind='creature' then
    case when p_prepared then private.encounter_number(c.sheet_data #>> '{modules,creature_v1,hp,current}') else p.instance_pv_current end
   else coalesce(t.pv_current,private.encounter_number(c.sheet_data #>> '{resources,pv,current}')) end,
  'pv_max',case when p.kind='creature' then
    case when p_prepared then private.encounter_number(c.sheet_data #>> '{modules,creature_v1,hp,max}') else p.instance_pv_max end
   else coalesce(t.pv_max,private.encounter_number(c.sheet_data #>> '{resources,pv,max}')) end,
  'pe_current',coalesce(t.pe_current,case when p.kind='npc' then private.encounter_number(c.sheet_data #>> '{resources,pe,current}') end),
  'pe_max',coalesce(t.pe_max,case when p.kind='npc' then private.encounter_number(c.sheet_data #>> '{resources,pe,max}') end),
  'san_current',coalesce(t.san_current,case when p.kind='npc' then private.encounter_number(c.sheet_data #>> '{resources,sanidade,current}') end),
  'san_max',coalesce(t.san_max,case when p.kind='npc' then private.encounter_number(c.sheet_data #>> '{resources,sanidade,max}') end),
  'conditions',case when p.kind='creature' and not p_prepared then p.instance_conditions
   else coalesce(t.conditions,private.tabletop_team_conditions(case
    when jsonb_typeof(c.sheet_data->'conditions')='array' then c.sheet_data else '{}'::jsonb end)) end)
 from (select 1) seed
 left join public.campaign_characters c on c.id=p.campaign_character_id
 left join public.tabletop_team_status t on t.link_id=c.id
 left join lateral (select coalesce(t.portrait_asset_id::text,
  c.sheet_data #>> '{modules,creature_v1,portraitId}',c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}',
  c.sheet_data #>> '{modules,creature_v1,tokenId}') id) portrait on true
 left join public.media_assets a on a.id=case when portrait.id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then portrait.id::uuid end
  and (a.campaign_character_id=c.id or (c.kind='player_character' and a.character_id=c.source_character_id))
  and a.slot in ('portrait','token')
$$;

-- Cartões de NPCs e criaturas têm somente o necessário para acompanhar
-- recursos. Fichas de jogadores continuam usando tabletop_team_status.
create table public.encounter_live_cards (
 participant_id uuid primary key references public.encounter_participants(id) on delete cascade,
 encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 card jsonb not null, revision bigint not null default 1
);
create index encounter_live_cards_encounter_idx on public.encounter_live_cards(encounter_id);
alter table public.encounter_live_cards enable row level security;
revoke all on public.encounter_live_cards from public,anon,authenticated;
grant select on public.encounter_live_cards to authenticated;
create function private.can_read_encounter_card(p_participant uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select private.account_ready() and exists(select 1 from public.encounter_participants p
  join public.campaign_encounters e on e.id=p.encounter_id
  where p.id=p_participant and e.combat_v2 and e.status in ('waiting','active')
   and (private.is_campaign_master(e.campaign_id)
    or (private.is_campaign_member(e.campaign_id) and private.encounter_participant_shared(p))))
$$;
create policy encounter_live_cards_read on public.encounter_live_cards for select to authenticated
 using(private.can_read_encounter_card(participant_id));

create function private.publish_encounter_card(p public.encounter_participants) returns void
 language sql set search_path='' as $$
 insert into public.encounter_live_cards(participant_id,encounter_id,campaign_id,card)
 select p.id,e.id,e.campaign_id,private.encounter_card(p,false)
 from public.campaign_encounters e where e.id=p.encounter_id and e.combat_v2
  and e.status in ('waiting','active') and p.kind in ('npc','creature')
 on conflict(participant_id) do update set card=excluded.card, revision=encounter_live_cards.revision+1
 where encounter_live_cards.card is distinct from excluded.card
$$;

create function private.signal_encounter(p_campaign uuid,p_encounter uuid) returns void
 language sql set search_path='' as $$
 insert into public.encounter_live_state(campaign_id,encounter_id) values(p_campaign,p_encounter)
 on conflict(campaign_id) do update set encounter_id=excluded.encounter_id,revision=encounter_live_state.revision+1
$$;

create function private.sync_encounter_sheet() returns trigger
 language plpgsql security definer set search_path='' as $$
declare participant public.encounter_participants;
begin
 for participant in select p.* from public.encounter_participants p
  join public.encounter_live_state s on s.encounter_id=p.encounter_id
  where p.campaign_character_id=new.id and p.kind in ('npc','creature')
 loop
  perform private.publish_encounter_card(participant);
 end loop;
 return new;
end $$;
create trigger encounter_sheet_sync after update of name,sheet_data on public.campaign_characters
 for each row when (old.name is distinct from new.name or old.sheet_data is distinct from new.sheet_data)
 execute function private.sync_encounter_sheet();

create function private.sync_encounter_link() returns trigger
 language plpgsql security definer set search_path='' as $$
declare live public.encounter_live_state;
begin
 if new.campaign_character_id is distinct from old.campaign_character_id or new.token_id is distinct from old.token_id
  or new.visibility is distinct from old.visibility then
  select * into live from public.encounter_live_state where encounter_id=new.encounter_id;
  if found then
   perform private.publish_encounter_card(new);
   update public.encounter_live_state set revision=revision+1
    where campaign_id=live.campaign_id and encounter_id=new.encounter_id;
  end if;
 elsif new.instance_revision is distinct from old.instance_revision then
  perform private.publish_encounter_card(new);
 end if;
 return new;
end $$;
create trigger encounter_link_sync after update of campaign_character_id,token_id,visibility,
 instance_pv_current,instance_pv_max,instance_conditions on public.encounter_participants
 for each row execute function private.sync_encounter_link();

create function private.sync_encounter_token_visibility() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if old.visibility<>'campaign' or not old.name_visible then
   update public.encounter_participants set visibility='master' where token_id=old.id and visibility='campaign';
  end if;
  return old;
 end if;
 update public.encounter_live_state s set revision=s.revision+1
 where exists(select 1 from public.encounter_participants p where p.encounter_id=s.encounter_id and p.token_id=new.id);
 return new;
end $$;
create trigger encounter_token_visibility after update of visibility,name_visible on public.tabletop_tokens
 for each row when(old.visibility is distinct from new.visibility or old.name_visible is distinct from new.name_visible)
 execute function private.sync_encounter_token_visibility();
create trigger encounter_token_removed before delete on public.tabletop_tokens
 for each row execute function private.sync_encounter_token_visibility();

-- Encontros nunca concedem acesso à ficha de origem ou a outros arquivos dela.
create function private.can_read_encounter_portrait(p public.media_assets) returns boolean
 language sql stable security definer set search_path='' as $$
 select p.campaign_character_id is not null and p.slot in ('portrait','token') and exists(
  select 1 from public.encounter_participants participant
  join public.encounter_live_state live on live.encounter_id=participant.encounter_id
  join public.encounter_live_cards card on card.participant_id=participant.id
  where participant.campaign_character_id=p.campaign_character_id and card.card->>'portrait_asset_id'=p.id::text
   and private.can_read_encounter_card(participant.id))
$$;
create policy encounter_portraits_read on public.media_assets for select to authenticated
 using(private.can_read_encounter_portrait(media_assets));
-- private.image_access consulta o mesmo predicado para autorizar o Storage.
alter function private.can_read_asset(public.media_assets) rename to can_read_asset_before_encounters;
create function private.can_read_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.can_read_asset_before_encounters(p) or private.can_read_encounter_portrait(p)
$$;
revoke all on function private.can_read_asset(public.media_assets) from public,anon,authenticated;
grant execute on function private.can_read_asset(public.media_assets) to authenticated;

alter publication supabase_realtime add table public.encounter_live_state,public.encounter_live_cards;

create function private.encounter_sheet_allowed(c public.campaign_characters) returns boolean
 language sql stable set search_path='' as $$
 select case c.kind
  when 'player_character' then c.link_state='live' and exists(
   select 1 from public.characters original join public.campaign_members m on m.user_id=original.owner_id
   where original.id=c.source_character_id and original.owner_id=c.owner_id and m.campaign_id=c.campaign_id)
  when 'npc' then c.sheet_data->>'schema_version'='1'
  when 'creature' then true
  else false end
$$;

create function public.list_encounters_v2(p_campaign uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(summary) order by summary.created_at desc,summary.id) from (
  select e.id,e.title,e.status,e.revision,e.combat_v2,e.created_at,e.started_at,e.ended_at,
   (select count(*) from public.encounter_participants p where p.encounter_id=e.id) participant_count,
   coalesce((select jsonb_agg(jsonb_build_object('name',t.name,'color',t.color) order by t.position)
    from public.encounter_teams t where t.encounter_id=e.id),'[]'::jsonb) teams
  from public.campaign_encounters e where e.campaign_id=p_campaign
 ) summary),'[]'::jsonb);
end $$;

create function public.encounter_catalog_v2(p_campaign uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(items) order by items.name,items.id) from (
  select c.id,c.kind,coalesce(t.name,c.name) name,
   coalesce(t.portrait_asset_id::text,c.sheet_data #>> '{modules,creature_v1,portraitId}',
    c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}',c.sheet_data #>> '{modules,creature_v1,tokenId}') portrait_asset_id,
   case when t.portrait_asset_id is null and c.sheet_data #>> '{modules,creature_v1,portraitId}' is null
    and c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}' is null and c.sheet_data #>> '{modules,creature_v1,tokenId}' is not null
    then 'token' else 'portrait' end portrait_kind,
   coalesce(t.pv_max,private.encounter_number(c.sheet_data #>> '{resources,pv,max}'),
    private.encounter_number(c.sheet_data #>> '{modules,creature_v1,hp,max}')) pv_max,
   c.sheet_data #>> '{modules,creature_v1,vd}' vd
  from public.campaign_characters c left join public.tabletop_team_status t on t.link_id=c.id
  where c.campaign_id=p_campaign and private.encounter_sheet_allowed(c)
 ) items),'[]'::jsonb);
end $$;

create function public.read_encounter_v2(p_campaign uuid,p_encounter uuid default null) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare e public.campaign_encounters; master boolean; signal_revision bigint;
begin
 master:=private.is_campaign_master(p_campaign);
 if not private.account_ready() or (not master and not private.is_campaign_member(p_campaign)) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 if p_encounter is not null and not master then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 select revision into signal_revision from public.encounter_live_state where campaign_id=p_campaign;
 if p_encounter is null then
  select * into e from public.campaign_encounters where campaign_id=p_campaign and combat_v2 and status in ('waiting','active');
 else
  select * into e from public.campaign_encounters where campaign_id=p_campaign and id=p_encounter;
 end if;
 if e.id is null then return jsonb_build_object('encounter',null,'signal_revision',coalesce(signal_revision,0)); end if;
 return jsonb_build_object('signal_revision',coalesce(signal_revision,0),'encounter',jsonb_build_object(
  'id',e.id,'title',e.title,'status',e.status,'combat_v2',e.combat_v2,'started_at',e.started_at,'ended_at',e.ended_at,
  'created_at',case when master then e.created_at end,
  'revision',case when master then e.revision end,
  'teams',coalesce((select jsonb_agg(to_jsonb(t)-'encounter_id' order by t.position) from public.encounter_teams t
   where t.encounter_id=e.id and (master or exists(select 1 from public.encounter_participants p
    where p.team_id=t.id and private.encounter_participant_shared(p)))),'[]'::jsonb),
  'participants',coalesce((select jsonb_agg(
   jsonb_build_object('id',p.id,'team_id',p.team_id,'kind',p.kind,
    'card',coalesce(live.card,private.encounter_card(p,e.status='prepared')),
    'card_revision',coalesce(live.revision,0),
    'player_link_id',case when p.kind='player_character' then p.campaign_character_id end)
    ||case when master then jsonb_build_object('campaign_character_id',p.campaign_character_id,
    'visibility',p.visibility,'revision',p.revision,'instance_number',p.instance_number,'token_id',p.token_id,
    'initiative_total',p.initiative_total,'initiative_source',p.initiative_source,'automatic_initiative',p.automatic_initiative,
    'turn_order',p.turn_order) else '{}'::jsonb end
   order by p.turn_order nulls last,p.created_at,p.id)
   from public.encounter_participants p left join public.encounter_live_cards live on live.participant_id=p.id
   where p.encounter_id=e.id and (master or private.encounter_participant_shared(p))),'[]'::jsonb)
 ));
end $$;

create function public.save_encounter_v2(p_campaign uuid,p_encounter uuid,p_revision bigint,p_title text,p_teams jsonb)
 returns uuid language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; team jsonb; entry jsonb; c public.campaign_characters;
 team_id uuid; part_id uuid; ordinal integer:=0; instance integer; linked_token uuid; previous_tokens jsonb;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 if not exists(select 1 from public.campaigns where id=p_campaign and status<>'archived') then raise exception 'Campanha arquivada'; end if;
 if p_encounter is null or coalesce(length(btrim(p_title)),0) not between 1 and 120 or p_title !~ '[^[:space:]]' or
  jsonb_typeof(p_teams) is distinct from 'array' then raise exception 'Informe o título e as equipes'; end if;
 if jsonb_array_length(p_teams) not between 2 and 4 then raise exception 'Escolha de duas a quatro equipes'; end if;
 if p_revision is null then
  insert into public.campaign_encounters(id,campaign_id,title,combat_v2) values(p_encounter,p_campaign,btrim(p_title),true);
 else
  select * into e from public.campaign_encounters where id=p_encounter and campaign_id=p_campaign for update;
  if not found or not e.combat_v2 or e.status<>'prepared' or e.revision is distinct from p_revision
   then raise exception 'O combate foi alterado ou não está preparado'; end if;
  select jsonb_object_agg(id::text,token_id) into previous_tokens from public.encounter_participants where encounter_id=p_encounter;
  delete from public.encounter_participants where encounter_id=p_encounter;
  delete from public.encounter_teams where encounter_id=p_encounter;
  update public.campaign_encounters set title=btrim(p_title) where id=p_encounter;
 end if;
 for team in select value from jsonb_array_elements(p_teams) loop
  ordinal:=ordinal+1; team_id:=(team->>'id')::uuid;
  if jsonb_typeof(team->'participants') is distinct from 'array' then raise exception 'Composição inválida'; end if;
  insert into public.encounter_teams(id,encounter_id,position,name,color)
   values(team_id,p_encounter,ordinal,btrim(team->>'name'),team->>'color');
  for entry in select value from jsonb_array_elements(team->'participants') loop
   part_id:=(entry->>'id')::uuid;
   select * into c from public.campaign_characters where id=(entry->>'campaign_character_id')::uuid
    and campaign_id=p_campaign and private.encounter_sheet_allowed(campaign_characters) for share;
   if not found then raise exception 'Ficha indisponível nesta campanha'; end if;
   instance:=null;
   if c.kind='creature' then
    instance:=(entry->>'instance_number')::integer;
    if instance is null or instance<1 then raise exception 'Identificação de criatura inválida'; end if;
   end if;
   -- Vincula um token existente à primeira ocorrência, sem criar ou mover tokens.
   -- Um vínculo já escolhido tem prioridade quando a composição é editada.
   linked_token:=null;
   if c.kind<>'creature' or instance=1 or previous_tokens->>part_id::text is not null then
    select t.id into linked_token from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
     where s.campaign_id=p_campaign and t.campaign_character_id=c.id
      and not exists(select 1 from public.encounter_participants p where p.encounter_id=p_encounter and p.token_id=t.id)
     order by (t.id::text=previous_tokens->>part_id::text) desc nulls last,(s.status='active') desc,s.created_at,t.id limit 1;
   end if;
   insert into public.encounter_participants(id,encounter_id,team_id,campaign_character_id,token_id,kind,
    display_name,visibility,instance_number)
   values(part_id,p_encounter,team_id,c.id,linked_token,c.kind,
    case when instance is null then c.name else left(c.name,100)||' #'||instance end,
    case when entry->>'visibility'='campaign' then 'campaign' else 'master' end,instance);
  end loop;
 end loop;
 return p_encounter;
end $$;

create function public.delete_encounter_v2(p_campaign uuid,p_encounter uuid,p_revision bigint) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 delete from public.campaign_encounters where id=p_encounter and campaign_id=p_campaign
  and revision=p_revision and status in ('prepared','completed');
 if not found then raise exception 'Este combate foi alterado ou está em andamento'; end if;
 return true;
end $$;

create function private.authorize_encounter_start(p_actor uuid,p_encounter uuid) returns public.campaign_encounters
 language plpgsql stable set search_path='' as $$
declare e public.campaign_encounters;
begin
 select target.* into e from public.campaign_encounters target join public.campaigns c on c.id=target.campaign_id
  join public.managed_accounts a on a.user_id=c.owner_id
  where target.id=p_encounter and target.combat_v2 and c.owner_id=p_actor and c.status<>'archived'
   and a.active and not a.must_change_password and a.role in ('master','admin');
 if not found then raise exception 'Combate indisponível' using errcode='42501'; end if;
 return e;
end $$;

create function private.check_encounter_ready(p_encounter uuid) returns void
 language plpgsql stable set search_path='' as $$
begin
 if (select count(*) from public.encounter_teams where encounter_id=p_encounter) not between 2 and 4
  or exists(select 1 from public.encounter_teams t where t.encounter_id=p_encounter
   and not exists(select 1 from public.encounter_participants p where p.team_id=t.id))
 then raise exception 'Adicione pelo menos um participante a cada equipe'; end if;
 if exists(select 1 from public.encounter_participants p left join public.campaign_characters c on c.id=p.campaign_character_id
  where p.encounter_id=p_encounter and (c.id is null or not private.encounter_sheet_allowed(c)))
 then raise exception 'Há fichas indisponíveis. Revise os participantes do combate'; end if;
end $$;

create function private.encounter_inventory(p_sheet uuid) returns jsonb
 language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(item) order by item.id),'[]'::jsonb) from (
  select id,data,revision from public.content_instances where campaign_character_id=p_sheet order by id limit 501
 ) item
$$;

create function public.load_encounter_start_v2(p_actor uuid,p_encounter uuid,p_revision bigint) returns jsonb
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
   select c.id,c.kind,c.revision,c.name,c.sheet_data,
    case when c.kind='npc' then private.encounter_inventory(c.id) else '[]'::jsonb end instances
   from public.campaign_characters c where c.id in (select campaign_character_id from automatic)
  )
  select jsonb_build_object('id',e.id,'status',e.status,'revision',e.revision,'claim',reservation,
   'automatic',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from automatic p),'[]'::jsonb),
   'sheets',coalesce((select jsonb_object_agg(c.id,jsonb_build_object('kind',c.kind,'revision',c.revision,
    'name',c.name,'sheet_data',c.sheet_data,'instances',c.instances,'inventory',md5(c.instances::text))) from sheets c),'{}'::jsonb))
 );
end $$;

create function public.start_encounter_v2(p_actor uuid,p_encounter uuid,p_revision bigint,p_claim uuid,p_rolls jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; participant public.encounter_participants; entry jsonb;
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
 if jsonb_array_length(p_rolls)<>(select count(*) from public.encounter_participants where encounter_id=e.id and kind<>'player_character')
  or (select count(distinct value->>'id') from jsonb_array_elements(p_rolls))<>jsonb_array_length(p_rolls)
 then raise exception 'Rolagens incompletas'; end if;
 for entry in select value from jsonb_array_elements(p_rolls) loop
  select p.* into participant from public.encounter_participants p join public.campaign_characters c on c.id=p.campaign_character_id
   where p.id=(entry->>'id')::uuid and p.encounter_id=e.id and p.kind<>'player_character'
    and c.revision=(entry->>'revision')::bigint
    and (p.kind<>'npc' or md5(private.encounter_inventory(c.id)::text)=entry->>'inventory');
  if not found or jsonb_typeof(entry #> '{result,total}') is distinct from 'number' then
   raise exception 'Uma ficha ou rolagem mudou. Tente iniciar novamente';
  end if;
  update public.encounter_participants set
   initiative_total=(entry #>> '{result,total}')::numeric,initiative_source='roll',automatic_initiative=entry->'result'
  where id=participant.id;
 end loop;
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

create function public.release_encounter_start_v2(p_actor uuid,p_encounter uuid,p_claim uuid) returns void
 language sql security definer set search_path='' as $$
 delete from private.encounter_start_reservations r using public.campaigns c
 where c.id=r.campaign_id and c.owner_id=p_actor and r.encounter_id=p_encounter and r.claim=p_claim
$$;

create function public.save_encounter_initiatives_v2(
 p_campaign uuid,p_encounter uuid,p_revision bigint,p_values jsonb,p_order uuid[] default null,p_finish boolean default false
) returns bigint language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; entry record; total_count integer; value numeric; target uuid; next_status text; publish boolean;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 select * into e from public.campaign_encounters where id=p_encounter and campaign_id=p_campaign for update;
 if not found or not e.combat_v2 or e.status not in ('waiting','active') or e.revision is distinct from p_revision
 then raise exception 'O combate foi alterado em outra sessão. Reabra a ordem para conferir'; end if;
 if jsonb_typeof(p_values) is distinct from 'object' or p_finish is null or (e.status='active' and not p_finish)
  or (not p_finish and p_order is not null) then raise exception 'Iniciativas inválidas'; end if;
 for entry in select * from jsonb_each(p_values) loop
  if jsonb_typeof(entry.value)<>'number' then raise exception 'Iniciativa inválida'; end if;
  value:=(entry.value #>> '{}')::numeric;
  if value not between -1000001 and 1001000 then raise exception 'Iniciativa fora dos limites do motor de dados'; end if;
  update public.encounter_participants set initiative_total=value,initiative_source='manual'
   where id=entry.key::uuid and encounter_id=e.id and (e.status='active' or kind='player_character')
   returning id into target;
  if not found then raise exception 'Participante indisponível'; end if;
 end loop;
 next_status:=e.status;
 if p_finish then
  select count(*) into total_count from public.encounter_participants where encounter_id=e.id;
  if exists(select 1 from public.encounter_participants where encounter_id=e.id and initiative_total is null)
  then raise exception 'Preencha todas as iniciativas'; end if;
  if p_order is not null and (
   cardinality(p_order)<>total_count or (select count(distinct id) from unnest(p_order) item(id))<>total_count
   or (select count(*) from public.encounter_participants where encounter_id=e.id and id=any(p_order))<>total_count
  ) then raise exception 'Ordem incompleta'; end if;
  if p_order is not null and exists(
   select 1 from (
    select p.initiative_total,lag(p.initiative_total) over(order by item.position) previous
    from unnest(p_order) with ordinality item(id,position) join public.encounter_participants p on p.id=item.id
   ) sorted where sorted.previous<sorted.initiative_total
  ) then raise exception 'A ordem deve seguir as iniciativas em ordem decrescente'; end if;
  with sorted as (
   select id,row_number() over(order by initiative_total desc,
    array_position(p_order,id),turn_order nulls last,created_at,id) position
   from public.encounter_participants where encounter_id=e.id
  )
  update public.encounter_participants p set turn_order=sorted.position
   from sorted where p.id=sorted.id and p.turn_order is distinct from sorted.position;
  next_status:='active';
 end if;
 publish:=next_status<>e.status;
 update public.campaign_encounters set status=next_status where id=e.id returning * into e;
 if publish then perform private.signal_encounter(p_campaign,e.id); end if;
 return e.revision;
end $$;

create function public.end_encounter_v2(p_campaign uuid,p_encounter uuid,p_revision bigint) returns boolean
 language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('encounter:'||p_campaign::text,0));
 select * into e from public.campaign_encounters where id=p_encounter and campaign_id=p_campaign for update;
 if not found then raise exception 'Combate indisponível'; end if;
 if e.status='completed' then return true; end if;
 if e.status not in ('waiting','active') or e.revision is distinct from p_revision then raise exception 'O combate foi alterado'; end if;
 update public.campaign_encounters set status='completed',ended_at=now() where id=e.id;
 if e.combat_v2 then perform private.signal_encounter(p_campaign,null); end if;
 return true;
end $$;

create function public.update_encounter_creature_v2(
 p_campaign uuid,p_participant uuid,p_revision bigint,p_current integer,p_max integer,p_conditions text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 select * into e from public.campaign_encounters where campaign_id=p_campaign and id=
  (select encounter_id from public.encounter_participants where id=p_participant) for share;
 if not found or not e.combat_v2 or e.status not in ('waiting','active') then raise exception 'Combate indisponível'; end if;
 if p_current<0 or p_max<0 or p_current>p_max or p_current>1000000 or p_max>1000000
  or p_conditions is null or cardinality(p_conditions)>100
  or exists(select 1 from unnest(p_conditions) label where label is null or length(btrim(label)) not between 1 and 120)
 then raise exception 'Revise os PV e as condições da criatura'; end if;
 update public.encounter_participants set instance_pv_current=p_current,instance_pv_max=p_max,instance_revision=instance_revision+1,instance_conditions=coalesce((
  select jsonb_agg(jsonb_build_object('id',entry.ordinality::text,'label',btrim(entry.label)) order by entry.ordinality)
  from unnest(p_conditions) with ordinality entry(label,ordinality)),'[]'::jsonb)
 where id=p_participant and instance_revision=p_revision and kind='creature' and campaign_character_id is not null;
 if not found then raise exception 'A instância foi alterada em outra sessão. Atualize os dados antes de salvar'; end if;
 return (select to_jsonb(c) from public.encounter_live_cards c where c.participant_id=p_participant);
end $$;

revoke all on function private.encounter_participant_shared(public.encounter_participants),
 private.encounter_number(text),private.encounter_card(public.encounter_participants,boolean),
 private.can_read_encounter_card(uuid),private.publish_encounter_card(public.encounter_participants),
 private.signal_encounter(uuid,uuid),private.sync_encounter_sheet(),private.sync_encounter_link(),
 private.sync_encounter_token_visibility(),private.can_read_encounter_portrait(public.media_assets),
 private.encounter_sheet_allowed(public.campaign_characters),private.authorize_encounter_start(uuid,uuid),
 private.check_encounter_ready(uuid),private.encounter_inventory(uuid)
 from public,anon,authenticated;
grant execute on function private.can_read_encounter_card(uuid),private.can_read_encounter_portrait(public.media_assets) to authenticated;

revoke all on function public.list_encounters_v2(uuid),public.encounter_catalog_v2(uuid),public.read_encounter_v2(uuid,uuid),
 public.save_encounter_v2(uuid,uuid,bigint,text,jsonb),public.delete_encounter_v2(uuid,uuid,bigint),
 public.save_encounter_initiatives_v2(uuid,uuid,bigint,jsonb,uuid[],boolean),public.end_encounter_v2(uuid,uuid,bigint),
 public.update_encounter_creature_v2(uuid,uuid,bigint,integer,integer,text[]),
 public.load_encounter_start_v2(uuid,uuid,bigint),public.start_encounter_v2(uuid,uuid,bigint,uuid,jsonb),
 public.release_encounter_start_v2(uuid,uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.list_encounters_v2(uuid),public.encounter_catalog_v2(uuid),public.read_encounter_v2(uuid,uuid),
 public.save_encounter_v2(uuid,uuid,bigint,text,jsonb),public.delete_encounter_v2(uuid,uuid,bigint),
 public.save_encounter_initiatives_v2(uuid,uuid,bigint,jsonb,uuid[],boolean),public.end_encounter_v2(uuid,uuid,bigint),
 public.update_encounter_creature_v2(uuid,uuid,bigint,integer,integer,text[]) to authenticated;
grant execute on function public.load_encounter_start_v2(uuid,uuid,bigint),public.start_encounter_v2(uuid,uuid,bigint,uuid,jsonb),
 public.release_encounter_start_v2(uuid,uuid,uuid) to service_role;

commit;
