begin;
-- Volta às pastas sem tipo. Nenhuma pasta nem NPC é apagado.
drop trigger campaign_npc_folder_items_kind_check on public.campaign_npc_folder_items;
drop trigger campaign_npc_folders_kind_check on public.campaign_npc_folders;
drop function private.check_campaign_npc_folder_item_kind();
drop function private.check_campaign_npc_folder_kind();
alter table public.campaign_npc_folders drop column kind;
commit;
