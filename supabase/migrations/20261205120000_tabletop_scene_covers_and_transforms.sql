begin;

-- A capa do Tabletop tem seu próprio slot, independente da capa da campanha.
alter table public.media_assets drop constraint media_assets_slot_check;
alter table public.media_assets add constraint media_assets_slot_check
 check(slot in ('portrait','cover','image','token','scene_cover'));
alter table public.media_assets add constraint scene_cover_requires_private_campaign
 check(slot<>'scene_cover' or (campaign_id is not null and visibility='private'));
alter table public.campaign_deletion_files drop constraint campaign_deletion_files_slot_check;
alter table public.campaign_deletion_files add constraint campaign_deletion_files_slot_check
 check(slot in ('portrait','cover','image','token','scene_cover'));
alter table public.tabletop_scenes add column cover_asset_id uuid references public.media_assets(id) on delete set null;
create index tabletop_scenes_cover_idx on public.tabletop_scenes(cover_asset_id) where cover_asset_id is not null;
create index tabletop_scenes_map_idx on public.tabletop_scenes(map_asset_id) where map_asset_id is not null;
grant insert(cover_asset_id), update(cover_asset_id) on public.tabletop_scenes to authenticated;

create or replace function private.guard_tabletop_scene() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and new.campaign_id is distinct from old.campaign_id then raise exception 'Campaign is immutable'; end if;
 if new.map_asset_id is not null and not exists(select 1 from public.media_assets a
  where a.id=new.map_asset_id and a.campaign_id=new.campaign_id and a.slot='image' and a.visibility='private')
 then raise exception 'Map asset must be private and belong to this campaign'; end if;
 if new.cover_asset_id is not null and not exists(select 1 from public.media_assets a
  where a.id=new.cover_asset_id and a.campaign_id=new.campaign_id and a.slot='scene_cover' and a.visibility='private')
 then raise exception 'Cover asset must be private and belong to this campaign'; end if;
 return new;
end $$;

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
 or exists(select 1 from public.tabletop_scenes s where (s.map_asset_id=p.id or s.cover_asset_id=p.id)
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

-- A fila guarda apenas caminhos de recursos já retirados de media_assets. Assim
-- o Storage pode ser chamado depois do commit sem permitir um novo vínculo.
create table private.tabletop_image_cleanup (
 object_path text primary key,
 campaign_id uuid not null,
 owner_id uuid not null,
 queued_at timestamptz not null default now()
);
revoke all on private.tabletop_image_cleanup from public,anon,authenticated;
create index tabletop_image_cleanup_owner_idx on private.tabletop_image_cleanup(owner_id,queued_at);

create function private.retire_tabletop_image(p_campaign uuid,p_asset uuid,p_uploader uuid default null)
 returns void language plpgsql security definer set search_path='' as $$
declare asset public.media_assets%rowtype;
begin
 if p_asset is null then return; end if;
 -- O lock serializa a verificação com os vínculos que usam as chaves estrangeiras.
 select * into asset from public.media_assets a where a.id=p_asset and a.campaign_id=p_campaign
  and a.slot in ('image','scene_cover') and a.visibility='private'
  and (p_uploader is null or a.uploaded_by=p_uploader) for update;
 if not found then return; end if;
 if exists(select 1 from public.tabletop_scenes where map_asset_id=p_asset or cover_asset_id=p_asset)
  or exists(select 1 from public.campaign_clues where media_asset_id=p_asset)
  or exists(select 1 from public.clue_revelations where media_asset_id=p_asset)
  or exists(select 1 from public.tabletop_tokens where image_asset_id=p_asset or automatic_image_asset_id=p_asset)
  or exists(select 1 from public.narrative_npcs where portrait_asset_id=p_asset or token_asset_id=p_asset)
 then return; end if;
 insert into private.tabletop_image_cleanup(object_path,campaign_id,owner_id)
  select asset.object_path,c.id,c.owner_id from public.campaigns c where c.id=p_campaign;
 delete from public.media_assets where id=p_asset;
end $$;

create function private.retire_replaced_tabletop_images() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if old.map_asset_id is distinct from new.map_asset_id then
  perform private.retire_tabletop_image(old.campaign_id,old.map_asset_id);
 end if;
 if old.cover_asset_id is distinct from new.cover_asset_id then
  perform private.retire_tabletop_image(old.campaign_id,old.cover_asset_id);
 end if;
 return null;
end $$;
create trigger retire_replaced_tabletop_images after update of map_asset_id,cover_asset_id on public.tabletop_scenes
 for each row execute function private.retire_replaced_tabletop_images();

create function public.discard_tabletop_upload(p_campaign uuid,p_asset uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then raise exception 'Scene unavailable'; end if;
 perform private.retire_tabletop_image(p_campaign,p_asset,auth.uid());
end $$;

create function public.delete_tabletop_scene(p_scene uuid,p_revision bigint) returns void
 language plpgsql security definer set search_path='' as $$
declare target public.tabletop_scenes%rowtype; campaign uuid;
begin
 if not private.account_ready() then raise exception 'Scene unavailable'; end if;
 select campaign_id into campaign from public.tabletop_scenes where id=p_scene;
 if not private.is_campaign_master(campaign) then raise exception 'Scene unavailable'; end if;
 -- Mesma ordem de locks da ativação e da reordenação de cenas.
 perform 1 from public.campaigns where id=campaign for update;
 if not found or exists(select 1 from public.campaign_deletion_jobs j where j.campaign_id=campaign
  and j.status in ('copying','aborting','finalizing','cleanup')) then raise exception 'Scene unavailable'; end if;
 select * into target from public.tabletop_scenes where id=p_scene for update;
 if not found or target.revision is distinct from p_revision then raise exception 'Scene revision changed'; end if;
 -- Os FKs removem tokens, eventos, ataques, acessos, marcadores e passagens.
 delete from public.tabletop_scenes where id=p_scene;
 perform private.retire_tabletop_image(campaign,target.map_asset_id);
 perform private.retire_tabletop_image(campaign,target.cover_asset_id);
 -- O evento da campanha também notifica jogadores após a exclusão da cena ativa.
 update public.campaigns set updated_at=now() where id=campaign;
end $$;
revoke execute on function public.delete_empty_tabletop_scene(uuid,bigint) from authenticated;

create function private.owns_tabletop_cleanup(p_campaign uuid,p_owner uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select private.can_master() and (
  private.is_campaign_master(p_campaign) or (p_owner=auth.uid()
   and not exists(select 1 from public.campaigns where id=p_campaign)));
$$;
create function private.can_cleanup_tabletop_image(p_path text) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.tabletop_image_cleanup q where q.object_path=p_path
  and private.owns_tabletop_cleanup(q.campaign_id,q.owner_id));
$$;

alter policy mesa_image_guard on storage.objects
 using(bucket_id<>'mesa-images' or private.image_access(name,false) or private.can_cleanup_tabletop_image(name));
alter policy mesa_image_delete_guard on storage.objects
 using(bucket_id<>'mesa-images' or private.image_access(name,true) or private.can_cleanup_tabletop_image(name));
create policy mesa_tabletop_cleanup_read on storage.objects for select to authenticated
 using(bucket_id='mesa-images' and private.can_cleanup_tabletop_image(name));
create policy mesa_tabletop_cleanup_delete on storage.objects for delete to authenticated
 using(bucket_id='mesa-images' and private.can_cleanup_tabletop_image(name));

create function public.pending_tabletop_images() returns table(object_path text)
 language sql stable security definer set search_path='' as $$
 select q.object_path from private.tabletop_image_cleanup q
 where private.owns_tabletop_cleanup(q.campaign_id,q.owner_id) order by q.queued_at,q.object_path;
$$;
create function public.finish_tabletop_image_cleanup(p_paths text[]) returns void
 language sql security definer set search_path='' as $$
 delete from private.tabletop_image_cleanup q where q.object_path=any(p_paths)
  and private.owns_tabletop_cleanup(q.campaign_id,q.owner_id)
  and not exists(select 1 from storage.objects o where o.bucket_id='mesa-images' and o.name=q.object_path);
$$;

alter table public.tabletop_tokens
 add column rotation numeric not null default 0 check(rotation>=0 and rotation<360),
 add column flipped boolean not null default false;

create function public.transform_tabletop_token(p_token uuid,p_revision bigint,
 p_size numeric default null,p_rotation numeric default null,p_flipped boolean default null)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tabletop_tokens%rowtype; s public.tabletop_scenes%rowtype;
 cc public.campaign_characters%rowtype;
begin
 if actor is null or not private.account_ready() or p_revision is null
  or num_nonnulls(p_size,p_rotation,p_flipped)=0
  or (p_size is not null and p_size not between 0.4 and 3)
  or (p_rotation is not null and (p_rotation<0 or p_rotation>=360))
 then raise exception 'Invalid token transform'; end if;
 select * into t from public.tabletop_tokens where id=p_token for update;
 if not found then raise exception 'Token unavailable'; end if;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 select * into cc from public.campaign_characters where id=t.campaign_character_id;
 if s.id is null or not private.can_view_tabletop_scene(s.id) or not (
  private.is_campaign_master(s.campaign_id) or (cc.id is not null and cc.campaign_id=s.campaign_id
   and cc.kind='player_character' and cc.link_state='live' and cc.owner_id=actor
   and t.visibility='campaign' and s.status='active' and private.is_campaign_member(s.campaign_id)))
 then raise exception 'Token unavailable'; end if;
 if t.revision<>p_revision then raise exception 'Token revision changed'; end if;
 update public.tabletop_tokens set size=coalesce(p_size,t.size),rotation=coalesce(p_rotation,t.rotation),
  flipped=coalesce(p_flipped,t.flipped) where id=t.id returning * into t;
 return t;
end $$;

-- O Realtime pode omitir a atualização de um token que acaba de ficar secreto.
-- A atualização da campanha pede aos membros uma nova leitura sob RLS.
create function public.set_tabletop_token_visibility(p_token uuid,p_visibility text,p_revision bigint)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare campaign uuid; t public.tabletop_tokens%rowtype;
begin
 select s.campaign_id into campaign from public.tabletop_tokens token
  join public.tabletop_scenes s on s.id=token.scene_id where token.id=p_token;
 if not private.is_campaign_master(campaign) or p_visibility is null or p_visibility not in ('campaign','master')
 then raise exception 'Token unavailable'; end if;
 perform 1 from public.campaigns where id=campaign for update;
 select * into t from public.tabletop_tokens where id=p_token for update;
 if not found or not exists(select 1 from public.tabletop_scenes where id=t.scene_id and campaign_id=campaign)
  or t.revision is distinct from p_revision then raise exception 'Token revision changed'; end if;
 if t.visibility=p_visibility then return t; end if;
 update public.tabletop_tokens set visibility=p_visibility where id=p_token returning * into t;
 update public.campaigns set updated_at=now() where id=campaign;
 return t;
end $$;

revoke all on function private.retire_tabletop_image(uuid,uuid,uuid),private.retire_replaced_tabletop_images(),
 private.owns_tabletop_cleanup(uuid,uuid),private.can_cleanup_tabletop_image(text),
 public.delete_tabletop_scene(uuid,bigint),public.discard_tabletop_upload(uuid,uuid),public.pending_tabletop_images(),
 public.finish_tabletop_image_cleanup(text[]), public.transform_tabletop_token(uuid,bigint,numeric,numeric,boolean),
 public.set_tabletop_token_visibility(uuid,text,bigint)
 from public,anon,authenticated;
grant execute on function private.can_cleanup_tabletop_image(text),
 public.delete_tabletop_scene(uuid,bigint),public.discard_tabletop_upload(uuid,uuid),public.pending_tabletop_images(),
 public.finish_tabletop_image_cleanup(text[]),public.transform_tabletop_token(uuid,bigint,numeric,numeric,boolean),
 public.set_tabletop_token_visibility(uuid,text,bigint)
 to authenticated;

commit;
