-- Run as the catalog owner. Keep direct table writes restricted.
begin;

create function public.replace_media_asset_file_v1(
 p_expected jsonb, p_destination text, p_mime text, p_bytes integer
) returns public.media_assets
language plpgsql security definer set search_path='' set lock_timeout='2s'
as $$
declare
 expected public.media_assets;
 asset public.media_assets;
 alternate_mime text;
 alternate_extension text;
 path_prefix text;
 owning_campaign uuid;
 matching_objects integer;
begin
 if jsonb_typeof(p_expected) is distinct from 'object' or p_destination is null
  or p_mime is null or p_bytes is null or p_bytes not between 1 and 5242880 then
  raise exception 'Invalid media maintenance request' using errcode='22023';
 end if;
 expected:=jsonb_populate_record(null::public.media_assets,p_expected);
 select * into asset from public.media_assets where id=expected.id for update;
 if not found or (to_jsonb(asset)-'bucket_id'-'thumbnail_data')
  is distinct from (to_jsonb(expected)-'bucket_id'-'thumbnail_data') then
  raise exception 'Media catalog state changed';
 end if;

 -- The generated path remains tied to the same uploader and asset ID.
 if asset.mime_type='image/webp' and p_mime in ('image/png','image/jpeg') then
  alternate_mime:=p_mime;
 elsif asset.mime_type in ('image/png','image/jpeg') and p_mime='image/webp' then
  alternate_mime:=asset.mime_type;
 end if;
 alternate_extension:=case alternate_mime when 'image/png' then '.png' when 'image/jpeg' then '.jpg' end;
 path_prefix:=asset.uploaded_by::text||'/'||asset.id::text;
 if alternate_extension is null
  or p_destination<>path_prefix||(case when p_mime='image/webp' then '.webp' else alternate_extension end)
  or asset.object_path<>path_prefix||(case when asset.mime_type='image/webp' then '.webp' else alternate_extension end)
  or (case when p_mime='image/webp' then asset.byte_size-p_bytes else p_bytes-asset.byte_size end)
   < greatest(8192,0.15*(case when p_mime='image/webp' then asset.byte_size else p_bytes end)) then
  raise exception 'Invalid media maintenance transition' using errcode='22023';
 end if;

 if not exists(select 1 from storage.buckets where id='mesa-images' and public is false) then
  raise exception 'Private media bucket unavailable';
 end if;
 -- The operator verifies both byte hashes. Lock the corresponding Storage
 -- catalog rows and verify their metadata through the end of this transaction.
 select count(*) into matching_objects
 from (
  select o.name from storage.objects o where o.bucket_id='mesa-images' and (
   (o.name=asset.object_path and o.metadata->>'mimetype'=asset.mime_type and o.metadata->>'size'=asset.byte_size::text)
   or (o.name=p_destination and o.metadata->>'mimetype'=p_mime and o.metadata->>'size'=p_bytes::text)
  ) for share
 ) objects;
 if matching_objects<>2 then
  raise exception 'Media object missing or metadata changed';
 end if;

 -- ID-based references remain valid. Literal paths and active deletion jobs
 -- must be checked in the same transaction as the catalog change.
 owning_campaign:=coalesce(asset.campaign_id,
  (select campaign_id from public.campaign_characters where id=asset.campaign_character_id),
  (select campaign_id from public.creations where id=asset.creation_id));
 if exists(select 1 from private.tabletop_image_cleanup where object_path in (asset.object_path,p_destination))
  or exists(select 1 from public.campaign_deletion_files where source_path in (asset.object_path,p_destination)
   or target_path in (asset.object_path,p_destination))
  or exists(select 1 from public.campaign_deletion_jobs j where j.status<>'complete' and (
   j.campaign_id=owning_campaign or exists(select 1 from public.campaign_deletion_files f
    where f.job_id=j.id and (f.source_asset_id=asset.id or f.target_asset_id=asset.id))))
  or exists(
   select 1 from (
    select sheet_data::text as data from public.characters
    union all select sheet_data::text from public.campaign_characters
    union all select document::text from public.creations
    union all select snapshot::text from public.creation_shares
    union all select data::text from public.content_instances
    union all select snapshot::text from public.progression_events
    union all select payload::text from public.campaign_events
    union all select payload::text from public.tabletop_events
    union all select to_jsonb(b)::text from public.legacy_character_backups b
   ) references_with_paths
   where strpos(lower(data),asset.object_path)>0 or strpos(lower(data),p_destination)>0
  ) then
  raise exception 'Media path is referenced or queued for deletion';
 end if;

 update public.media_assets set mime_type=p_mime,byte_size=p_bytes
 where id=asset.id returning * into asset;
 if asset.object_path is distinct from p_destination then
  raise exception 'Generated media path differs from approved destination';
 end if;
 return asset;
end;
$$;

revoke execute on function public.replace_media_asset_file_v1(jsonb,text,text,integer) from public,anon,authenticated;
grant execute on function public.replace_media_asset_file_v1(jsonb,text,text,integer) to service_role;

commit;
