-- Reversão de 20261227120000_tabletop_room_areas. As salas novas (áreas) saem do banco; uma cópia
-- fica em vision_backup.tabletop_room_areas. Salas antigas (campo `room` nas paredes) voltam a ser
-- as únicas. Rode antes de voltar ao site anterior.
begin;
create schema if not exists vision_backup;
revoke all on schema vision_backup from public,anon,authenticated;
create table vision_backup.tabletop_room_areas as select scene_id,rooms from public.tabletop_scene_vision where rooms<>'[]'::jsonb;
create or replace function public.publish_tabletop_vision(p_scene uuid,p_expected integer,p_spec jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s public.tabletop_scenes; v public.tabletop_scene_vision; clean jsonb; doors text[];
begin
 s:=private.vision_master(p_scene);
 v:=private.vision_ensure(s);
 if p_expected is distinct from v.revision then raise exception 'Vision revision changed' using errcode='40001'; end if;
 if jsonb_typeof(p_spec) is distinct from 'object' or coalesce(p_spec->>'mode','') not in ('free','clear','dark')
  or exists(select 1 from unnest(array['width','height','range','aperture','reach']) k where jsonb_typeof(p_spec->k) is distinct from 'number') then
  raise exception 'Configuração inválida' using errcode='22023'; end if;
 if (p_spec->>'range')::numeric not between 20 and 12000 or (p_spec->>'aperture')::numeric not between 10 and 360
  or (p_spec->>'reach')::numeric not between 10 and 12000 then
  raise exception 'Alcance ou abertura fora do limite' using errcode='22023'; end if;
 if (p_spec->>'width')::numeric<>s.width or (p_spec->>'height')::numeric<>s.height then
  raise exception 'O mapa mudou de tamanho. Confira as paredes antes de publicar.' using errcode='22023'; end if;
 clean:=private.vision_walls(p_spec->'walls',s.width,s.height);
 select coalesce(array_agg(w->>'id'),'{}'::text[]) into doors from jsonb_array_elements(clean) w where w->>'kind'='door';
 update public.tabletop_scene_vision x set mode=p_spec->>'mode',revision=v.revision+1,width=s.width,height=s.height,map_asset_id=s.map_asset_id,
   range_px=round((p_spec->>'range')::numeric),aperture=round((p_spec->>'aperture')::numeric),reach_px=round((p_spec->>'reach')::numeric),
   walls=clean,
   open_doors=array(select d from unnest(x.open_doors) d where d=any(doors)),
   revealed_doors=array(select d from unnest(x.revealed_doors) d where d=any(doors))
  where x.scene_id=p_scene returning * into v;
 insert into public.tabletop_vision_revisions(scene_id,revision,settings,walls,author_id)
  values(p_scene,v.revision,jsonb_build_object('mode',v.mode,'range',v.range_px,'aperture',v.aperture,'reach',v.reach_px,
   'width',v.width,'height',v.height),v.walls,auth.uid());
 delete from public.tabletop_vision_revisions r where r.scene_id=p_scene and r.revision<=v.revision-20;
 update public.tabletop_door_requests r set state='denied' where r.scene_id=p_scene and r.state='pending' and not r.door_id=any(doors);
 perform private.vision_bump(p_scene,true);
 return jsonb_build_object('revision',v.revision);
end $$;
create or replace function public.read_tabletop_rooms(p_scene uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare v public.tabletop_scene_vision;
begin
 if not private.account_ready() or not coalesce(private.can_view_tabletop_scene(p_scene),false) then
  raise exception 'Cena indisponível' using errcode='42501'; end if;
 select * into v from public.tabletop_scene_vision where scene_id=p_scene;
 if v.scene_id is null then return '[]'::jsonb; end if;
 return private.room_list(v.walls,v.open_doors,v.revealed_doors);
end $$;
create or replace function private.room_move_blocked(p_scene uuid,fx float8,fy float8,tx float8,ty float8) returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(bool_or(
   (fx*v.width between (r->'rect'->>0)::float8 and (r->'rect'->>2)::float8 and fy*v.height between (r->'rect'->>1)::float8 and (r->'rect'->>3)::float8)
   <> (tx*v.width between (r->'rect'->>0)::float8 and (r->'rect'->>2)::float8 and ty*v.height between (r->'rect'->>1)::float8 and (r->'rect'->>3)::float8)
  ),false)
 from public.tabletop_scene_vision v
 cross join lateral jsonb_array_elements(private.room_list(v.walls,v.open_doors,v.revealed_doors)) r
 where v.scene_id=p_scene and (r->>'closed')::boolean
  and jsonb_path_exists(v.walls,'$[*] ? (exists(@.room))');
$$;
drop function private.room_all(jsonb,jsonb,text[],text[]);
drop function private.room_validate(jsonb,jsonb,integer,integer);
drop function private.room_contains(jsonb,float8,float8);
drop function private.room_edge_distance(jsonb,float8,float8);
alter table public.tabletop_scene_vision drop column rooms;
commit;
