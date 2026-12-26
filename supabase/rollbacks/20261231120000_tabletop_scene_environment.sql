-- Desfaz 20261231120000_tabletop_scene_environment. Desligue VITE_AMBIENTE_CENA e publique o site antes:
-- o canal da cena no Tabletop escuta esta tabela enquanto a flag está ligada.
begin;
-- Cópia dos ambientes, fora da API. Apague o esquema quando não precisar mais.
create schema scene_environment_backup;
revoke all on schema scene_environment_backup from public,anon,authenticated;
create table scene_environment_backup.environments as table public.tabletop_scene_environment;
drop function public.save_tabletop_scene_environment(uuid,integer,text,text,integer);
alter publication supabase_realtime drop table public.tabletop_scene_environment;
drop table public.tabletop_scene_environment;
commit;
