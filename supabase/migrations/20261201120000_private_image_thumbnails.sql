-- Small previews travel with authorized asset metadata. Existing files keep working
-- with their original signed URL until a new image is uploaded.
alter table public.media_assets add column thumbnail_data text
 check(thumbnail_data is null or
  (length(thumbnail_data)<=90000 and thumbnail_data ~ '^[A-Za-z0-9+/]+={0,2}$'));
grant update(thumbnail_data) on public.media_assets to authenticated;
