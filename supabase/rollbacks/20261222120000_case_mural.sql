-- Reversão de 20261222120000_case_mural.sql.
-- ATENÇÃO: apaga acervo, entregas, mural, fios, comentários e anotações, sem volta.
-- Para só esconder o mural, desligue VITE_MURAL_INVESTIGACAO e publique o frontend: os dados ficam.
-- As pistas antigas (campaign_clues) e as imagens delas não são tocadas.
begin;
set local lock_timeout='5s';

create temporary table case_mural_images on commit drop as
 select distinct campaign_id,asset from (
  select campaign_id,asset_id asset from public.case_pages
  union all select campaign_id,preview_asset_id from public.case_pages
  union all select campaign_id,asset_id from public.case_delivery_pages
  union all select campaign_id,preview_asset_id from public.case_delivery_pages) x where asset is not null;

do $$ begin
 if to_regclass('realtime.messages') is not null then
  execute 'drop policy if exists case_channel_read on realtime.messages';
  execute 'drop policy if exists case_channel_write on realtime.messages';
 end if;
end $$;
drop policy if exists case_assets_read on public.media_assets;
alter publication supabase_realtime drop table public.case_feed;

-- Funções antigas, como estavam antes do mural.
create or replace function private.can_read_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.can_read_asset_before_encounters(p) or private.can_read_encounter_portrait(p)
$$;
create or replace function private.retire_tabletop_image(p_campaign uuid,p_asset uuid,p_uploader uuid default null)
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

drop table public.case_feed,public.case_operations,public.case_comments,public.case_marks,public.case_links,public.case_items,
 public.case_delivery_pages,public.case_delivery_readers,public.case_deliveries,public.case_pages,public.case_documents,
 public.case_folders,public.case_boards cascade;

do $$ declare routine regprocedure;begin
 for routine in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and (p.proname like 'case\_%' or p.proname like 'check\_case\_%') loop
  execute format('drop function if exists %s cascade',routine);
 end loop;
end $$;

-- Imagens que só o mural usava entram na fila de limpeza; o app do mestre remove os arquivos.
do $$ declare image record;begin
 for image in select * from case_mural_images loop
  perform private.retire_tabletop_image(image.campaign_id,image.asset);
 end loop;
end $$;

-- Depois: supabase migration repair --status reverted 20261222120000
commit;
