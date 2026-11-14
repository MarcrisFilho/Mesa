begin;
-- Public team vitals contain only the fields intentionally shared with campaign members.
create table public.tabletop_team_status (
 link_id uuid primary key references public.campaign_characters(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 owner_id uuid not null references auth.users(id),
 name text not null,
 portrait_asset_id uuid,
 pv_current numeric, pv_max numeric, pe_current numeric, pe_max numeric,
 san_current numeric, san_max numeric, conditions jsonb not null default '[]'::jsonb,
 updated_at timestamptz not null default now()
);
create index tabletop_team_status_campaign_idx on public.tabletop_team_status(campaign_id);
alter table public.tabletop_team_status enable row level security;
create policy tabletop_team_status_read on public.tabletop_team_status for select to authenticated
 using(private.account_ready() and (private.is_campaign_master(campaign_id) or private.is_campaign_member(campaign_id)));
revoke all on public.tabletop_team_status from public,anon,authenticated;
grant select on public.tabletop_team_status to authenticated;

create function private.tabletop_team_conditions(p_sheet jsonb) returns jsonb
 language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',entry.value->>'id','label',entry.value->>'label') order by entry.ordinal),'[]'::jsonb)
 from jsonb_array_elements(coalesce(p_sheet->'conditions','[]'::jsonb)) with ordinality entry(value,ordinal)
 where coalesce(p_sheet #>> array['modules','condition_'||(entry.ordinal-1)::text,'active'],'true')<>'false';
$$;
revoke all on function private.tabletop_team_conditions(jsonb) from public,anon,authenticated;

create function private.sync_tabletop_team_status() returns trigger
 language plpgsql security definer set search_path='' as $$
declare source_id uuid; c public.characters%rowtype; link_row public.campaign_characters%rowtype;
begin
 if tg_table_name='characters' then
  source_id:=new.id;
 else
  if tg_op='DELETE' then delete from public.tabletop_team_status where link_id=old.id; return old; end if;
  if new.link_state<>'live' or new.kind<>'player_character' then
   delete from public.tabletop_team_status where link_id=new.id; return new;
  end if;
  source_id:=new.source_character_id;
 end if;
 select * into c from public.characters where id=source_id;
 if not found then return new; end if;
 for link_row in select * from public.campaign_characters
   where source_character_id=c.id and owner_id=c.owner_id and link_state='live' and kind='player_character'
 loop
  insert into public.tabletop_team_status(link_id,campaign_id,owner_id,name,portrait_asset_id,
   pv_current,pv_max,pe_current,pe_max,san_current,san_max,conditions,updated_at)
  values(link_row.id,link_row.campaign_id,c.owner_id,c.name,
   nullif(c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}','')::uuid,
   nullif(c.sheet_data #>> '{resources,pv,current}','')::numeric,
   nullif(c.sheet_data #>> '{resources,pv,max}','')::numeric,
   nullif(c.sheet_data #>> '{resources,pe,current}','')::numeric,
   nullif(c.sheet_data #>> '{resources,pe,max}','')::numeric,
   nullif(c.sheet_data #>> '{resources,sanidade,current}','')::numeric,
   nullif(c.sheet_data #>> '{resources,sanidade,max}','')::numeric,
   private.tabletop_team_conditions(c.sheet_data),now())
  on conflict(link_id) do update set name=excluded.name,portrait_asset_id=excluded.portrait_asset_id,
   pv_current=excluded.pv_current,pv_max=excluded.pv_max,pe_current=excluded.pe_current,
   pe_max=excluded.pe_max,san_current=excluded.san_current,san_max=excluded.san_max,
   conditions=excluded.conditions,updated_at=now();
 end loop;
 return new;
end $$;
create trigger tabletop_team_character_sync after update of name,sheet_data on public.characters
 for each row execute function private.sync_tabletop_team_status();
create trigger tabletop_team_link_sync after insert or update or delete on public.campaign_characters
 for each row execute function private.sync_tabletop_team_status();
revoke all on function private.sync_tabletop_team_status() from public,anon,authenticated;
insert into public.tabletop_team_status(link_id,campaign_id,owner_id,name,portrait_asset_id,
 pv_current,pv_max,pe_current,pe_max,san_current,san_max,conditions)
select cc.id,cc.campaign_id,c.owner_id,c.name,
 nullif(c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}','')::uuid,
 nullif(c.sheet_data #>> '{resources,pv,current}','')::numeric,
 nullif(c.sheet_data #>> '{resources,pv,max}','')::numeric,
 nullif(c.sheet_data #>> '{resources,pe,current}','')::numeric,
 nullif(c.sheet_data #>> '{resources,pe,max}','')::numeric,
 nullif(c.sheet_data #>> '{resources,sanidade,current}','')::numeric,
 nullif(c.sheet_data #>> '{resources,sanidade,max}','')::numeric,
 private.tabletop_team_conditions(c.sheet_data)
from public.campaign_characters cc join public.characters c
 on c.id=cc.source_character_id and c.owner_id=cc.owner_id
where cc.link_state='live' and cc.kind='player_character';
alter publication supabase_realtime add table public.tabletop_team_status;

-- Only the portrait selected on a live original is visible to team members.
create function private.can_read_team_portrait(p public.media_assets) returns boolean
 language sql stable security definer set search_path='' as $$
 select p.character_id is not null and p.slot='portrait' and exists(
  select 1 from public.tabletop_team_status t where t.portrait_asset_id=p.id
   and t.owner_id=(select owner_id from public.characters where id=p.character_id)
   and (private.is_campaign_master(t.campaign_id) or private.is_campaign_member(t.campaign_id)));
$$;
revoke all on function private.can_read_team_portrait(public.media_assets) from public,anon,authenticated;
grant execute on function private.can_read_team_portrait(public.media_assets) to authenticated;
create or replace function private.can_read_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id)))
 or private.can_read_team_portrait(p)
 or exists(select 1 from public.clue_revelations r where r.media_asset_id=p.id
  and r.campaign_id=p.campaign_id and private.is_campaign_member(r.campaign_id)
  and (r.recipient_id is null or r.recipient_id=auth.uid()))
 or exists(select 1 from public.tabletop_scenes s where s.map_asset_id=p.id
  and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.image_asset_id=p.id and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.automatic_image_asset_id=p.id and t.campaign_character_id=p.campaign_character_id
   and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)))
 or private.can_read_live_token_asset(p)
 or exists(select 1 from public.narrative_npcs n join public.tabletop_tokens t on t.narrative_npc_id=n.id
  join public.tabletop_scenes s on s.id=t.scene_id
  where p.id=n.portrait_asset_id and p.campaign_id=n.campaign_id
   and s.campaign_id=n.campaign_id and t.visibility='campaign' and t.name_visible
   and private.can_view_tabletop_scene(s.id)));
$$;

create function public.manage_my_tabletop_token(p_scene uuid,p_link uuid,p_action text,p_token uuid default null,p_revision bigint default null)
 returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); s public.tabletop_scenes%rowtype; source_scene public.tabletop_scenes%rowtype;
 cc public.campaign_characters%rowtype; t public.tabletop_tokens%rowtype;
begin
 if actor is null or not private.account_ready() or p_action not in ('add','remove') then raise exception 'Token unavailable'; end if;
 select * into s from public.tabletop_scenes where id=p_scene;
 select * into cc from public.campaign_characters where id=p_link;
 if s.id is null or s.status<>'active' or cc.id is null or cc.campaign_id<>s.campaign_id
  or cc.kind<>'player_character' or cc.link_state<>'live' or cc.owner_id<>actor
  or not private.is_campaign_member(s.campaign_id) or not private.can_view_tabletop_scene(s.id)
 then raise exception 'Token unavailable'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mesa.player-token:'||p_link::text,0));
 select * into t from public.tabletop_tokens where campaign_character_id=p_link for update;
 if p_action='add' then
  if t.id is not null then
   if t.scene_id<>p_scene then
    select * into source_scene from public.tabletop_scenes where id=t.scene_id;
    if source_scene.id is null or source_scene.campaign_id<>s.campaign_id
    then raise exception 'Token belongs to another campaign'; end if;
    -- Keep the same row, coordinates, visibility, size and image references.
    update public.tabletop_tokens set scene_id=p_scene where id=t.id;
    insert into public.tabletop_events(scene_id,actor_id,command_id,event_type,token_id,payload,visibility)
     values(source_scene.id,actor,gen_random_uuid(),'token_transferred',t.id,
      jsonb_build_object('destination',p_scene),t.visibility),
      (p_scene,actor,gen_random_uuid(),'token_transferred',t.id,
      jsonb_build_object('source',source_scene.id),t.visibility);
   end if;
   return t.id;
  end if;
  insert into public.tabletop_tokens(scene_id,campaign_character_id,display_name,visibility,x,y,size)
   values(p_scene,p_link,left(cc.name,120),'campaign',.5,.5,1) returning id into p_token;
  return p_token;
 end if;
 if t.id is null or t.id<>p_token or t.scene_id<>p_scene or t.revision<>p_revision
 then raise exception 'Token changed or unavailable'; end if;
 delete from public.tabletop_tokens where id=t.id;
 return t.id;
end $$;
revoke all on function public.manage_my_tabletop_token(uuid,uuid,text,uuid,bigint) from public,anon,authenticated;
grant execute on function public.manage_my_tabletop_token(uuid,uuid,text,uuid,bigint) to authenticated;

create function public.set_my_tabletop_appearance(p_token uuid,p_mode text,p_revision bigint)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tabletop_tokens%rowtype; cc public.campaign_characters%rowtype;
 s public.tabletop_scenes%rowtype; c public.characters%rowtype; downed boolean;
begin
 if actor is null or not private.account_ready() or p_mode not in ('normal','combat','down')
 then raise exception 'Appearance unavailable'; end if;
 select * into t from public.tabletop_tokens where id=p_token for update;
 select * into cc from public.campaign_characters where id=t.campaign_character_id;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 if t.id is null or t.revision<>p_revision or cc.id is null or cc.kind<>'player_character'
  or cc.link_state<>'live' or cc.owner_id<>actor or cc.campaign_id<>s.campaign_id
  or s.status<>'active' or not private.is_campaign_member(s.campaign_id)
  or not private.can_view_tabletop_scene(s.id)
 then raise exception 'Appearance unavailable'; end if;
 select * into c from public.characters where id=cc.source_character_id and owner_id=actor for update;
 if not found then raise exception 'Original unavailable'; end if;
 select exists(select 1 from jsonb_array_elements(private.tabletop_team_conditions(c.sheet_data)) condition
  where lower(coalesce(condition->>'id','')||' '||coalesce(condition->>'label','')) ~ '(ca[ií]do|morrendo)') into downed;
 if (p_mode='down' and not downed) or (p_mode<>'down' and downed)
 then raise exception 'Appearance must follow the sheet condition'; end if;
 if p_mode<>'down' then
  update public.characters set sheet_data=jsonb_set(
   jsonb_set(c.sheet_data,'{modules,token_state_v1}',coalesce(c.sheet_data #> '{modules,token_state_v1}','{}'::jsonb),true),
   '{modules,token_state_v1,in_combat}',to_jsonb(p_mode='combat'),true) where id=c.id;
 end if;
 update public.tabletop_tokens set visual_state=case when p_mode='down' then 'down' else 'normal' end
  where id=t.id returning * into t;
 return t;
end $$;
revoke all on function public.set_my_tabletop_appearance(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.set_my_tabletop_appearance(uuid,text,bigint) to authenticated;
commit;
