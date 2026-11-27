begin;

alter table public.encounter_participants
 add column statuses_visible boolean not null default false;

-- A projeção completa continua atendendo às fichas e ao painel do mestre.
alter policy encounter_live_cards_read on public.encounter_live_cards
 using(private.is_campaign_master(campaign_id) and private.can_read_encounter_card(participant_id));

-- O WAL para jogadores contém identidade e versão. Recursos revelados são
-- lidos separadamente com a autorização atual, inclusive em eventos atrasados.
create table public.encounter_player_cards (
 participant_id uuid primary key references public.encounter_live_cards(participant_id) on delete cascade,
 encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 card jsonb not null check(card - array['name','portrait_asset_id','portrait_kind','statuses_visible']='{}'::jsonb),
 revision bigint not null default 1
);
create index encounter_player_cards_encounter_idx on public.encounter_player_cards(encounter_id);
alter table public.encounter_player_cards enable row level security;
revoke all on public.encounter_player_cards from public,anon,authenticated;
grant select on public.encounter_player_cards to authenticated;
create policy encounter_player_cards_read on public.encounter_player_cards for select to authenticated
 using(private.can_read_encounter_card(participant_id));
alter publication supabase_realtime add table public.encounter_player_cards;

create function private.encounter_portrait(c public.campaign_characters,p_team_portrait uuid)
 returns table(id uuid,slot text) language sql stable set search_path='' as $$
 select a.id,a.slot
 from (values (1,p_team_portrait::text),
              (2,c.sheet_data #>> '{modules,creature_v1,portraitId}'),
              (3,c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}'),
              (4,c.sheet_data #>> '{modules,creature_v1,tokenId}')) candidate(priority,asset_id)
 join public.media_assets a on a.id=private.media_reference_uuid(candidate.asset_id)
 where a.slot=case when candidate.priority=4 then 'token' else 'portrait' end
  and (a.campaign_character_id=c.id or a.character_id=private.character_media_source(c))
 order by candidate.priority limit 1
$$;

create or replace function private.encounter_card(p public.encounter_participants, p_prepared boolean) returns jsonb
 language sql stable set search_path='' as $$
 select jsonb_build_object(
  'name',case when p.kind='creature' then p.display_name else coalesce(t.name,c.name,p.display_name) end,
  'portrait_asset_id',a.id,
  'portrait_kind',a.slot,
  'statuses_visible',p.statuses_visible,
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
 left join lateral private.encounter_portrait(c,t.portrait_asset_id) a on true
$$;

create or replace function private.publish_encounter_card(p public.encounter_participants) returns void
 language plpgsql set search_path='' as $$
begin
 -- Serializa a publicação com edições simultâneas de status e da ficha.
 select * into p from public.encounter_participants where id=p.id for no key update;
 if not found then return; end if;
 insert into public.encounter_live_cards(participant_id,encounter_id,campaign_id,card)
 select p.id,e.id,e.campaign_id,private.encounter_card(p,false)
 from public.campaign_encounters e where e.id=p.encounter_id and e.combat_v2
  and e.status in ('waiting','active') and p.kind in ('npc','creature')
 on conflict(participant_id) do update set card=excluded.card, revision=encounter_live_cards.revision+1
 where encounter_live_cards.card is distinct from excluded.card;
end $$;

create function private.sync_encounter_player_card() returns trigger
 language plpgsql set search_path='' as $$
declare summary jsonb;
begin
 summary:=jsonb_build_object('name',new.card->'name','portrait_asset_id',new.card->'portrait_asset_id',
  'portrait_kind',new.card->'portrait_kind','statuses_visible',coalesce(new.card->'statuses_visible','false'));
 insert into public.encounter_player_cards(participant_id,encounter_id,campaign_id,card)
 values(new.participant_id,new.encounter_id,new.campaign_id,summary)
 on conflict(participant_id) do update set card=excluded.card,revision=encounter_player_cards.revision+1
 where encounter_player_cards.card is distinct from excluded.card
  or summary->'statuses_visible'='true'::jsonb;
 return new;
end $$;
create trigger encounter_player_card_sync after insert or update of card on public.encounter_live_cards
 for each row execute function private.sync_encounter_player_card();

create function private.sync_encounter_status_visibility() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform private.publish_encounter_card(new);
 return new;
end $$;

create trigger encounter_status_visibility_sync after update of statuses_visible on public.encounter_participants
 for each row when (old.statuses_visible is distinct from new.statuses_visible)
 execute function private.sync_encounter_status_visibility();

create function private.encounter_player_card(p_summary jsonb,p_full jsonb) returns jsonb
 language sql immutable set search_path='' as $$
 select case when p_summary->'statuses_visible'='true'::jsonb
  then p_summary || jsonb_build_object(
   'pv_current',p_full->'pv_current','pv_max',p_full->'pv_max',
   'pe_current',p_full->'pe_current','pe_max',p_full->'pe_max',
   'san_current',p_full->'san_current','san_max',p_full->'san_max','conditions',p_full->'conditions')
  else p_summary end
$$;

create or replace function public.encounter_catalog_v2(p_campaign uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(items) order by items.name,items.id) from (
  select c.id,c.kind,coalesce(t.name,c.name) name,
   a.id portrait_asset_id,a.slot portrait_kind,
   coalesce(t.pv_max,private.encounter_number(c.sheet_data #>> '{resources,pv,max}'),
    private.encounter_number(c.sheet_data #>> '{modules,creature_v1,hp,max}')) pv_max,
   c.sheet_data #>> '{modules,creature_v1,vd}' vd
  from public.campaign_characters c left join public.tabletop_team_status t on t.link_id=c.id
  left join lateral private.encounter_portrait(c,t.portrait_asset_id) a on true
  where c.campaign_id=p_campaign and private.encounter_sheet_allowed(c)
 ) items),'[]'::jsonb);
end $$;

create or replace function public.read_encounter_v2(p_campaign uuid,p_encounter uuid default null) returns jsonb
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
    'card',case when master or p.kind='player_character' then
      coalesce(live.card,private.encounter_card(p,e.status='prepared'))
     else private.encounter_player_card(summary.card,live.card) end,
    'card_revision',case when master then coalesce(live.revision,0) else coalesce(summary.revision,0) end,
    'player_link_id',case when p.kind='player_character' then p.campaign_character_id end)
    ||case when master then jsonb_build_object('campaign_character_id',p.campaign_character_id,
    'visibility',p.visibility,'identity_shared',private.encounter_participant_shared(p),
    'revision',p.revision,'instance_number',p.instance_number,'token_id',p.token_id,
    'initiative_total',p.initiative_total,'initiative_source',p.initiative_source,'automatic_initiative',p.automatic_initiative,
    'turn_order',p.turn_order) else '{}'::jsonb end
   order by p.turn_order nulls last,p.created_at,p.id)
   from public.encounter_participants p left join public.encounter_live_cards live on live.participant_id=p.id
   left join public.encounter_player_cards summary on summary.participant_id=p.id
   where p.encounter_id=e.id and (master or private.encounter_participant_shared(p)
    and (p.kind='player_character' or summary.participant_id is not null))),'[]'::jsonb)
 ));
end $$;

create function public.read_encounter_cards_v21(p_campaign uuid,p_encounter uuid,p_participants uuid[])
 returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.account_ready() or not (private.is_campaign_member(p_campaign) or private.is_campaign_master(p_campaign))
 then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'encounter_id',summary.encounter_id,'participant_id',summary.participant_id,'revision',summary.revision,
  'card',private.encounter_player_card(summary.card,full_card.card)))
  from public.encounter_player_cards summary
  join public.encounter_live_cards full_card using(participant_id)
  join public.encounter_live_state active on active.campaign_id=summary.campaign_id
   and active.encounter_id=summary.encounter_id
  where summary.campaign_id=p_campaign and summary.encounter_id=p_encounter
   and summary.participant_id=any(p_participants) and private.can_read_encounter_card(summary.participant_id)),'[]'::jsonb);
end $$;

create function public.set_encounter_status_visibility_v21(p_campaign uuid,p_participant uuid,p_visible boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; current_visibility boolean;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign)
 then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 select * into e from public.campaign_encounters where campaign_id=p_campaign and id=
  (select encounter_id from public.encounter_participants where id=p_participant) for share;
 if not found or not e.combat_v2 or e.status not in ('waiting','active') or p_visible is null
  or not exists(select 1 from public.campaigns where id=p_campaign and status<>'archived')
 then raise exception 'Combate indisponível'; end if;
 select statuses_visible into current_visibility from public.encounter_participants
  where id=p_participant and kind in ('npc','creature') and campaign_character_id is not null for no key update;
 if not found then raise exception 'Participante indisponível'; end if;
 if current_visibility is distinct from p_visible then
  update public.encounter_participants set statuses_visible=p_visible where id=p_participant;
 end if;
 return (select to_jsonb(c) from public.encounter_live_cards c where c.participant_id=p_participant);
end $$;

create or replace function private.can_read_encounter_portrait(p public.media_assets) returns boolean
 language sql stable security definer set search_path='' as $$
 select p.slot in ('portrait','token') and exists(
  select 1 from public.encounter_live_cards card
  where card.card->>'portrait_asset_id'=p.id::text and card.card->>'portrait_kind'=p.slot
   and private.can_read_encounter_card(card.participant_id))
$$;
create index encounter_live_cards_portrait_idx on public.encounter_live_cards((card->>'portrait_asset_id'));

revoke all on function private.encounter_portrait(public.campaign_characters,uuid),
 private.sync_encounter_player_card(),private.sync_encounter_status_visibility(),private.encounter_player_card(jsonb,jsonb),
 public.read_encounter_cards_v21(uuid,uuid,uuid[]),public.set_encounter_status_visibility_v21(uuid,uuid,boolean)
 from public,anon,authenticated;
grant execute on function public.read_encounter_cards_v21(uuid,uuid,uuid[]),
 public.set_encounter_status_visibility_v21(uuid,uuid,boolean) to authenticated;

-- Atualiza os derivados de encontros em andamento sem tocar nas iniciativas
-- ou recursos, inclusive quando a identidade do participante permanece secreta.
do $$
declare participant public.encounter_participants;
begin
 for participant in select p.* from public.encounter_participants p
  join public.encounter_live_state live on live.encounter_id=p.encounter_id
  where p.kind in ('npc','creature')
 loop
  perform private.publish_encounter_card(participant);
 end loop;
end $$;

commit;
