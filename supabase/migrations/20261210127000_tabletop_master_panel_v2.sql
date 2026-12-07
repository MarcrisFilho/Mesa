begin;

alter table private.character_token_selection
 alter column variant_id drop not null,
 add column legacy_key text,
 add constraint character_token_selection_one_appearance check(num_nonnulls(variant_id,legacy_key)=1);

-- Existing variant selection (including the player's) supersedes a campaign legacy choice.
create function private.normalize_character_token_selection() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.variant_id is not null then new.legacy_key:=null; end if;
 return new;
end;
$$;
create trigger normalize_character_token_selection before update on private.character_token_selection
 for each row execute function private.normalize_character_token_selection();

create function private.clear_hidden_legacy_token_selection() returns trigger
language plpgsql set search_path='' as $$
begin
 delete from private.character_token_selection where link_id=new.link_id and legacy_key=new.entry_key;
 return new;
end;
$$;
create trigger clear_hidden_legacy_token_selection after insert on private.character_token_legacy_hidden
 for each row execute function private.clear_hidden_legacy_token_selection();

create function private.character_player_legacy_choice(p_link uuid,p_source uuid,p_sheet jsonb,p_down boolean)
returns table(entry_key text,asset_id uuid)
language sql stable set search_path='' as $$
 select e.entry_key,e.asset_id
 from private.character_legacy_token_entries(p_sheet #> '{modules,token_state_v1}') e
 join public.media_assets a on a.id=e.asset_id and a.slot='token' and a.visibility='private'
  and (a.campaign_character_id=p_link or a.character_id=p_source)
 left join private.character_token_selection s on s.link_id=p_link
 where private.character_legacy_token_available(p_link,e.entry_key) and (e.kind<>'down' or p_down or e.entry_key=s.legacy_key)
 order by case
  when e.kind='down' and p_down then 0
  when e.kind='combat' and not p_down and p_sheet #>> '{modules,token_state_v1,in_combat}'='true' then 1
  when e.entry_key=s.legacy_key then 2
  when e.choice=coalesce(p_sheet #>> '{modules,token_state_v1,active_id}',p_sheet #>> '{modules,token_state_v1,default_id}') then 3
  when e.choice=p_sheet #>> '{modules,token_state_v1,default_id}' then 4
  else 5 end,e.sort_order,e.entry_key
 limit 1;
$$;

create or replace function private.character_player_token_image(p_link uuid,p_source uuid,p_sheet jsonb,p_down boolean)
returns uuid language sql stable set search_path='' as $$
 select choice.asset_id from private.character_player_legacy_choice(p_link,p_source,p_sheet,p_down) choice;
$$;

create or replace function private.character_variant_image(p_link uuid,p_down boolean,p_sheet jsonb) returns uuid
language sql stable security definer set search_path='' as $$
 select v.file_id from private.character_token_selection active
 join private.character_token_variants v on v.id=active.variant_id and v.link_id=active.link_id
 where active.link_id=p_link and not p_down
  and not (p_sheet #>> '{modules,token_state_v1,in_combat}' is not distinct from 'true'
   and private.character_legacy_token_available(p_link,'combat') and exists(
    select 1 from private.character_legacy_token_entries(p_sheet #> '{modules,token_state_v1}') e
    join public.campaign_characters cc on cc.id=p_link
    join public.media_assets a on a.id=e.asset_id and a.slot='token' and a.visibility='private'
      and (a.campaign_character_id=p_link or a.character_id=private.character_media_source(cc))
    where e.kind='combat'));
$$;

create function public.choose_master_tabletop_legacy_token(p_link uuid,p_key text default null)
returns void language plpgsql security definer set search_path='' as $$
declare cc public.campaign_characters%rowtype;
begin
 if not private.can_manage_character_variants(p_link,true) then raise exception 'Token unavailable' using errcode='42501'; end if;
 select * into cc from public.campaign_characters where id=p_link for update;
 if not found or not private.can_manage_character_variants(p_link,true) then raise exception 'Token unavailable' using errcode='42501'; end if;
 if p_key is null then
  delete from private.character_token_selection where link_id=p_link and legacy_key is not null;
 else
  if not private.character_legacy_token_available(p_link,p_key) or not exists (
   select 1 from private.character_legacy_token_entries(private.character_variant_sheet(p_link) #> '{modules,token_state_v1}') e
   join public.media_assets a on a.id=e.asset_id and a.slot='token' and a.visibility='private'
    and (a.campaign_character_id=p_link or a.character_id=private.character_media_source(cc))
   where e.entry_key=p_key
  ) then raise exception 'Token unavailable' using errcode='42501'; end if;
  insert into private.character_token_selection(link_id,legacy_key) values(p_link,p_key)
   on conflict(link_id) do update set legacy_key=excluded.legacy_key,variant_id=null
   where character_token_selection.legacy_key is distinct from excluded.legacy_key;
 end if;
 if found then
  perform private.refresh_tabletop_character_variant(p_link);
  perform private.notify_character_variants(p_link,true);
 end if;
end;
$$;

create function public.list_master_tabletop_token_catalogue(p_link uuid)
returns table(link_id uuid,campaign_name text,id uuid,name text,available boolean,kind text,origin text,
 active boolean,editable boolean,legacy_key text,configured boolean,selected boolean)
language sql stable security definer set search_path='' as $$
 with source as materialized (
  select cc.id,private.character_media_source(cc) source_id,private.character_variant_sheet(cc.id) sheet
  from public.campaign_characters cc where cc.id=p_link and private.can_manage_character_variants(cc.id,true)
 ), appearance as materialized (
  select s.*,private.character_token_is_down(s.sheet,true,false) down
  from source s
 ), effective as materialized (
  select a.*,private.character_variant_image(a.id,a.down,a.sheet) file
  from appearance a
 )
 select r.link_id,r.campaign_name,r.id,r.name,r.available,r.kind,r.origin,
  case when e.file is not null then coalesce(v.file_id=e.file,false) else coalesce(r.legacy_key=chosen.entry_key,false) end,
  r.editable,r.legacy_key,r.id is not null or exists (
   select 1 from private.character_legacy_token_entries(e.sheet #> '{modules,token_state_v1}') l
   join public.media_assets ma on ma.id=l.asset_id and ma.slot='token' and ma.visibility='private'
    and (ma.campaign_character_id=e.id or ma.character_id=e.source_id)
   where l.entry_key=r.legacy_key
  ),coalesce(r.id=s.variant_id or r.legacy_key=s.legacy_key,false)
 from effective e
 cross join lateral public.list_character_token_variants(e.id,null) r
 left join lateral private.character_player_legacy_choice(e.id,e.source_id,e.sheet,e.down) chosen on e.file is null
 left join private.character_token_variants v on v.id=r.id and v.link_id=e.id
 left join private.character_token_selection s on s.link_id=e.id
 order by r.kind='variant',case r.kind when 'base' then 0 when 'combat' then 1 when 'down' then 2 else 3 end,r.name,r.id;
$$;

revoke all on function private.normalize_character_token_selection(),private.clear_hidden_legacy_token_selection(),
 private.character_player_legacy_choice(uuid,uuid,jsonb,boolean) from public,anon,authenticated;
revoke all on function public.choose_master_tabletop_legacy_token(uuid,text),public.list_master_tabletop_token_catalogue(uuid) from public,anon,authenticated;
grant execute on function public.choose_master_tabletop_legacy_token(uuid,text),public.list_master_tabletop_token_catalogue(uuid) to authenticated;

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
  'round_number',case when master and e.status='active' then greatest(e.round_number,1) end,
  'turn_index',case when master and e.status='active' then e.turn_index end,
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

-- Wrap the current initiative order using the existing encounter resource and revision.
create function public.advance_tabletop_encounter_turn(p_campaign uuid,p_encounter uuid,p_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters%rowtype; total integer;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 select x.* into e from public.campaign_encounters x
 join public.campaigns c on c.id=x.campaign_id and c.status<>'archived'
 where x.id=p_encounter and x.campaign_id=p_campaign and x.combat_v2 and x.status='active'
 for update of x;
 if not found or e.revision is distinct from p_revision then
  raise exception 'O combate foi alterado em outra sessão.' using errcode='40001';
 end if;
 select count(turn_order) into total from public.encounter_participants where encounter_id=e.id;
 if total=0 then raise exception 'Preencha a ordem de iniciativa.'; end if;
 update public.campaign_encounters set
  round_number=greatest(1,e.round_number)+case when e.turn_index+1>=total then 1 else 0 end,
  turn_index=case when e.turn_index+1>=total then 0 else e.turn_index+1 end
 where id=e.id returning * into e;
 return jsonb_build_object('revision',e.revision,'round_number',e.round_number,'turn_index',e.turn_index);
end;
$$;
revoke all on function public.advance_tabletop_encounter_turn(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.advance_tabletop_encounter_turn(uuid,uuid,bigint) to authenticated;

commit;
