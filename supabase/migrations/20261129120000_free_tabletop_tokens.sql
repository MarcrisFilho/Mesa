begin;

-- A token may be free, while existing character and narrative NPC links remain exclusive.
alter table public.tabletop_tokens drop constraint tabletop_token_one_entity;
alter table public.tabletop_tokens add constraint tabletop_token_at_most_one_entity
 check(num_nonnulls(campaign_character_id,narrative_npc_id)<=1);

create or replace function private.guard_tabletop_token() returns trigger language plpgsql set search_path='' as $$
declare scene_campaign uuid;
begin
 select campaign_id into scene_campaign from public.tabletop_scenes where id=new.scene_id;
 if tg_op='UPDATE' and pg_catalog.pg_trigger_depth()>1
  and old.narrative_npc_id is not null and old.image_asset_id is not null
  and new.image_asset_id is null and new.automatic_image_asset_id is not distinct from old.automatic_image_asset_id
  and exists(select 1 from public.campaign_deletion_jobs j
   join public.campaign_deletion_files f on f.job_id=j.id
   where f.source_asset_id=old.image_asset_id and f.target_asset_id is null
    and j.status='finalizing' and (scene_campaign is null or scene_campaign=j.campaign_id)) then
  if to_jsonb(new)-'image_asset_id' is distinct from to_jsonb(old)-'image_asset_id'
  then raise exception 'Campaign cleanup may only unlink the token image'; end if;
  return new;
 end if;
 if scene_campaign is null then raise exception 'Scene unavailable'; end if;
 if new.narrative_npc_id is not null then
  if not exists(select 1 from public.narrative_npcs n where n.id=new.narrative_npc_id and n.campaign_id=scene_campaign)
  then raise exception 'Token and NPC must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.narrative_npcs n
   join public.media_assets a on a.id=new.image_asset_id where n.id=new.narrative_npc_id
    and a.campaign_id=scene_campaign and a.visibility='private'
    and (a.id in (n.portrait_asset_id,n.token_asset_id) or a.slot in ('token','portrait')))
  then raise exception 'NPC image must belong to this campaign'; end if;
  if new.automatic_image_asset_id is not null then raise exception 'Narrative NPC cannot use character image'; end if;
 elsif new.campaign_character_id is not null then
  if not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=scene_campaign)
  then raise exception 'Token and entity must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.image_asset_id and a.campaign_id=scene_campaign and a.slot='token' and a.visibility='private')
  then raise exception 'Token image must be private and belong to this campaign'; end if;
  if new.automatic_image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.automatic_image_asset_id and (a.campaign_character_id=new.campaign_character_id or exists(
     select 1 from public.campaign_characters cc where cc.id=new.campaign_character_id
      and cc.link_state='live' and cc.source_character_id=a.character_id))
    and a.slot='token' and a.visibility='private')
  then raise exception 'Automatic image must be private and belong to this character'; end if;
 else
  if new.automatic_image_asset_id is not null then raise exception 'Free token cannot use character image'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.image_asset_id and a.campaign_id=scene_campaign
    and a.slot in ('token','portrait') and a.visibility='private')
  then raise exception 'Free token image must belong to this campaign'; end if;
 end if;
 if tg_op='UPDATE' and (new.campaign_character_id is distinct from old.campaign_character_id
  or new.narrative_npc_id is distinct from old.narrative_npc_id)
 then raise exception 'Entity link is immutable'; end if;
 return new;
end $$;
revoke all on function private.guard_tabletop_token() from public,anon,authenticated;

commit;
