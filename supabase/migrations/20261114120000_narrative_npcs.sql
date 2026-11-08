-- NPCs narrativos sem ficha mecânica. Aplicar após 20261113120000.
begin;

create table public.narrative_npcs (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 created_by uuid not null default auth.uid() references auth.users(id),
 name text not null check(length(trim(name)) between 1 and 90),
 portrait_asset_id uuid references public.media_assets(id) on delete set null,
 token_asset_id uuid references public.media_assets(id) on delete set null,
 revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index narrative_npcs_campaign_idx on public.narrative_npcs(campaign_id);
-- Coluna existente passa a aceitar o segundo tipo de entidade antes das políticas.
alter table public.tabletop_tokens alter column campaign_character_id drop not null;
alter table public.tabletop_tokens add column narrative_npc_id uuid references public.narrative_npcs(id) on delete cascade;
alter table public.tabletop_tokens add constraint tabletop_token_one_entity
 check(num_nonnulls(campaign_character_id,narrative_npc_id)=1);
create unique index tabletop_token_npc_per_scene on public.tabletop_tokens(scene_id,narrative_npc_id)
 where narrative_npc_id is not null;
grant insert(narrative_npc_id) on public.tabletop_tokens to authenticated;
create trigger narrative_npcs_revision before update on public.narrative_npcs
 for each row execute function private.bump_revision();

create function private.guard_narrative_npc() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.campaign_id is distinct from old.campaign_id or new.created_by is distinct from old.created_by)
 then raise exception 'NPC ownership is immutable'; end if;
 if new.created_by is distinct from auth.uid() and tg_op='INSERT' then raise exception 'Invalid NPC author'; end if;
 if new.portrait_asset_id is not null and not exists(select 1 from public.media_assets a
  where a.id=new.portrait_asset_id and a.campaign_id=new.campaign_id and a.slot='portrait' and a.visibility='private')
 then raise exception 'NPC portrait must belong to this campaign'; end if;
 if new.token_asset_id is not null and not exists(select 1 from public.media_assets a
  where a.id=new.token_asset_id and a.campaign_id=new.campaign_id and a.visibility='private'
   and a.slot in ('token','portrait'))
 then raise exception 'NPC token image must belong to this campaign'; end if;
 return new;
end $$;
create trigger narrative_npc_guard before insert or update on public.narrative_npcs
 for each row execute function private.guard_narrative_npc();
revoke all on function private.guard_narrative_npc() from public,anon,authenticated;

alter table public.narrative_npcs enable row level security;
create policy narrative_npcs_read on public.narrative_npcs for select to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id) or exists(
  select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.narrative_npc_id=narrative_npcs.id and t.visibility='campaign' and t.name_visible
   and s.campaign_id=narrative_npcs.campaign_id and private.can_view_tabletop_scene(s.id))));
create policy narrative_npcs_insert on public.narrative_npcs for insert to authenticated
 with check(private.account_ready() and private.is_campaign_master(campaign_id) and created_by=auth.uid());
create policy narrative_npcs_update on public.narrative_npcs for update to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id))
 with check(private.account_ready() and private.is_campaign_master(campaign_id));
create policy narrative_npcs_delete on public.narrative_npcs for delete to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id));
revoke all on public.narrative_npcs from public,anon,authenticated;
grant select,delete on public.narrative_npcs to authenticated;
grant insert(campaign_id,name,portrait_asset_id,token_asset_id) on public.narrative_npcs to authenticated;
grant update(name,portrait_asset_id,token_asset_id) on public.narrative_npcs to authenticated;
grant select on public.narrative_npcs to service_role;
create trigger guard_campaign_deletion_activity before insert or update or delete on public.narrative_npcs
 for each row execute function private.guard_campaign_deletion_activity();

-- Personagens mecânicos mantêm o vínculo único anterior. NPCs podem aparecer
-- uma vez por cena, em várias cenas da mesma campanha.

create or replace function private.guard_tabletop_token() returns trigger language plpgsql set search_path='' as $$
declare scene_campaign uuid;
begin
 select campaign_id into scene_campaign from public.tabletop_scenes where id=new.scene_id;
 -- ON DELETE SET NULL dos assets pode atualizar o token durante o cascade da
 -- campanha, depois de o NPC ter sido apagado. Só esta limpeza é permitida.
 if tg_op='UPDATE' and pg_catalog.pg_trigger_depth()>1
  and old.narrative_npc_id is not null and old.image_asset_id is not null
  and new.image_asset_id is null
  and exists(select 1 from public.campaign_deletion_jobs j
   join public.campaign_deletion_files f on f.job_id=j.id
   where f.source_asset_id=old.image_asset_id and f.target_asset_id is null
    and j.status='finalizing'
    and (scene_campaign is null or scene_campaign=j.campaign_id)) then
  -- Este guard roda antes de tabletop_tokens_revision; a revisão é incrementada depois.
  if to_jsonb(new)-'image_asset_id' is distinct from to_jsonb(old)-'image_asset_id'
  then raise exception 'Campaign cleanup may only unlink the token image'; end if;
  return new;
 end if;
 if new.narrative_npc_id is not null then
  if not exists(select 1 from public.narrative_npcs n where n.id=new.narrative_npc_id and n.campaign_id=scene_campaign)
  then raise exception 'Token and NPC must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.narrative_npcs n
   join public.media_assets a on a.id=new.image_asset_id
   where n.id=new.narrative_npc_id and a.campaign_id=scene_campaign and a.visibility='private'
    and a.id in (n.portrait_asset_id,n.token_asset_id))
  then raise exception 'NPC image must be private and belong to this NPC'; end if;
 else
  if not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=scene_campaign)
  then raise exception 'Token and entity must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.image_asset_id and a.campaign_id=scene_campaign and a.slot='token' and a.visibility='private')
  then raise exception 'Token image must be private and belong to this campaign'; end if;
 end if;
 if tg_op='UPDATE' and (new.campaign_character_id is distinct from old.campaign_character_id
   or new.narrative_npc_id is distinct from old.narrative_npc_id)
 then raise exception 'Entity link is immutable'; end if;
 return new;
end $$;

create function private.sync_narrative_npc_tokens() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.name is distinct from old.name or new.portrait_asset_id is distinct from old.portrait_asset_id
  or new.token_asset_id is distinct from old.token_asset_id then
  update public.tabletop_tokens t set
   display_name=case when t.name_visible and t.display_name=old.name then new.name else t.display_name end,
   image_asset_id=coalesce(new.token_asset_id,new.portrait_asset_id)
   where t.narrative_npc_id=new.id;
 end if;
 return new;
end $$;
create trigger narrative_npc_tokens after update of name,portrait_asset_id,token_asset_id on public.narrative_npcs
 for each row execute function private.sync_narrative_npc_tokens();
revoke all on function private.sync_narrative_npc_tokens() from public,anon,authenticated;

-- A política Storage existente invoca esta função para metadados e objetos.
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
   and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.narrative_npcs n join public.tabletop_tokens t on t.narrative_npc_id=n.id
  join public.tabletop_scenes s on s.id=t.scene_id
  where p.id=n.portrait_asset_id and p.campaign_id=n.campaign_id
   and s.campaign_id=n.campaign_id and t.visibility='campaign' and t.name_visible
   and private.can_view_tabletop_scene(s.id)));
$$;

create or replace function private.keep_tabletop_map_private() returns trigger language plpgsql set search_path='' as $$
begin
 if new.visibility<>'private' and (exists(select 1 from public.tabletop_scenes where map_asset_id=new.id)
  or exists(select 1 from public.tabletop_tokens where image_asset_id=new.id)
  or exists(select 1 from public.narrative_npcs where portrait_asset_id=new.id or token_asset_id=new.id))
 then raise exception 'Tabletop and NPC images must remain private'; end if;
 return new;
end $$;

-- O mesmo RPC de movimento continua servindo tokens mecânicos e narrativos.
create or replace function public.move_tabletop_token(p_token uuid,p_x numeric,p_y numeric,p_revision bigint,p_command uuid)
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
   select 1 from public.tabletop_scenes scene_check
   left join public.campaign_characters c on c.id=t.campaign_character_id
   where scene_check.id=t.scene_id and (private.is_campaign_master(scene_check.campaign_id)
    or (c.owner_id=actor and t.visibility='campaign' and private.is_campaign_member(scene_check.campaign_id)))
  ) then raise exception 'Move not authorized'; end if;
  return t;
 end if;
 select * into t from public.tabletop_tokens where id=p_token for update;
 if not found then raise exception 'Token unavailable'; end if;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 select owner_id into owner from public.campaign_characters where id=t.campaign_character_id;
 if not private.can_view_tabletop_scene(s.id) or not (coalesce(private.is_campaign_master(s.campaign_id),false)
  or coalesce(owner=actor and t.visibility='campaign' and private.is_campaign_member(s.campaign_id),false))
 then raise exception 'Move not authorized'; end if;
 if t.revision<>p_revision then raise exception 'Token revision changed'; end if;
 update public.tabletop_tokens set x=p_x,y=p_y where id=p_token returning * into t;
 insert into public.tabletop_events(scene_id,actor_id,command_id,event_type,token_id,payload,visibility)
 values(s.id,actor,p_command,'token_moved',t.id,jsonb_build_object('x',p_x,'y',p_y),t.visibility);
 return t;
end $$;

-- Mesmo service_role não pode registrar ataque contra um NPC narrativo.
create function private.prevent_narrative_combat() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.tabletop_tokens where id=new.attacker_token_id and narrative_npc_id is not null)
  or exists(select 1 from public.tabletop_tokens where id=new.target_token_id and narrative_npc_id is not null)
 then raise exception 'Narrative NPCs do not participate in automatic combat'; end if;
 return new;
end $$;
create trigger tabletop_narrative_combat_guard before insert or update of attacker_token_id,target_token_id,status on public.tabletop_attack_requests
 for each row execute function private.prevent_narrative_combat();
revoke all on function private.prevent_narrative_combat() from public,anon,authenticated;

commit;
