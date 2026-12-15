begin;

-- Corrige "permission denied for table campaign_deletion_jobs" ao criar ou mover
-- tokens. private.guard_tabletop_token roda como security invoker e consultava
-- campaign_deletion_jobs direto, tabela sem grant para authenticated. O PL/pgSQL
-- só escapava enquanto usava planos customizados (o tg_op constante eliminava o
-- EXISTS); a partir da 6ª execução na mesma conexão o plano genérico verifica a
-- permissão da tabela e o INSERT falha. A verificação passa para uma função
-- security definer que só responde sim ou não.

create or replace function private.tabletop_token_image_cleanup_pending(p_asset uuid,p_campaign uuid)
 returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.campaign_deletion_jobs j
  join public.campaign_deletion_files f on f.job_id=j.id
  where f.source_asset_id=p_asset and f.target_asset_id is null
   and j.status='finalizing' and (p_campaign is null or p_campaign=j.campaign_id))
$$;
revoke all on function private.tabletop_token_image_cleanup_pending(uuid,uuid) from public,anon,authenticated;
grant execute on function private.tabletop_token_image_cleanup_pending(uuid,uuid) to authenticated,service_role;

create or replace function private.guard_tabletop_token() returns trigger language plpgsql set search_path='' as $$
declare scene_campaign uuid;
begin
 select campaign_id into scene_campaign from public.tabletop_scenes where id=new.scene_id;
 -- A consulta aos jobs de exclusão fica numa função security definer: este
 -- gatilho roda com o papel do jogador, que não pode ler campaign_deletion_jobs.
 if tg_op='UPDATE' and pg_catalog.pg_trigger_depth()>1
  and old.narrative_npc_id is not null and old.image_asset_id is not null
  and new.image_asset_id is null and new.automatic_image_asset_id is not distinct from old.automatic_image_asset_id then
  if private.tabletop_token_image_cleanup_pending(old.image_asset_id,scene_campaign) then
   if to_jsonb(new)-'image_asset_id' is distinct from to_jsonb(old)-'image_asset_id'
   then raise exception 'Campaign cleanup may only unlink the token image'; end if;
   return new;
  end if;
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
      and private.character_media_source(cc)=a.character_id))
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
