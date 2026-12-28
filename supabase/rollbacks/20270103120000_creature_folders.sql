-- Desfaz 20270103120000_creature_folders. Desligue VITE_PASTAS_CRIATURAS e publique o site antes.
begin;
-- Apaga só a organização das criaturas em pastas; nenhuma criatura é apagada.
delete from public.campaign_npc_folders where kind = 'creature';
alter table public.campaign_npc_folders drop constraint campaign_npc_folders_kind_check;
alter table public.campaign_npc_folders
 add constraint campaign_npc_folders_kind_check check (kind in ('full', 'narrative'));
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
  where c.id = new.campaign_character_id and c.campaign_id = new.campaign_id and c.kind = 'npc'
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
create or replace function private.check_campaign_npc_folder_item_kind() returns trigger
 language plpgsql set search_path='' as $$
begin
 if not exists (
  select 1 from public.campaign_npc_folders f where f.id = new.folder_id
   and f.kind = case when new.campaign_character_id is not null then 'full' else 'narrative' end
 ) then
  raise exception 'NPC and folder have different kinds' using errcode='22023';
 end if;
 return new;
end $$;
commit;
