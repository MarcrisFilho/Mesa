-- Salas dentro de sala com portas entre quartos vizinhos. Antes, abrir a porta entre dois quartos
-- (cada um com a porta para o corredor fechada) abria os dois para todo mundo: o jogador no
-- corredor via e entrava. Agora a porta aberta entre quartos vizinhos (nenhum dentro do outro) junta
-- os dois num grupo; o grupo só abre por uma porta que leve para fora dele, e quem está num quarto
-- do grupo vê e anda pelos outros. Cada sala ganha `group` (o id da primeira sala do grupo).
-- Mesma regra de closedRooms/hiddenRooms/roomBlocks em src/lib/tabletop-rooms.js.
-- Depende de 20261227120000_tabletop_room_areas. Reversão: supabase/rollbacks/20261230120000_tabletop_room_groups.sql.
begin;
set local lock_timeout='5s';

create or replace function private.room_all(p_rooms jsonb,p_walls jsonb,p_open text[],p_revealed text[]) returns jsonb
 language sql stable set search_path='' as $$
with recursive base as (
 select r.n ord,false legacy,null::boolean was_closed,
  coalesce(array(select jsonb_array_elements_text(r.item->'doors')),'{}'::text[]) ids,
  jsonb_build_object('id',r.item->>'id','name',coalesce(r.item->>'name',''),'points',r.item->'points',
   'doors',coalesce((select jsonb_agg((w->'a')||(w->'b') order by e.n) from jsonb_array_elements(p_walls) with ordinality e(w,n)
     where w->>'kind'='door' and r.item->'doors' ? (w->>'id')
      and (not coalesce((w->>'secret')::boolean,false) or (w->>'id')=any(p_revealed) or (w->>'id')=any(p_open))),'[]'::jsonb)) room
 from jsonb_array_elements(coalesce(p_rooms,'[]'::jsonb)) with ordinality r(item,n)
 union all
 select 100000+l.n,true,(l.item->>'closed')::boolean,'{}'::text[],
  jsonb_build_object('id',l.item->>'id','name','','points',jsonb_build_array(
    jsonb_build_array(l.item->'rect'->0,l.item->'rect'->1),jsonb_build_array(l.item->'rect'->2,l.item->'rect'->1),
    jsonb_build_array(l.item->'rect'->2,l.item->'rect'->3),jsonb_build_array(l.item->'rect'->0,l.item->'rect'->3)),
   'doors',l.item->'doors')
 from jsonb_array_elements(private.room_list(p_walls,p_open,p_revealed)) with ordinality l(item,n)
 where not exists(select 1 from jsonb_array_elements(coalesce(p_rooms,'[]'::jsonb)) k where k->>'id'=l.item->>'id')
),
-- Porta aberta entre dois quartos vizinhos: nenhum dos dois cabe inteiro dentro do outro.
link as (
 select a.ord i,b.ord j,d from base a join base b on a.ord<>b.ord cross join lateral unnest(a.ids) d
 where d=any(p_open) and d=any(b.ids)
  and exists(select 1 from jsonb_array_elements(a.room->'points') p
   where not private.room_contains(b.room->'points',(p->>0)::float8,(p->>1)::float8))
  and exists(select 1 from jsonb_array_elements(b.room->'points') p
   where not private.room_contains(a.room->'points',(p->>0)::float8,(p->>1)::float8))
),
grp(i,j) as (
 select ord,ord from base
 union
 select g.i,l.j from grp g join link l on l.i=g.j
)
select coalesce(jsonb_agg(b.room||jsonb_build_object(
  'closed',case when b.legacy then b.was_closed else not exists(
    select 1 from grp g join base o on o.ord=g.j cross join lateral unnest(o.ids) u(door)
    where g.i=b.ord and u.door=any(p_open) and not exists(select 1 from link l where l.i=o.ord and l.d=u.door)) end,
  'group',(select f.room->>'id' from grp g join base f on f.ord=g.j where g.i=b.ord order by f.ord limit 1),
  'rect',(select jsonb_build_array(min((q->>0)::numeric),min((q->>1)::numeric),max((q->>0)::numeric),max((q->>1)::numeric))
   from jsonb_array_elements(b.room->'points') q)) order by b.ord),'[]'::jsonb)
from base b;
$$;

-- Atravessa a borda de uma sala fechada, a não ser que saia e chegue dentro do grupo dela.
create or replace function private.room_move_blocked(p_scene uuid,fx float8,fy float8,tx float8,ty float8) returns boolean
 language sql stable security definer set search_path='' as $$
 with v as (select * from public.tabletop_scene_vision where scene_id=p_scene
   and (rooms<>'[]'::jsonb or jsonb_path_exists(walls,'$[*] ? (exists(@.room))'))),
 r as (select x.value room,v.width w,v.height h from v cross join lateral jsonb_array_elements(private.room_all(v.rooms,v.walls,v.open_doors,v.revealed_doors)) x)
 select coalesce(bool_or(
   private.room_contains(a.room->'points',fx*a.w,fy*a.h) <> private.room_contains(a.room->'points',tx*a.w,ty*a.h)
   and not (
    exists(select 1 from r o where o.room->>'group'=a.room->>'group' and private.room_contains(o.room->'points',fx*a.w,fy*a.h))
    and exists(select 1 from r o where o.room->>'group'=a.room->>'group' and private.room_contains(o.room->'points',tx*a.w,ty*a.h)))
  ),false)
 from r a where (a.room->>'closed')::boolean;
$$;

revoke all on function private.room_all(jsonb,jsonb,text[],text[]),private.room_move_blocked(uuid,float8,float8,float8,float8)
 from public,anon,authenticated;

commit;
