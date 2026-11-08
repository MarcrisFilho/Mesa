-- Etapa 11: aplicar manualmente somente após verificar 001–10 no projeto correto.
-- A migração 10 aplicada pelo proprietário não é alterada nem reaplicada aqui.
begin;

create table public.tabletop_scenes (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 description text not null default '' check(length(description)<=5000),
 status text not null default 'prepared' check(status in ('prepared','active','archived')),
 visibility text not null default 'master' check(visibility in ('master','campaign','selected')),
 map_asset_id uuid references public.media_assets(id) on delete set null,
 width integer not null default 1600 check(width between 100 and 8192),
 height integer not null default 900 check(height between 100 and 8192),
 initial_zoom numeric not null default 1 check(initial_zoom between 0.2 and 4),
 revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index tabletop_scenes_campaign_idx on public.tabletop_scenes(campaign_id,created_at desc);
create trigger tabletop_scenes_revision before update on public.tabletop_scenes for each row execute function private.bump_revision();

create table public.tabletop_scene_access (
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 granted_at timestamptz not null default now(),
 primary key(scene_id,user_id)
);
create index tabletop_scene_access_user_idx on public.tabletop_scene_access(user_id,scene_id);

create function private.can_view_tabletop_scene(p_scene uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tabletop_scenes s where s.id=p_scene
  and private.account_ready() and (private.is_campaign_master(s.campaign_id)
   or (s.status='active' and private.is_campaign_member(s.campaign_id)
    and (s.visibility='campaign' or (s.visibility='selected' and exists(
      select 1 from public.tabletop_scene_access a where a.scene_id=s.id and a.user_id=auth.uid()))))));
$$;

create function private.guard_tabletop_scene() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and new.campaign_id is distinct from old.campaign_id then raise exception 'Campaign is immutable'; end if;
 if new.map_asset_id is not null and not exists(select 1 from public.media_assets a
  where a.id=new.map_asset_id and a.campaign_id=new.campaign_id and a.slot='image' and a.visibility='private')
 then raise exception 'Map asset must be private and belong to this campaign'; end if;
 return new;
end $$;
create trigger tabletop_scene_guard before insert or update on public.tabletop_scenes for each row execute function private.guard_tabletop_scene();

create table public.tabletop_tokens (
 id uuid primary key default gen_random_uuid(),
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 campaign_character_id uuid not null unique references public.campaign_characters(id) on delete cascade,
 x numeric not null default 0.5 check(x between 0 and 1),y numeric not null default 0.5 check(y between 0 and 1),
 size numeric not null default 1 check(size between 0.4 and 3),
 display_name text not null check(length(trim(display_name)) between 1 and 120),
 name_visible boolean not null default true,
 visibility text not null default 'campaign' check(visibility in ('master','campaign')),
 image_asset_id uuid references public.media_assets(id) on delete set null,
 visual_state text not null default 'normal' check(visual_state in ('normal','wounded','down','marked')),
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default now(),
 check(name_visible or display_name='Desconhecido')
);
create index tabletop_tokens_scene_idx on public.tabletop_tokens(scene_id);
create trigger tabletop_tokens_revision before update on public.tabletop_tokens for each row execute function private.bump_revision();
create function private.guard_tabletop_token() returns trigger language plpgsql set search_path='' as $$
declare scene_campaign uuid;
begin
 select campaign_id into scene_campaign from public.tabletop_scenes where id=new.scene_id;
 if not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=scene_campaign)
 then raise exception 'Token and entity must belong to same campaign'; end if;
 if new.image_asset_id is not null and not exists(select 1 from public.media_assets a where a.id=new.image_asset_id
  and a.campaign_id=scene_campaign and a.slot='token' and a.visibility='private')
 then raise exception 'Token image must be private and belong to this campaign'; end if;
 if tg_op='UPDATE' and new.campaign_character_id is distinct from old.campaign_character_id then raise exception 'Entity link is immutable'; end if;
 return new;
end $$;
create trigger tabletop_token_guard before insert or update on public.tabletop_tokens for each row execute function private.guard_tabletop_token();

create table public.tabletop_links (
 id uuid primary key default gen_random_uuid(),
 source_scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 destination_scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 kind text not null default 'passage' check(kind in ('door','stairs','passage','portal','entrance','exit')),
 x numeric not null check(x between 0 and 1),y numeric not null check(y between 0 and 1),
 destination_x numeric not null default 0.5 check(destination_x between 0 and 1),
 destination_y numeric not null default 0.5 check(destination_y between 0 and 1),
 visible boolean not null default false,enabled boolean not null default true,
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default now(),
 check(source_scene_id<>destination_scene_id)
);
create index tabletop_links_source_idx on public.tabletop_links(source_scene_id);
create trigger tabletop_links_revision before update on public.tabletop_links for each row execute function private.bump_revision();
create function private.guard_tabletop_link() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.tabletop_scenes s join public.tabletop_scenes d on d.id=new.destination_scene_id
  where s.id=new.source_scene_id and s.campaign_id=d.campaign_id) then raise exception 'Linked scenes must share a campaign'; end if;
 return new;
end $$;
create trigger tabletop_link_guard before insert or update on public.tabletop_links for each row execute function private.guard_tabletop_link();

create table public.tabletop_objects (
 id uuid primary key default gen_random_uuid(),scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),
 description text not null default '' check(length(description)<=2000),
 kind text not null default 'marker' check(kind in ('marker','clue','note','item')),
 x numeric not null check(x between 0 and 1),y numeric not null check(y between 0 and 1),
 visible boolean not null default false,
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default now()
);
create index tabletop_objects_scene_idx on public.tabletop_objects(scene_id);
create trigger tabletop_objects_revision before update on public.tabletop_objects for each row execute function private.bump_revision();

create table public.tabletop_events (
 id uuid primary key default gen_random_uuid(),scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 actor_id uuid not null references auth.users(id),command_id uuid not null,
 event_type text not null check(event_type in ('token_moved','token_transferred','group_transferred','passage_revealed','passage_hidden','object_revealed','object_hidden')),
 token_id uuid references public.tabletop_tokens(id) on delete set null,
 payload jsonb not null default '{}' check(octet_length(payload::text)<=4096),
 visibility text not null default 'campaign' check(visibility in ('master','campaign')),
 created_at timestamptz not null default now(),unique(actor_id,command_id)
);
create index tabletop_events_scene_idx on public.tabletop_events(scene_id,created_at desc);
create function private.audit_tabletop_visibility() returns trigger language plpgsql security definer set search_path='' as $$
declare target_scene uuid;kind text;
begin
 if old.visible is distinct from new.visible and auth.uid() is not null then
  if tg_table_name='tabletop_links' then target_scene:=new.source_scene_id;kind:='passage_';
  else target_scene:=new.scene_id;kind:='object_'; end if;
  insert into public.tabletop_events(scene_id,actor_id,command_id,event_type,payload,visibility)
  values(target_scene,auth.uid(),gen_random_uuid(),kind||case when new.visible then 'revealed' else 'hidden' end,
   jsonb_build_object('id',new.id),case when new.visible then 'campaign' else 'master' end);
 end if;
 return new;
end $$;
create trigger tabletop_link_visibility_audit after update of visible on public.tabletop_links
 for each row execute function private.audit_tabletop_visibility();
create trigger tabletop_object_visibility_audit after update of visible on public.tabletop_objects
 for each row execute function private.audit_tabletop_visibility();

create table public.tabletop_attack_requests (
 id uuid primary key default gen_random_uuid(),
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 actor_id uuid not null references auth.users(id),command_id uuid not null,
 attacker_token_id uuid references public.tabletop_tokens(id) on delete set null,
 target_token_id uuid references public.tabletop_tokens(id) on delete set null,
 attack_id text not null check(length(attack_id) between 1 and 80),
 attack_roll_id uuid not null unique references public.dice_rolls(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','hit','missed','cancelled')),
 resolved_by uuid references auth.users(id),resolution_command uuid,
 damage_roll_id uuid unique references public.dice_rolls(id) on delete set null,
 resource_action_id uuid references public.game_actions(id) on delete set null,
 resolution jsonb check(resolution is null or octet_length(resolution::text)<=4096),
 created_at timestamptz not null default now(),resolved_at timestamptz,
 unique(actor_id,command_id),unique(resolved_by,resolution_command),
 check(attacker_token_id is distinct from target_token_id),
 check((status='pending' and resolved_by is null and resolution_command is null and resolved_at is null)
   or (status in ('hit','missed') and resolved_by is not null and resolution_command is not null and resolved_at is not null)
   or (status='cancelled' and resolved_at is not null))
);
create index tabletop_attack_scene_idx on public.tabletop_attack_requests(scene_id,created_at desc);
create function private.cancel_tabletop_attacks_for_token() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.tabletop_attack_requests set status='cancelled',resolved_at=now(),resolution='{"reason":"token_removed"}'::jsonb
 where status='pending' and (attacker_token_id=old.id or target_token_id=old.id);
 return old;
end $$;
create trigger tabletop_token_cancel_attacks before delete on public.tabletop_tokens
 for each row execute function private.cancel_tabletop_attacks_for_token();

alter table public.tabletop_scenes enable row level security;
alter table public.tabletop_scene_access enable row level security;
alter table public.tabletop_tokens enable row level security;
alter table public.tabletop_links enable row level security;
alter table public.tabletop_objects enable row level security;
alter table public.tabletop_events enable row level security;
alter table public.tabletop_attack_requests enable row level security;
create policy tabletop_scenes_read on public.tabletop_scenes for select to authenticated using(private.can_view_tabletop_scene(id));
create policy tabletop_scenes_write on public.tabletop_scenes for all to authenticated using(private.account_ready() and private.is_campaign_master(campaign_id)) with check(private.account_ready() and private.is_campaign_master(campaign_id));
create policy tabletop_access_read on public.tabletop_scene_access for select to authenticated using(private.account_ready() and exists(
 select 1 from public.tabletop_scenes s where s.id=scene_id and
 (private.is_campaign_master(s.campaign_id) or (user_id=auth.uid() and s.status='active'
  and s.visibility='selected' and private.is_campaign_member(s.campaign_id)))));
create policy tabletop_access_write on public.tabletop_scene_access for all to authenticated using(exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))) with check(exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id) and private.account_ready() and exists(select 1 from public.campaign_members m where m.campaign_id=s.campaign_id and m.user_id=tabletop_scene_access.user_id)));
create policy tabletop_tokens_read on public.tabletop_tokens for select to authenticated using(private.can_view_tabletop_scene(scene_id) and (visibility='campaign' or exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))));
create policy tabletop_tokens_write on public.tabletop_tokens for all to authenticated using(exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))) with check(exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id)));
create policy tabletop_links_read on public.tabletop_links for select to authenticated using(private.can_view_tabletop_scene(source_scene_id) and (visible or exists(select 1 from public.tabletop_scenes s where s.id=source_scene_id and private.is_campaign_master(s.campaign_id))));
create policy tabletop_links_write on public.tabletop_links for all to authenticated using(exists(select 1 from public.tabletop_scenes s where s.id=source_scene_id and private.is_campaign_master(s.campaign_id))) with check(exists(select 1 from public.tabletop_scenes s where s.id=source_scene_id and private.is_campaign_master(s.campaign_id)));
create policy tabletop_objects_read on public.tabletop_objects for select to authenticated using(private.can_view_tabletop_scene(scene_id) and (visible or exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))));
create policy tabletop_objects_write on public.tabletop_objects for all to authenticated using(exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))) with check(exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id)));
create policy tabletop_events_read on public.tabletop_events for select to authenticated using(private.can_view_tabletop_scene(scene_id) and (visibility='campaign' or exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))));
create policy tabletop_attacks_read on public.tabletop_attack_requests for select to authenticated using(
 private.account_ready() and (actor_id=auth.uid() and private.can_view_tabletop_scene(scene_id)
 or exists(select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id))));

revoke all on public.tabletop_scenes,public.tabletop_scene_access,public.tabletop_tokens,public.tabletop_links,public.tabletop_objects,public.tabletop_events from public,anon,authenticated;
revoke all on public.tabletop_attack_requests from public,anon,authenticated;
grant select on public.tabletop_scenes,public.tabletop_scene_access,public.tabletop_tokens,public.tabletop_links,public.tabletop_objects,public.tabletop_events to authenticated;
grant select on public.tabletop_attack_requests to authenticated;
grant select on public.tabletop_scenes,public.tabletop_scene_access,public.tabletop_tokens,public.tabletop_links,public.tabletop_objects,public.tabletop_events,public.tabletop_attack_requests to service_role;
grant insert(campaign_id,name,description,status,visibility,map_asset_id,width,height,initial_zoom) on public.tabletop_scenes to authenticated;
grant update(name,description,status,visibility,map_asset_id,width,height,initial_zoom) on public.tabletop_scenes to authenticated;
grant insert(scene_id,user_id) on public.tabletop_scene_access to authenticated;
grant delete on public.tabletop_scene_access to authenticated;
grant insert(scene_id,campaign_character_id,x,y,size,display_name,name_visible,visibility,image_asset_id,visual_state) on public.tabletop_tokens to authenticated;
grant update(size,display_name,name_visible,visibility,image_asset_id,visual_state) on public.tabletop_tokens to authenticated;
grant delete on public.tabletop_tokens to authenticated;
grant insert(source_scene_id,destination_scene_id,name,kind,x,y,destination_x,destination_y,visible,enabled) on public.tabletop_links to authenticated;
grant update(name,kind,x,y,destination_x,destination_y,visible,enabled) on public.tabletop_links to authenticated;
grant delete on public.tabletop_links to authenticated;
grant insert(scene_id,name,description,kind,x,y,visible) on public.tabletop_objects to authenticated;
grant update(name,description,kind,x,y,visible) on public.tabletop_objects to authenticated;
grant delete on public.tabletop_objects to authenticated;
revoke all on function private.can_view_tabletop_scene(uuid),private.guard_tabletop_scene(),private.guard_tabletop_token(),private.guard_tabletop_link(),private.cancel_tabletop_attacks_for_token(),private.audit_tabletop_visibility() from public,anon,authenticated;
grant execute on function private.can_view_tabletop_scene(uuid) to authenticated;

-- Map assets remain private in media_assets. Only a visible, active scene can
-- extend signed-URL access to a player; the existing Storage guard calls this helper.
create or replace function private.can_read_asset(p public.media_assets) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id)))
 or exists(select 1 from public.clue_revelations r where r.media_asset_id=p.id
  and r.campaign_id=p.campaign_id and private.is_campaign_member(r.campaign_id)
  and (r.recipient_id is null or r.recipient_id=auth.uid()))
 or exists(select 1 from public.tabletop_scenes s where s.map_asset_id=p.id
  and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.image_asset_id=p.id and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id))));
$$;
create function private.keep_tabletop_map_private() returns trigger language plpgsql set search_path='' as $$
begin
 if new.visibility<>'private' and (exists(select 1 from public.tabletop_scenes where map_asset_id=new.id)
  or exists(select 1 from public.tabletop_tokens where image_asset_id=new.id))
 then raise exception 'Tabletop images must remain private'; end if;
 return new;
end $$;
create trigger tabletop_map_asset_guard before update of visibility on public.media_assets for each row execute function private.keep_tabletop_map_private();
revoke all on function private.keep_tabletop_map_private() from public,anon,authenticated;

-- No raw UPDATE of position is granted. Movement is checked atomically.
create function public.move_tabletop_token(p_token uuid,p_x numeric,p_y numeric,p_revision bigint,p_command uuid)
returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.tabletop_tokens%rowtype;s public.tabletop_scenes%rowtype;owner uuid;prior public.tabletop_events%rowtype;
begin
 if actor is null or p_command is null or p_x is null or p_y is null or p_x not between 0 and 1 or p_y not between 0 and 1 or not private.account_ready() then raise exception 'Invalid move'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mesa.tabletop.move:'||actor::text||':'||p_command::text,0));
 select * into prior from public.tabletop_events where actor_id=actor and command_id=p_command;
 if found then
  if prior.event_type<>'token_moved' or prior.token_id<>p_token or (prior.payload->>'x')::numeric is distinct from p_x or (prior.payload->>'y')::numeric is distinct from p_y then raise exception 'Command reused'; end if;
  select * into t from public.tabletop_tokens where id=p_token;
  if not found or not private.can_view_tabletop_scene(t.scene_id) or not exists(
   select 1 from public.tabletop_scenes scene_check join public.campaign_characters c on c.id=t.campaign_character_id
   where scene_check.id=t.scene_id and (private.is_campaign_master(scene_check.campaign_id)
    or (c.owner_id=actor and t.visibility='campaign' and private.is_campaign_member(scene_check.campaign_id)))
  ) then raise exception 'Move not authorized'; end if;
  return t;
 end if;
 select * into t from public.tabletop_tokens where id=p_token for update;
 if not found then raise exception 'Token unavailable'; end if;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 select owner_id into owner from public.campaign_characters where id=t.campaign_character_id;
 if not private.can_view_tabletop_scene(s.id) or not (private.is_campaign_master(s.campaign_id) or (owner=actor and t.visibility='campaign' and private.is_campaign_member(s.campaign_id))) then raise exception 'Move not authorized'; end if;
 if t.revision<>p_revision then raise exception 'Token revision changed'; end if;
 update public.tabletop_tokens set x=p_x,y=p_y where id=p_token returning * into t;
 insert into public.tabletop_events(scene_id,actor_id,command_id,event_type,token_id,payload,visibility)
 values(s.id,actor,p_command,'token_moved',t.id,jsonb_build_object('x',p_x,'y',p_y),t.visibility);
 return t;
end $$;
revoke all on function public.move_tabletop_token(uuid,numeric,numeric,bigint,uuid) from public,anon,authenticated;
grant execute on function public.move_tabletop_token(uuid,numeric,numeric,bigint,uuid) to authenticated;

create function public.traverse_tabletop_link(p_link uuid,p_tokens uuid[],p_command uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();link_row public.tabletop_links%rowtype;source_scene public.tabletop_scenes%rowtype;
 destination public.tabletop_scenes%rowtype;master boolean;total integer;matched integer;owned integer;prior public.tabletop_events%rowtype;
begin
 if actor is null or p_command is null or p_link is null or p_tokens is null
  or cardinality(p_tokens) not between 1 and 100 or (select count(distinct x) from unnest(p_tokens) x)<>cardinality(p_tokens)
  or not private.account_ready() then raise exception 'Invalid transfer'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mesa.tabletop.transition:'||actor::text||':'||p_command::text,0));
 select * into prior from public.tabletop_events where actor_id=actor and command_id=p_command;
 if found then
  if prior.event_type not in ('token_transferred','group_transferred') or prior.payload->>'link' is distinct from p_link::text
    or prior.payload->'tokens' is distinct from to_jsonb(p_tokens) then raise exception 'Command reused'; end if;
  if not private.can_view_tabletop_scene((prior.payload->>'destination')::uuid) then raise exception 'Passage unavailable'; end if;
  return (prior.payload->>'destination')::uuid;
 end if;
 select * into link_row from public.tabletop_links where id=p_link for share;
 if not found or not link_row.enabled then raise exception 'Passage unavailable'; end if;
 select * into source_scene from public.tabletop_scenes where id=link_row.source_scene_id for share;
 select * into destination from public.tabletop_scenes where id=link_row.destination_scene_id for share;
 master:=private.is_campaign_master(source_scene.campaign_id);
 if not master and (not link_row.visible or source_scene.status<>'active' or destination.status<>'active' or destination.visibility='master'
   or not private.can_view_tabletop_scene(source_scene.id)) then raise exception 'Passage unavailable'; end if;
 if not master and cardinality(p_tokens)<>1 then raise exception 'Only the master can transfer a group'; end if;
 -- Lock all selected rows in one stable order before changing any location.
 perform 1 from public.tabletop_tokens where id=any(p_tokens) order by id for update;
 select count(*),count(*) filter(where t.scene_id=source_scene.id),count(*) filter(where c.owner_id=actor and t.visibility='campaign')
 into total,matched,owned from public.tabletop_tokens t join public.campaign_characters c on c.id=t.campaign_character_id
 where t.id=any(p_tokens);
 if total<>cardinality(p_tokens) or matched<>total or (not master and owned<>1) then raise exception 'Tokens unavailable'; end if;
 update public.tabletop_tokens set scene_id=destination.id,x=link_row.destination_x,y=link_row.destination_y
 where id=any(p_tokens);
 insert into public.tabletop_scene_access(scene_id,user_id)
 select distinct destination.id,c.owner_id from public.tabletop_tokens t join public.campaign_characters c on c.id=t.campaign_character_id
 where t.id=any(p_tokens) and c.owner_id is not null and exists(select 1 from public.campaign_members m
  where m.campaign_id=source_scene.campaign_id and m.user_id=c.owner_id)
 on conflict do nothing;
 insert into public.tabletop_events(scene_id,actor_id,command_id,event_type,token_id,payload,visibility)
 values(source_scene.id,actor,p_command,case when cardinality(p_tokens)=1 then 'token_transferred' else 'group_transferred' end,
  case when cardinality(p_tokens)=1 then p_tokens[1] else null end,
  jsonb_build_object('link',p_link,'tokens',p_tokens,'destination',destination.id),
  case when master then 'master' else 'campaign' end);
 return destination.id;
end $$;
revoke all on function public.traverse_tabletop_link(uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.traverse_tabletop_link(uuid,uuid[],uuid) to authenticated;

-- Scene deletion is explicit and refuses to cascade into game state.
create function public.delete_empty_tabletop_scene(p_scene uuid,p_revision bigint)
returns boolean language plpgsql security definer set search_path='' as $$
declare row_scene public.tabletop_scenes%rowtype;
begin
 if auth.uid() is null or not private.account_ready() then raise exception 'Not authorized'; end if;
 select * into row_scene from public.tabletop_scenes where id=p_scene for update;
 if not found or not private.is_campaign_master(row_scene.campaign_id) then raise exception 'Scene unavailable'; end if;
 if row_scene.revision<>p_revision then raise exception 'Scene revision changed'; end if;
 if row_scene.map_asset_id is not null
  or exists(select 1 from public.tabletop_tokens where scene_id=p_scene)
  or exists(select 1 from public.tabletop_objects where scene_id=p_scene)
  or exists(select 1 from public.tabletop_links where source_scene_id=p_scene or destination_scene_id=p_scene)
  or exists(select 1 from public.tabletop_scene_access where scene_id=p_scene)
  or exists(select 1 from public.tabletop_events where scene_id=p_scene)
  or exists(select 1 from public.tabletop_attack_requests where scene_id=p_scene)
 then raise exception 'Scene still contains linked data'; end if;
 delete from public.tabletop_scenes where id=p_scene;
 return true;
end $$;
revoke all on function public.delete_empty_tabletop_scene(uuid,bigint) from public,anon,authenticated;
grant execute on function public.delete_empty_tabletop_scene(uuid,bigint) to authenticated;

-- Only the authenticated Edge Function may create an attack request. It binds
-- the selected target to an official server dice roll before the master acts.
create function public.request_tabletop_attack(p_actor uuid,p_command uuid,p_attacker uuid,p_target uuid,p_attack text,p_roll uuid)
returns public.tabletop_attack_requests language plpgsql security definer set search_path='' as $$
declare saved public.tabletop_attack_requests%rowtype;attacker public.tabletop_tokens%rowtype;
 target_row public.tabletop_tokens%rowtype;scene_row public.tabletop_scenes%rowtype;
 roll_row public.dice_rolls%rowtype;role_name text;master boolean;member boolean;
begin
 if p_actor is null or p_command is null or p_attacker is null or p_target is null or p_attacker=p_target
  or p_attack is null or length(p_attack) not between 1 and 80 or p_roll is null then raise exception 'Invalid attack'; end if;
 select role into role_name from public.managed_accounts where user_id=p_actor and active and not must_change_password;
 if not found then raise exception 'Actor unavailable'; end if;
 select * into saved from public.tabletop_attack_requests where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.attacker_token_id<>p_attacker or saved.target_token_id<>p_target or saved.attack_id<>p_attack or saved.attack_roll_id<>p_roll
   then raise exception 'Command reused'; end if;
  return saved;
 end if;
 select * into attacker from public.tabletop_tokens where id=p_attacker for share;
 select * into target_row from public.tabletop_tokens where id=p_target for share;
 if attacker.id is null or target_row.id is null or attacker.scene_id<>target_row.scene_id then raise exception 'Tokens unavailable'; end if;
 select * into scene_row from public.tabletop_scenes where id=attacker.scene_id for share;
 select (c.owner_id=p_actor and role_name in ('admin','master')) into master from public.campaigns c where c.id=scene_row.campaign_id;
 select exists(select 1 from public.campaign_members m where m.campaign_id=scene_row.campaign_id and m.user_id=p_actor) into member;
 if not coalesce(master,false) and (not member or scene_row.status<>'active' or scene_row.visibility='master'
   or (scene_row.visibility='selected' and not exists(select 1 from public.tabletop_scene_access a where a.scene_id=scene_row.id and a.user_id=p_actor))
   or attacker.visibility<>'campaign' or target_row.visibility<>'campaign'
   or not exists(select 1 from public.campaign_characters c where c.id=attacker.campaign_character_id and c.owner_id=p_actor))
 then raise exception 'Attack not authorized'; end if;
 select * into roll_row from public.dice_rolls where id=p_roll;
 if not found or roll_row.actor_id<>p_actor or roll_row.campaign_id<>scene_row.campaign_id
  or roll_row.campaign_character_id<>attacker.campaign_character_id or roll_row.action_type<>'attack'
  or roll_row.result #>> '{details,attack}' is distinct from p_attack
  or not exists(select 1 from public.campaign_characters c where c.id=attacker.campaign_character_id
    and c.revision::text=roll_row.result #>> '{details,revision}')
 then raise exception 'Attack roll unavailable or stale'; end if;
 insert into public.tabletop_attack_requests(scene_id,actor_id,command_id,attacker_token_id,target_token_id,attack_id,attack_roll_id)
 values(scene_row.id,p_actor,p_command,p_attacker,p_target,p_attack,p_roll)
 on conflict(actor_id,command_id) do nothing returning * into saved;
 if not found then
  select * into saved from public.tabletop_attack_requests where actor_id=p_actor and command_id=p_command;
  if saved.attacker_token_id<>p_attacker or saved.target_token_id<>p_target or saved.attack_id<>p_attack or saved.attack_roll_id<>p_roll
   then raise exception 'Command reused'; end if;
 end if;
 return saved;
end $$;
revoke all on function public.request_tabletop_attack(uuid,uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.request_tabletop_attack(uuid,uuid,uuid,uuid,text,uuid) to service_role;

create function public.resolve_tabletop_attack(p_actor uuid,p_request uuid,p_command uuid,p_hit boolean,
 p_damage_roll uuid,p_raw numeric,p_resistance numeric,p_max numeric,p_defender_revision bigint,p_hash text)
returns public.tabletop_attack_requests language plpgsql security definer set search_path='' as $$
declare intent public.tabletop_attack_requests%rowtype;attacker public.tabletop_tokens%rowtype;
 target_row public.tabletop_tokens%rowtype;scene_row public.tabletop_scenes%rowtype;
 roll_row public.dice_rolls%rowtype;action_row public.game_actions%rowtype;
 actor_role text;effective numeric;
begin
 if p_actor is null or p_request is null or p_command is null or p_hit is null or p_hash !~ '^[0-9a-f]{64}$'
 then raise exception 'Invalid resolution'; end if;
 select role into actor_role from public.managed_accounts where user_id=p_actor and active and not must_change_password;
 if actor_role not in ('admin','master') then raise exception 'Master required'; end if;
 select * into intent from public.tabletop_attack_requests where id=p_request for update;
 if not found then raise exception 'Attack unavailable'; end if;
 select * into scene_row from public.tabletop_scenes where id=intent.scene_id;
 if not exists(select 1 from public.campaigns c where c.id=scene_row.campaign_id and c.owner_id=p_actor)
 then raise exception 'Master required'; end if;
 if intent.status<>'pending' then
  if intent.resolved_by<>p_actor or intent.resolution_command<>p_command or (intent.status='hit')<>p_hit
   or intent.damage_roll_id is distinct from p_damage_roll then raise exception 'Command reused'; end if;
  return intent;
 end if;
 if not exists(select 1 from public.dice_rolls r where r.id=intent.attack_roll_id and r.actor_id=intent.actor_id
  and r.campaign_character_id=(select campaign_character_id from public.tabletop_tokens where id=intent.attacker_token_id)
  and r.action_type='attack' and r.result #>> '{details,attack}'=intent.attack_id)
 then raise exception 'Attack roll unavailable'; end if;
 select * into attacker from public.tabletop_tokens where id=intent.attacker_token_id for share;
 select * into target_row from public.tabletop_tokens where id=intent.target_token_id for share;
 if attacker.id is null or target_row.id is null or attacker.scene_id<>intent.scene_id or target_row.scene_id<>intent.scene_id
 then raise exception 'Combatants moved'; end if;
 if p_hit then
  if p_damage_roll is null or p_raw is null or p_resistance is null or p_max is null or p_defender_revision is null
   or p_raw<>trunc(p_raw) or p_raw<0 or p_raw>1000000 or p_resistance<>trunc(p_resistance)
   or p_resistance<0 or p_resistance>1000000 then raise exception 'Invalid damage'; end if;
  select * into roll_row from public.dice_rolls where id=p_damage_roll;
  if not found or roll_row.actor_id<>p_actor or roll_row.campaign_id<>scene_row.campaign_id
   or roll_row.campaign_character_id<>attacker.campaign_character_id or roll_row.action_type<>'damage'
   or roll_row.result #>> '{details,attack}' is distinct from intent.attack_id
   or (roll_row.result->>'total')::numeric is distinct from p_raw
   or roll_row.result #>> '{details,revision}' is distinct from
    (select c.revision::text from public.campaign_characters c where c.id=attacker.campaign_character_id)
  then raise exception 'Damage roll unavailable or stale'; end if;
  if not exists(select 1 from public.campaign_characters c where c.id=attacker.campaign_character_id
   and c.revision::text=(select r.result #>> '{details,revision}' from public.dice_rolls r where r.id=intent.attack_roll_id))
  then raise exception 'Attacker changed since attack roll'; end if;
  effective:=greatest(0,p_raw-p_resistance);
  if effective>0 then
   action_row:=public.record_resource_action(p_actor,p_command,p_hash,null,target_row.campaign_character_id,
    'pv',-effective,p_max,'Dano confirmado no tabletop: '||intent.id::text,p_defender_revision);
  else
   if not exists(select 1 from public.campaign_characters c where c.id=target_row.campaign_character_id and c.revision=p_defender_revision)
   then raise exception 'Defender changed'; end if;
  end if;
  update public.tabletop_attack_requests set status='hit',resolved_by=p_actor,resolution_command=p_command,
   damage_roll_id=p_damage_roll,resource_action_id=action_row.id,
   resolution=jsonb_build_object('raw',p_raw,'resistance',p_resistance,'effective',effective,
    'damage_type',roll_row.result #>> '{details,damageType}'),resolved_at=now()
  where id=intent.id returning * into intent;
 else
  if p_damage_roll is not null or p_raw is not null or p_resistance is not null then raise exception 'Miss cannot carry damage'; end if;
  update public.tabletop_attack_requests set status='missed',resolved_by=p_actor,resolution_command=p_command,
   resolution=jsonb_build_object('effective',0),resolved_at=now()
  where id=intent.id returning * into intent;
 end if;
 return intent;
end $$;
revoke all on function public.resolve_tabletop_attack(uuid,uuid,uuid,boolean,uuid,numeric,numeric,numeric,bigint,text) from public,anon,authenticated;
grant execute on function public.resolve_tabletop_attack(uuid,uuid,uuid,boolean,uuid,numeric,numeric,numeric,bigint,text) to service_role;

-- Realtime change notices are followed by authorized SELECT, never trusted as state.
do $$ declare item text;begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach item in array array['tabletop_scenes','tabletop_scene_access','tabletop_tokens','tabletop_links','tabletop_objects','tabletop_events','tabletop_attack_requests','game_actions'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=item) then
    execute format('alter publication supabase_realtime add table public.%I',item);
   end if;
  end loop;
 end if;
end $$;
commit;
