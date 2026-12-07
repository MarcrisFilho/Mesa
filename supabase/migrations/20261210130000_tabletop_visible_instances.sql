begin;

alter table public.tabletop_tokens drop constraint tabletop_tokens_campaign_character_id_key;
create unique index tabletop_token_character_per_scene on public.tabletop_tokens(scene_id,campaign_character_id)
 where campaign_character_id is not null;
create index tabletop_tokens_character_idx on public.tabletop_tokens(campaign_character_id) where campaign_character_id is not null;

create function private.tabletop_token_uncovered(p_scene uuid,p_x numeric,p_y numeric) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists (
  select 1 from public.tabletop_scene_fog f cross join lateral jsonb_each(f.areas) area
  where f.scene_id=p_scene and (area.value->>'hidden')::boolean
   and p_x between (area.value->>'x')::numeric and (area.value->>'x')::numeric+(area.value->>'width')::numeric
   and p_y between (area.value->>'y')::numeric and (area.value->>'y')::numeric+(area.value->>'height')::numeric
 );
$$;
revoke all on function private.tabletop_token_uncovered(uuid,numeric,numeric) from public,anon,authenticated;
create function private.can_read_tabletop_token_area(p_scene uuid,p_x numeric,p_y numeric) returns boolean
language sql stable security definer set search_path='' as $$
 select private.can_view_tabletop_scene(p_scene) and private.tabletop_token_uncovered(p_scene,p_x,p_y);
$$;
revoke all on function private.can_read_tabletop_token_area(uuid,numeric,numeric) from public,anon,authenticated;
grant execute on function private.can_read_tabletop_token_area(uuid,numeric,numeric) to authenticated;

alter policy tabletop_tokens_read on public.tabletop_tokens using(
 exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))
 or (visibility='campaign' and private.can_read_tabletop_token_area(scene_id,x,y))
);
alter policy tabletop_events_read on public.tabletop_events using (
 private.can_view_tabletop_scene(scene_id) and (
  exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))
  or (visibility='campaign' and (actor_id=auth.uid() or token_id is not null and exists(
   select 1 from public.tabletop_tokens t where t.id=tabletop_events.token_id and t.scene_id=tabletop_events.scene_id)))
 ));

-- No token data enters the publication, including DELETE events.
create table public.tabletop_token_signals (
 id uuid primary key default gen_random_uuid(),
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 master boolean not null,
 revision bigint not null default 1,
 reset_revision bigint not null default 0,
 unique(scene_id,master)
);
alter table public.tabletop_token_signals enable row level security;
revoke all on public.tabletop_token_signals from public,anon,authenticated;
grant select on public.tabletop_token_signals to authenticated;
create policy tabletop_token_signals_read on public.tabletop_token_signals for select to authenticated using (
 private.can_view_tabletop_scene(scene_id) and master=exists(
  select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))
);

create table private.tabletop_token_revisions (
 token_id uuid primary key references public.tabletop_tokens(id) on delete cascade,
 master_revision bigint not null,
 player_revision bigint not null
);
revoke all on private.tabletop_token_revisions from public,anon,authenticated;

create function private.bump_tabletop_token_signal(p_scene uuid,p_master boolean,p_reset boolean default false) returns bigint
language sql security definer set search_path='' as $$
 insert into public.tabletop_token_signals as s(scene_id,master,reset_revision)
 select p_scene,p_master,case when p_reset then 1 else 0 end
  where exists(select 1 from public.tabletop_scenes where id=p_scene)
 on conflict(scene_id,master) do update set revision=s.revision+1,
  reset_revision=case when p_reset then s.revision+1 else s.reset_revision end
 returning revision;
$$;

create function private.signal_tabletop_token_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare old_public boolean:=false; new_public boolean:=false; master_version bigint; player_version bigint:=0;
begin
 if tg_op<>'INSERT' then
  old_public:=old.visibility='campaign' and private.tabletop_token_uncovered(old.scene_id,old.x,old.y);
  if tg_op='DELETE' or old.scene_id is distinct from new.scene_id then
   perform private.bump_tabletop_token_signal(old.scene_id,true);
   if old_public then perform private.bump_tabletop_token_signal(old.scene_id,false); end if;
  end if;
 end if;
 if tg_op<>'DELETE' then
  new_public:=new.visibility='campaign' and private.tabletop_token_uncovered(new.scene_id,new.x,new.y);
  master_version:=private.bump_tabletop_token_signal(new.scene_id,true);
  if new_public or (old_public and old.scene_id=new.scene_id) then
   player_version:=private.bump_tabletop_token_signal(new.scene_id,false);
  end if;
  insert into private.tabletop_token_revisions(token_id,master_revision,player_revision)
   values(new.id,master_version,player_version)
  on conflict(token_id) do update set master_revision=excluded.master_revision,player_revision=excluded.player_revision;
 end if;
 return null;
end;
$$;
create trigger zz_tabletop_token_signal after insert or update or delete on public.tabletop_tokens
 for each row execute function private.signal_tabletop_token_change();

create function private.signal_tabletop_fog_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform private.bump_tabletop_token_signal(new.scene_id,false,true);
 return null;
end;
$$;
create trigger tabletop_token_fog_signal after insert or update on public.tabletop_scene_fog
 for each row execute function private.signal_tabletop_fog_change();

create function public.read_tabletop_token_delta(p_scene uuid,p_after bigint default null,p_known uuid[] default '{}') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare gm boolean; current_signal public.tabletop_token_signals; reset boolean;
begin
 if not private.account_ready() or not private.can_view_tabletop_scene(p_scene) then
  raise exception 'Cena indisponível' using errcode='42501';
 end if;
 select private.is_campaign_master(s.campaign_id) into gm from public.tabletop_scenes s where s.id=p_scene;
 select * into current_signal from public.tabletop_token_signals where scene_id=p_scene and master=gm;
 reset:=p_after is null or p_after<coalesce(current_signal.reset_revision,0) or p_after>coalesce(current_signal.revision,0);
 return (
  with visible as not materialized (
   select t from public.tabletop_tokens t
   where t.scene_id=p_scene and (gm or t.visibility='campaign' and private.tabletop_token_uncovered(t.scene_id,t.x,t.y))
  )
  select jsonb_build_object('revision',coalesce(current_signal.revision,0),'reset',reset,
   'rows',coalesce((select jsonb_agg(to_jsonb(v.t)) from visible v left join private.tabletop_token_revisions r on r.token_id=(v.t).id
    where reset or case when gm then r.master_revision else r.player_revision end>p_after),'[]'::jsonb),
   'removed',case when reset then '[]'::jsonb else coalesce((
    select jsonb_agg(k.id) from unnest(p_known) k(id) where not exists(select 1 from visible v where (v.t).id=k.id)
   ),'[]'::jsonb) end)
 );
end;
$$;

revoke all on function private.bump_tabletop_token_signal(uuid,boolean,boolean),private.signal_tabletop_token_change(),
 private.signal_tabletop_fog_change(),public.read_tabletop_token_delta(uuid,bigint,uuid[]) from public,anon,authenticated;
grant execute on function public.read_tabletop_token_delta(uuid,bigint,uuid[]) to authenticated;

alter publication supabase_realtime drop table public.tabletop_tokens,public.tabletop_events,public.tabletop_objects;
alter publication supabase_realtime add table public.tabletop_token_signals;


create or replace function public.manage_my_tabletop_token(p_scene uuid,p_link uuid,p_action text,p_token uuid default null,p_revision bigint default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s public.tabletop_scenes%rowtype;
 cc public.campaign_characters%rowtype; t public.tabletop_tokens%rowtype;
begin
 if actor is null or not private.account_ready() or p_action not in ('add','remove') then raise exception 'Token unavailable'; end if;
 select * into s from public.tabletop_scenes where id=p_scene for share;
 select * into cc from public.campaign_characters where id=p_link;
 if s.id is null or s.status<>'active' or cc.id is null or cc.campaign_id<>s.campaign_id
  or cc.kind<>'player_character' or cc.link_state<>'live' or cc.owner_id<>actor
  or not private.is_campaign_member(s.campaign_id) or not private.can_view_tabletop_scene(s.id)
 then raise exception 'Token unavailable'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mesa.player-token:'||p_link::text,0));
 select * into t from public.tabletop_tokens where campaign_character_id=p_link and scene_id=p_scene for update;
 if p_action='add' then
  if t.id is not null then return t.id; end if;
  insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,visibility,x,y,size)
   values(p_scene,p_link,left(cc.name,120),'campaign',.5,.5,1)
   on conflict(scene_id,campaign_character_id) where campaign_character_id is not null do nothing returning id into p_token;
  return coalesce(p_token,(select id from public.tabletop_tokens where scene_id=p_scene and campaign_character_id=p_link));
 end if;
 if t.id is null or t.id<>p_token or t.revision<>p_revision then raise exception 'Token changed or unavailable'; end if;
 delete from public.tabletop_tokens where id=t.id;
 return t.id;
end;
$$;

create or replace function private.encounter_participant_shared(p public.encounter_participants) returns boolean
language sql stable set search_path='' as $$
 select p.visibility='campaign' and p.campaign_character_id is not null
 and (p.kind<>'player_character' or exists(select 1 from public.tabletop_team_status t where t.link_id=p.campaign_character_id))
 and (
  (p.token_id is null and (coalesce(p.instance_number,1)>1 or not exists(
   select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
   where t.campaign_character_id=p.campaign_character_id and s.status='active')))
  or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
   where (t.id=p.token_id or p.token_id is null and coalesce(p.instance_number,1)=1 and t.campaign_character_id=p.campaign_character_id)
    and t.visibility='campaign' and t.name_visible and s.status='active'
    and private.tabletop_token_uncovered(t.scene_id,t.x,t.y))
 )
$$;

create function private.signal_encounter_token_crossing() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.visibility='campaign' and old.name_visible and
   (private.tabletop_token_uncovered(old.scene_id,old.x,old.y) is distinct from
    private.tabletop_token_uncovered(new.scene_id,new.x,new.y) or old.scene_id<>new.scene_id)
   and exists(select 1 from public.tabletop_scenes s where s.id in (old.scene_id,new.scene_id) and s.status='active')
 then
  update public.encounter_live_state s set revision=s.revision+1
  where exists(select 1 from public.encounter_participants p where p.encounter_id=s.encounter_id and p.visibility='campaign'
   and (p.token_id=new.id or p.token_id is null and coalesce(p.instance_number,1)=1 and p.campaign_character_id=new.campaign_character_id));
 end if;
 return null;
end;
$$;
create trigger encounter_token_crossing after update of x,y,scene_id on public.tabletop_tokens
 for each row execute function private.signal_encounter_token_crossing();
revoke all on function private.signal_encounter_token_crossing() from public,anon,authenticated;

create function private.signal_encounter_scene_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.encounter_live_state set revision=revision+1
 where campaign_id=new.campaign_id and encounter_id is not null;
 return null;
end;
$$;
create trigger encounter_scene_access after update of status on public.tabletop_scenes
 for each row when (new.status='active' and old.status is distinct from new.status)
 execute function private.signal_encounter_scene_access();
revoke all on function private.signal_encounter_scene_access() from public,anon,authenticated;

create or replace function private.sync_encounter_token_visibility() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if old.visibility<>'campaign' or not old.name_visible
   or not private.tabletop_token_uncovered(old.scene_id,old.x,old.y) then
   update public.encounter_participants p set visibility='master'
   where p.visibility='campaign' and (p.token_id=old.id or p.token_id is null and coalesce(p.instance_number,1)=1
    and p.campaign_character_id=old.campaign_character_id and exists(
     select 1 from public.tabletop_scenes s where s.id=old.scene_id and s.status='active'));
  end if;
  return old;
 end if;
 if tg_op='INSERT' and new.visibility='campaign' and new.name_visible
  and private.tabletop_token_uncovered(new.scene_id,new.x,new.y) then
  return new;
 end if;
 update public.encounter_live_state s set revision=s.revision+1
 where exists(select 1 from public.encounter_participants p where p.encounter_id=s.encounter_id and p.visibility='campaign'
  and (p.token_id=new.id or p.token_id is null and coalesce(p.instance_number,1)=1 and p.campaign_character_id=new.campaign_character_id
   and exists(select 1 from public.tabletop_scenes scene where scene.id=new.scene_id and scene.status='active')));
 return new;
end $$;

create trigger encounter_token_placement after insert on public.tabletop_tokens
 for each row when (new.campaign_character_id is not null)
 execute function private.sync_encounter_token_visibility();

-- DELETE carries only an opaque replica identity, never the participant identifier.
alter table public.encounter_live_cards add column realtime_key uuid not null default gen_random_uuid();
alter table public.encounter_player_cards add column realtime_key uuid not null default gen_random_uuid();
create unique index encounter_live_cards_realtime_key on public.encounter_live_cards(realtime_key);
create unique index encounter_player_cards_realtime_key on public.encounter_player_cards(realtime_key);
alter table public.encounter_live_cards replica identity using index encounter_live_cards_realtime_key;
alter table public.encounter_player_cards replica identity using index encounter_player_cards_realtime_key;

create or replace function private.signal_tabletop_fog_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform private.bump_tabletop_token_signal(new.scene_id,false,true);
 update public.encounter_live_state live set revision=live.revision+1
  from public.tabletop_scenes s where s.id=new.scene_id and s.status='active'
   and live.campaign_id=s.campaign_id and live.encounter_id is not null;
 return null;
end;
$$;

create or replace function private.can_read_asset_before_encounters(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id)))
 or private.can_read_team_portrait(p)
 or exists(select 1 from public.clue_revelations r where r.media_asset_id=p.id
  and r.campaign_id=p.campaign_id and private.is_campaign_member(r.campaign_id)
  and (r.recipient_id is null or r.recipient_id=auth.uid()))
 or exists(select 1 from public.tabletop_scenes s where (s.map_asset_id=p.id or s.cover_asset_id=p.id)
  and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.image_asset_id=p.id and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' and private.can_read_tabletop_token_area(t.scene_id,t.x,t.y) or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.automatic_image_asset_id=p.id and t.campaign_character_id=p.campaign_character_id
   and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' and private.can_read_tabletop_token_area(t.scene_id,t.x,t.y) or private.is_campaign_master(s.campaign_id)))
 or private.can_read_live_token_asset(p)
 or exists(select 1 from public.narrative_npcs n join public.tabletop_tokens t on t.narrative_npc_id=n.id
  join public.tabletop_scenes s on s.id=t.scene_id
  where p.id=n.portrait_asset_id and p.campaign_id=n.campaign_id
   and s.campaign_id=n.campaign_id and t.visibility='campaign' and t.name_visible and private.can_read_tabletop_token_area(s.id,t.x,t.y)
   and private.can_view_tabletop_scene(s.id)));
$$;

create or replace function private.can_read_live_token_asset(p public.media_assets) returns boolean
 language sql stable security definer set search_path='' as $$
 select p.character_id is not null and p.slot='token' and p.visibility='private'
  and exists(select 1 from public.tabletop_tokens t
   join public.tabletop_scenes s on s.id=t.scene_id
   join public.campaign_characters cc on cc.id=t.campaign_character_id
   where t.automatic_image_asset_id=p.id and private.character_media_source(cc)=p.character_id
    and cc.campaign_id=s.campaign_id and private.can_view_tabletop_scene(s.id)
    and (t.visibility='campaign' and private.tabletop_token_uncovered(t.scene_id,t.x,t.y) or private.is_campaign_master(s.campaign_id)));
$$;

commit;
