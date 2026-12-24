-- Desfaz 20261228120000_sheet_layout_preferences. Desligue VITE_LAYOUT_FICHA antes: sem ela a ficha
-- volta a abrir só no formato original. Nenhum dado de personagem é tocado.
begin;
-- Cópia dos layouts, fora da API. Apague o esquema quando não precisar mais.
create schema sheet_layout_backup;
revoke all on schema sheet_layout_backup from public,anon,authenticated;
create table sheet_layout_backup.sheet_layout_preferences as table public.sheet_layout_preferences;
drop function public.save_sheet_layout_preferences(uuid,uuid,integer,jsonb);
drop table public.sheet_layout_preferences;
drop function private.sheet_layout_preferences_touch();
drop function private.valid_sheet_layout_document(jsonb);
commit;
