begin;

-- Pastas de criaturas do mestre: o mesmo modelo das pastas de NPCs, com o tipo
-- 'creature'. Mover uma criatura não altera a ficha nem a revisão dela. As
-- políticas (só o mestre da campanha) e os limites de nível continuam os mesmos.
alter table public.campaign_npc_folders drop constraint campaign_npc_folders_kind_check;
alter table public.campaign_npc_folders
 add constraint campaign_npc_folders_kind_check check (kind in ('full', 'narrative', 'creature'));

-- NPCs, criaturas e outras entidades da campanha entram em pastas. Ficha de jogador, não.
create or replace function private.check_campaign_npc_folder_item() returns trigger
 language plpgsql set search_path='' as $$
begin
 if not exists (
  select 1 from public.campaign_npc_folders f where f.id = new.folder_id and f.campaign_id = new.campaign_id
 ) then
  raise exception 'Folder belongs to another campaign' using errcode='22023';
 end if;
 if new.campaign_character_id is not null and not exists (
  select 1 from public.campaign_characters c
  where c.id = new.campaign_character_id and c.campaign_id = new.campaign_id
   and c.kind in ('npc', 'creature', 'other')
 ) then
  raise exception 'NPC belongs to another campaign' using errcode='22023';
 end if;
 if new.narrative_npc_id is not null and not exists (
  select 1 from public.narrative_npcs n where n.id = new.narrative_npc_id and n.campaign_id = new.campaign_id
 ) then
  raise exception 'NPC belongs to another campaign' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.check_campaign_npc_folder_item() from public, anon, authenticated;

-- Cada um só entra em pasta do próprio tipo.
create or replace function private.check_campaign_npc_folder_item_kind() returns trigger
 language plpgsql set search_path='' as $$
declare
 expected text := 'narrative';
begin
 if new.campaign_character_id is not null then
  select case when c.kind = 'npc' then 'full' else 'creature' end into expected
   from public.campaign_characters c where c.id = new.campaign_character_id;
 end if;
 if not exists (
  select 1 from public.campaign_npc_folders f where f.id = new.folder_id and f.kind = expected
 ) then
  raise exception 'NPC and folder have different kinds' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.check_campaign_npc_folder_item_kind() from public, anon, authenticated;

commit;
