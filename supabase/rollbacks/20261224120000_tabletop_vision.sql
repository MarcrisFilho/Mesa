begin;
-- O site anterior não conhece a máscara e mostraria o mapa inteiro. Por isso esta reversão se
-- recusa a rodar enquanto houver cena ativa em Claro ou Escuro.
do $$ begin
 if exists(select 1 from public.tabletop_scene_vision v join public.tabletop_scenes s on s.id=v.scene_id
  where v.mode<>'free' and s.status='active') then
  raise exception 'Há cena ativa em Claro ou Escuro. Passe para Livre ou troque de cena antes de reverter.';
 end if;
end $$;
-- Cópia das paredes e revisões, fora da API. Apague o esquema quando não precisar mais.
create schema vision_backup;
revoke all on schema vision_backup from public,anon,authenticated;
create table vision_backup.tabletop_scene_vision as table public.tabletop_scene_vision;
create table vision_backup.tabletop_vision_revisions as table public.tabletop_vision_revisions;
create table vision_backup.tabletop_token_lights as table public.tabletop_token_lights;
drop trigger tabletop_vision_map_changed on public.tabletop_scenes;
do $$ declare routine regprocedure;begin
 for routine in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and p.proname like 'vision\_%') or (n.nspname='public' and p.proname in (
   'read_tabletop_vision','read_tabletop_vision_history','publish_tabletop_vision','restore_tabletop_vision','set_tabletop_vision_live',
   'set_tabletop_door','decide_tabletop_door','send_tabletop_noise','set_tabletop_light','request_tabletop_door','send_tabletop_signal')) loop
  execute format('drop function %s',routine);
 end loop;
end $$;
drop table private.tabletop_vision_actions;
drop table public.tabletop_vision_notices,public.tabletop_vision_signals,public.tabletop_door_requests,
 public.tabletop_token_lights,public.tabletop_vision_revisions,public.tabletop_scene_vision;
commit;
