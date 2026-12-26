-- Desfaz 20261230120000_tabletop_room_groups: volta private.room_all e private.room_move_blocked à
-- versão de 20261227120000 (porta aberta entre quartos abre os dois). Publique antes o site anterior.
begin;
set local lock_timeout='5s';

create or replace function private.room_all(p_rooms jsonb,p_walls jsonb,p_open text[],p_revealed text[]) returns jsonb
 language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(x.room||jsonb_build_object('rect',(
   select jsonb_build_array(min((q->>0)::numeric),min((q->>1)::numeric),max((q->>0)::numeric),max((q->>1)::numeric))
   from jsonb_array_elements(x.room->'points') q)) order by x.ord),'[]'::jsonb)
 from (
  select r.n ord,jsonb_build_object('id',r.item->>'id','name',coalesce(r.item->>'name',''),'points',r.item->'points',
   'closed',not exists(select 1 from jsonb_array_elements_text(r.item->'doors') d where d=any(p_open)),
   'doors',coalesce((select jsonb_agg((w->'a')||(w->'b') order by e.n) from jsonb_array_elements(p_walls) with ordinality e(w,n)
     where w->>'kind'='door' and r.item->'doors' ? (w->>'id')
      and (not coalesce((w->>'secret')::boolean,false) or (w->>'id')=any(p_revealed) or (w->>'id')=any(p_open))),'[]'::jsonb)) room
  from jsonb_array_elements(coalesce(p_rooms,'[]'::jsonb)) with ordinality r(item,n)
  union all
  select 100000+l.n,jsonb_build_object('id',l.item->>'id','name','','points',jsonb_build_array(
    jsonb_build_array(l.item->'rect'->0,l.item->'rect'->1),jsonb_build_array(l.item->'rect'->2,l.item->'rect'->1),
    jsonb_build_array(l.item->'rect'->2,l.item->'rect'->3),jsonb_build_array(l.item->'rect'->0,l.item->'rect'->3)),
   'closed',l.item->'closed','doors',l.item->'doors')
  from jsonb_array_elements(private.room_list(p_walls,p_open,p_revealed)) with ordinality l(item,n)
  where not exists(select 1 from jsonb_array_elements(coalesce(p_rooms,'[]'::jsonb)) k where k->>'id'=l.item->>'id')
 ) x;
$$;

create or replace function private.room_move_blocked(p_scene uuid,fx float8,fy float8,tx float8,ty float8) returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(bool_or(
   private.room_contains(r->'points',fx*v.width,fy*v.height) <> private.room_contains(r->'points',tx*v.width,ty*v.height)
  ),false)
 from public.tabletop_scene_vision v
 cross join lateral jsonb_array_elements(private.room_all(v.rooms,v.walls,v.open_doors,v.revealed_doors)) r
 where v.scene_id=p_scene and (r->>'closed')::boolean
  and (v.rooms<>'[]'::jsonb or jsonb_path_exists(v.walls,'$[*] ? (exists(@.room))'));
$$;

commit;
