-- Desfaz 20270102120000_campaign_presentation. Desligue VITE_MODO_PRESENCIAL e publique o site antes.
-- Nada de fichas, cenas ou combate é alterado: só saem a sessão da TV e os gatilhos dela.
begin;
alter publication supabase_realtime drop table public.campaign_presentation_signals;
drop trigger zz_presentation_token_insert on public.tabletop_tokens;
drop trigger zz_presentation_token_update on public.tabletop_tokens;
drop trigger zz_presentation_fog on public.tabletop_scene_fog;
drop trigger zz_presentation_vision on public.tabletop_scene_vision;
drop trigger zz_presentation_environment on public.tabletop_scene_environment;
drop trigger zz_presentation_light on public.tabletop_token_lights;
drop trigger zz_presentation_scene_update on public.tabletop_scenes;
drop trigger zz_presentation_scene_delete on public.tabletop_scenes;
drop trigger zz_presentation_team on public.tabletop_team_status;
drop trigger zz_presentation_team_update on public.tabletop_team_status;
drop trigger zz_presentation_encounter on public.campaign_encounters;
drop trigger zz_presentation_encounter_state on public.encounter_live_state;
drop trigger zz_presentation_roll on public.dice_rolls;
drop function public.read_presentation_control(uuid),public.start_presentation(uuid),
 public.publish_presentation(uuid,integer,uuid,jsonb),public.set_presentation(uuid,integer,jsonb),
 public.end_presentation(uuid),public.read_presentation(uuid),public.preview_presentation(uuid,uuid);
drop function private.presentation_open(uuid,integer),private.presentation_hud_config(jsonb),private.presentation_camera(jsonb),
 private.presentation_master(uuid),private.presentation_campaign_changed(),private.presentation_scene_changed(),
 private.presentation_light_changed(),private.presentation_part_changed(),private.presentation_token_changed(),
 private.presentation_scene_ring(uuid),private.presentation_ring(uuid),private.presentation_roll(uuid),
 private.presentation_combat(uuid),private.presentation_hud(uuid,jsonb),private.presentation_scene(uuid),
 private.presentation_rooms(jsonb,jsonb);
drop table public.campaign_presentation_signals,public.campaign_presentations;
commit;
