-- Salas de qualquer formato. A sala deixa de ser o campo `room` nas paredes e vira uma área própria
-- {id, name, points}, guardada em tabletop_scene_vision.rooms. As portas dela são as que estão na
-- borda, calculadas ao publicar. As salas antigas (campo `room`) continuam valendo até a próxima
-- publicação pelo editor novo, que as converte.
-- Depende de 20261226120000_tabletop_rooms. Reversão: supabase/rollbacks/20261227120000_tabletop_room_areas.sql.
begin;
set local lock_timeout='5s';

alter table public.tabletop_scene_vision add column rooms jsonb not null default '[]' check(jsonb_typeof(rooms)='array');

-- Distância do ponto à borda do polígono [[x,y]...]. Mesma conta de edgeDistance (src/lib/tabletop-rooms.js).
create function private.room_edge_distance(p_points jsonb,x float8,y float8) returns float8
 language sql immutable set search_path='' as $$
 with p as (select (e.v->>0)::float8 px,(e.v->>1)::float8 py,e.n from jsonb_array_elements(p_points) with ordinality e(v,n))
 select min(private.vision_distance(x,y,a.px,a.py,b.px,b.py)) from p a
  join p b on b.n=case when a.n=jsonb_array_length(p_points) then 1 else a.n+1 end;
$$;

-- Dentro do polígono, com a borda (0,5 px) contando como dentro. Mesma conta de roomContains.
create function private.room_contains(p_points jsonb,x float8,y float8) returns boolean
 language sql immutable set search_path='' as $$
 with p as (select (e.v->>0)::float8 px,(e.v->>1)::float8 py,e.n from jsonb_array_elements(p_points) with ordinality e(v,n)),
 s as (select a.px ax,a.py ay,b.px bx,b.py by from p a
  join p b on b.n=case when a.n=jsonb_array_length(p_points) then 1 else a.n+1 end)
 select coalesce((select count(*) from s where (ay>y)<>(by>y) and x<(bx-ax)*(y-ay)/(by-ay)+ax)%2=1,false)
  or coalesce(private.room_edge_distance(p_points,x,y)<=0.5,false);
$$;

-- Confere as salas enviadas pelo mestre e anota as portas de cada uma (as que estão na borda).
create function private.room_validate(p_rooms jsonb,p_walls jsonb,p_width integer,p_height integer) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare r jsonb; out_rooms jsonb:='[]'; ids text[]:='{}'; id text; label text; pts jsonb; doors jsonb;
begin
 if p_rooms is null or p_rooms='null'::jsonb then return '[]'::jsonb; end if;
 if jsonb_typeof(p_rooms)<>'array' or jsonb_array_length(p_rooms)>100 or octet_length(p_rooms::text)>200000 then
  raise exception 'Salas inválidas' using errcode='22023'; end if;
 for r in select value from jsonb_array_elements(p_rooms) loop
  if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'points') is distinct from 'array' then
   raise exception 'Sala inválida' using errcode='22023'; end if;
  id:=r->>'id';
  label:=btrim(coalesce(r->>'name',''));
  if id is null or id !~ '^[A-Za-z0-9-]{1,40}$' or id=any(ids)
   or (r ? 'name' and jsonb_typeof(r->'name')<>'string') or char_length(label)>60
   or jsonb_array_length(r->'points') not between 3 and 400
   or exists(select 1 from jsonb_array_elements(r->'points') p where jsonb_typeof(p)<>'array' or jsonb_array_length(p)<>2
    or jsonb_typeof(p->0)<>'number' or jsonb_typeof(p->1)<>'number'
    or (p->>0)::numeric not between 0 and p_width or (p->>1)::numeric not between 0 and p_height)
  then raise exception 'Sala inválida' using errcode='22023'; end if;
  ids:=ids||id;
  select jsonb_agg(jsonb_build_array(round((e.p->>0)::numeric,3),round((e.p->>1)::numeric,3)) order by e.n) into pts
   from jsonb_array_elements(r->'points') with ordinality e(p,n);
  select coalesce(jsonb_agg(w->>'id'),'[]'::jsonb) into doors from jsonb_array_elements(p_walls) w
   where w->>'kind'='door'
    and private.room_edge_distance(pts,(w->'a'->>0)::float8,(w->'a'->>1)::float8)<=1.5
    and private.room_edge_distance(pts,(w->'b'->>0)::float8,(w->'b'->>1)::float8)<=1.5;
  if jsonb_array_length(doors)=0 then
   raise exception 'A sala "%" precisa de pelo menos uma porta na borda.',coalesce(nullif(label,''),'sem nome') using errcode='22023'; end if;
  out_rooms:=out_rooms||jsonb_build_array(jsonb_build_object('id',id,'name',label,'points',pts,'doors',doors));
 end loop;
 return out_rooms;
end $$;

-- Todas as salas da cena no formato da mesa: [{id, name, points, rect, closed, doors:[[ax,ay,bx,by]...]}].
-- Junta as salas novas e as antigas (campo `room` nas paredes) que ainda não foram convertidas.
create function private.room_all(p_rooms jsonb,p_walls jsonb,p_open text[],p_revealed text[]) returns jsonb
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

-- O nome da sala fica só com o mestre.
create or replace function public.read_tabletop_rooms(p_scene uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare v public.tabletop_scene_vision; gm boolean;
begin
 if not private.account_ready() or not coalesce(private.can_view_tabletop_scene(p_scene),false) then
  raise exception 'Cena indisponível' using errcode='42501'; end if;
 select * into v from public.tabletop_scene_vision where scene_id=p_scene;
 if v.scene_id is null then return '[]'::jsonb; end if;
 gm:=coalesce(private.is_campaign_master((select campaign_id from public.tabletop_scenes where id=p_scene)),false);
 if gm then return private.room_all(v.rooms,v.walls,v.open_doors,v.revealed_doors); end if;
 return (select coalesce(jsonb_agg(x-'name'),'[]'::jsonb) from jsonb_array_elements(private.room_all(v.rooms,v.walls,v.open_doors,v.revealed_doors)) x);
end $$;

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

-- Igual à versão de 20261224120000, mais as salas: conferidas, guardadas e levadas na revisão.
create or replace function public.publish_tabletop_vision(p_scene uuid,p_expected integer,p_spec jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s public.tabletop_scenes; v public.tabletop_scene_vision; clean jsonb; doors text[]; areas jsonb;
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
 areas:=private.room_validate(p_spec->'rooms',clean,s.width,s.height);
 select coalesce(array_agg(w->>'id'),'{}'::text[]) into doors from jsonb_array_elements(clean) w where w->>'kind'='door';
 update public.tabletop_scene_vision x set mode=p_spec->>'mode',revision=v.revision+1,width=s.width,height=s.height,map_asset_id=s.map_asset_id,
   range_px=round((p_spec->>'range')::numeric),aperture=round((p_spec->>'aperture')::numeric),reach_px=round((p_spec->>'reach')::numeric),
   walls=clean,rooms=areas,
   open_doors=array(select d from unnest(x.open_doors) d where d=any(doors)),
   revealed_doors=array(select d from unnest(x.revealed_doors) d where d=any(doors))
  where x.scene_id=p_scene returning * into v;
 insert into public.tabletop_vision_revisions(scene_id,revision,settings,walls,author_id)
  values(p_scene,v.revision,jsonb_build_object('mode',v.mode,'range',v.range_px,'aperture',v.aperture,'reach',v.reach_px,
   'width',v.width,'height',v.height,'rooms',v.rooms),v.walls,auth.uid());
 delete from public.tabletop_vision_revisions r where r.scene_id=p_scene and r.revision<=v.revision-20;
 update public.tabletop_door_requests r set state='denied' where r.scene_id=p_scene and r.state='pending' and not r.door_id=any(doors);
 perform private.vision_bump(p_scene,true);
 return jsonb_build_object('revision',v.revision);
end $$;

revoke all on function private.room_edge_distance(jsonb,float8,float8),private.room_contains(jsonb,float8,float8),
 private.room_validate(jsonb,jsonb,integer,integer),private.room_all(jsonb,jsonb,text[],text[]) from public,anon,authenticated;

commit;
