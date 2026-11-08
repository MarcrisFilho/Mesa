-- Revisão do tabletop: uma cena ativa por campanha, sem acesso individual.
-- Preserva cenas, mapas, tokens, posições, passagens e marcadores legados.
begin;

-- Não tocar nas fontes congeladas por uma exclusão definitiva em andamento.
lock table public.campaign_deletion_jobs in share mode;
do $$ begin
 if exists(select 1 from public.campaign_deletion_jobs
  where status in ('copying','aborting','finalizing','cleanup'))
 then raise exception 'Conclua ou cancele as exclusões de campanha pendentes antes desta migração'; end if;
end $$;

alter table public.tabletop_scenes add column sort_order integer not null default 0;
with ranked as (
 select id,row_number() over(partition by campaign_id order by created_at desc,id)::integer as position
 from public.tabletop_scenes
)
update public.tabletop_scenes s set sort_order=r.position from ranked r where s.id=r.id;

-- Havendo mais de uma cena ativa legada, conserva a mais recente.
with ranked as (
 select id,row_number() over(partition by campaign_id order by created_at desc,id) as position
 from public.tabletop_scenes where status='active'
)
update public.tabletop_scenes s set status='prepared' from ranked r
where s.id=r.id and r.position>1;
update public.tabletop_scenes set visibility=case when status='active' then 'campaign' else 'master' end
where visibility is distinct from case when status='active' then 'campaign' else 'master' end;
create unique index tabletop_one_active_scene_per_campaign
 on public.tabletop_scenes(campaign_id) where status='active';
alter table public.tabletop_scenes add constraint tabletop_scene_visibility_simple
 check ((status='active' and visibility='campaign') or (status<>'active' and visibility='master'));

create function private.assign_tabletop_scene_order() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.campaigns where id=new.campaign_id for update;
 new.sort_order:=(select coalesce(min(sort_order),1)-1 from public.tabletop_scenes
  where campaign_id=new.campaign_id);
 return new;
end $$;
create trigger tabletop_scene_order before insert on public.tabletop_scenes
 for each row execute function private.assign_tabletop_scene_order();
revoke all on function private.assign_tabletop_scene_order() from public,anon,authenticated;

-- O mestre vê preparação; membros veem apenas a cena ativa.
create or replace function private.can_view_tabletop_scene(p_scene uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tabletop_scenes s where s.id=p_scene
  and private.account_ready() and (private.is_campaign_master(s.campaign_id)
   or (s.status='active' and private.is_campaign_member(s.campaign_id))));
$$;

-- A interface não usa mais acesso individual, passagens ou marcadores.
-- Os dados permanecem no banco para compatibilidade histórica e exclusão de campanha.
revoke all on public.tabletop_scene_access,public.tabletop_links,public.tabletop_objects from authenticated;
revoke execute on function public.traverse_tabletop_link(uuid,uuid[],uuid) from authenticated;
revoke insert(status,visibility) on public.tabletop_scenes from authenticated;
revoke update(status,visibility) on public.tabletop_scenes from authenticated;

create function public.activate_tabletop_scene(p_scene uuid,p_revision bigint)
returns public.tabletop_scenes language plpgsql security definer set search_path='' as $$
declare target public.tabletop_scenes%rowtype;campaign_row public.campaigns%rowtype;
begin
 if auth.uid() is null or p_scene is null or p_revision is null or not private.account_ready()
 then raise exception 'Scene unavailable'; end if;
 select * into target from public.tabletop_scenes where id=p_scene;
 if not found then raise exception 'Scene unavailable'; end if;
 select * into campaign_row from public.campaigns where id=target.campaign_id for update;
 if not found or not private.is_campaign_master(campaign_row.id)
  or exists(select 1 from public.campaign_deletion_jobs j where j.campaign_id=campaign_row.id
   and j.status in ('copying','aborting','finalizing','cleanup'))
 then raise exception 'Scene unavailable'; end if;
 select * into target from public.tabletop_scenes where id=p_scene for update;
 if not found or target.campaign_id<>campaign_row.id or target.revision<>p_revision
 then raise exception 'Scene revision changed'; end if;
 if target.status='active' then return target; end if;
 update public.tabletop_scenes set status='prepared',visibility='master'
 where campaign_id=campaign_row.id and status='active';
 update public.tabletop_scenes set status='active',visibility='campaign'
 where id=p_scene returning * into target;
 -- Aviso Realtime sem nome, mapa ou dados das cenas em preparação.
 update public.campaigns set updated_at=now() where id=campaign_row.id;
 return target;
end $$;
revoke all on function public.activate_tabletop_scene(uuid,bigint) from public,anon,authenticated;
grant execute on function public.activate_tabletop_scene(uuid,bigint) to authenticated;

create function public.order_tabletop_scene(p_scene uuid,p_neighbor uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare first_scene public.tabletop_scenes%rowtype;second_scene public.tabletop_scenes%rowtype;
begin
 if auth.uid() is null or p_scene is null or p_neighbor is null or p_scene=p_neighbor or not private.account_ready()
 then raise exception 'Scene unavailable'; end if;
 select * into first_scene from public.tabletop_scenes where id=p_scene;
 if not found or not private.is_campaign_master(first_scene.campaign_id) then raise exception 'Scene unavailable'; end if;
 perform 1 from public.campaigns where id=first_scene.campaign_id for update;
 if exists(select 1 from public.campaign_deletion_jobs j where j.campaign_id=first_scene.campaign_id
  and j.status in ('copying','aborting','finalizing','cleanup')) then raise exception 'Scene unavailable'; end if;
 select * into first_scene from public.tabletop_scenes where id=p_scene for update;
 select * into second_scene from public.tabletop_scenes where id=p_neighbor for update;
 if first_scene.campaign_id is null or second_scene.campaign_id is distinct from first_scene.campaign_id
 then raise exception 'Scene unavailable'; end if;
 update public.tabletop_scenes set sort_order=case when id=p_scene then second_scene.sort_order else first_scene.sort_order end
 where id in (p_scene,p_neighbor);
 return true;
end $$;
revoke all on function public.order_tabletop_scene(uuid,uuid) from public,anon,authenticated;
grant execute on function public.order_tabletop_scene(uuid,uuid) to authenticated;

do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime')
  and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime'
   and schemaname='public' and tablename='campaigns')
 then execute 'alter publication supabase_realtime add table public.campaigns'; end if;
end $$;

-- A função de exclusão da Etapa 11 continua sem cascata acidental.
create or replace function public.delete_empty_tabletop_scene(p_scene uuid,p_revision bigint)
returns boolean language plpgsql security definer set search_path='' as $$
declare row_scene public.tabletop_scenes%rowtype;
begin
 if auth.uid() is null or not private.account_ready() then raise exception 'Not authorized'; end if;
 select * into row_scene from public.tabletop_scenes where id=p_scene for update;
 if not found or not private.is_campaign_master(row_scene.campaign_id) then raise exception 'Scene unavailable'; end if;
 if row_scene.revision<>p_revision then raise exception 'Scene revision changed'; end if;
 if row_scene.status='active' or row_scene.map_asset_id is not null
  or exists(select 1 from public.tabletop_tokens where scene_id=p_scene)
  or exists(select 1 from public.tabletop_objects where scene_id=p_scene)
  or exists(select 1 from public.tabletop_links where source_scene_id=p_scene or destination_scene_id=p_scene)
  or exists(select 1 from public.tabletop_scene_access where scene_id=p_scene)
  or exists(select 1 from public.tabletop_events where scene_id=p_scene)
  or exists(select 1 from public.tabletop_attack_requests where scene_id=p_scene)
 then raise exception 'Scene still contains linked data or is active'; end if;
 delete from public.tabletop_scenes where id=p_scene;
 return true;
end $$;

commit;
