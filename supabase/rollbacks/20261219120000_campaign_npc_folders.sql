begin;
-- Remove só a organização em pastas; nenhum NPC é apagado.
drop table public.campaign_npc_folder_items;
drop table public.campaign_npc_folders;
drop function private.check_campaign_npc_folder_item();
drop function private.check_campaign_npc_folder();
commit;
