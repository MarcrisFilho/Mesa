-- Salas do Tabletop: retângulos de paredes com porta, desenhados no editor de paredes.
-- Uma sala é o conjunto de trechos com o mesmo campo `room`. Enquanto todas as portas dela estão
-- fechadas, ela fica oculta para quem não tem token lá dentro, e nenhum jogador entra ou sai.
-- Não altera tabelas: recria private.vision_walls para guardar `room`, cria a leitura
-- read_tabletop_rooms e um gatilho de movimento em tabletop_tokens.
-- Depende de 20261224120000_tabletop_vision. Reversão: supabase/rollbacks/20261226120000_tabletop_rooms.sql.
begin;
set local lock_timeout='5s';

-- Igual à versão de 20261224120000, mais o campo `room` e a regra de que toda sala tem porta.
create or replace function private.vision_walls(p_walls jsonb,p_width integer,p_height integer) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare w jsonb; out_walls jsonb:='[]'; n numeric[]; ids text[]:='{}'; id text; room text;
begin
 if jsonb_typeof(p_walls) is distinct from 'array' then raise exception 'Paredes inválidas' using errcode='22023'; end if;
 if jsonb_array_length(p_walls)>800 or octet_length(p_walls::text)>200000 then
  raise exception 'Paredes demais nesta cena' using errcode='22023'; end if;
 for w in select value from jsonb_array_elements(p_walls) loop
  if jsonb_typeof(w) is distinct from 'object' or jsonb_typeof(w->'a') is distinct from 'array' or jsonb_typeof(w->'b') is distinct from 'array' then
   raise exception 'Parede inválida' using errcode='22023'; end if;
  id:=w->>'id';
  room:=w->>'room';
  if id is null or id !~ '^[A-Za-z0-9-]{1,40}$' or id=any(ids) or coalesce(w->>'kind','') not in ('wall','door')
   or (w ? 'room' and (jsonb_typeof(w->'room')<>'string' or room !~ '^[A-Za-z0-9-]{1,40}$'))
   or jsonb_array_length(w->'a')<>2 or jsonb_array_length(w->'b')<>2
   or exists(select 1 from jsonb_array_elements((w->'a')||(w->'b')) c where jsonb_typeof(c)<>'number')
  then raise exception 'Parede inválida' using errcode='22023'; end if;
  ids:=ids||id;
  n:=array[(w->'a'->>0)::numeric,(w->'a'->>1)::numeric,(w->'b'->>0)::numeric,(w->'b'->>1)::numeric];
  if least(n[1],n[2],n[3],n[4])<0 or greatest(n[1],n[3])>p_width or greatest(n[2],n[4])>p_height then
   raise exception 'Parede fora do mapa' using errcode='22023'; end if;
  n:=array[round(n[1],3),round(n[2],3),round(n[3],3),round(n[4],3)];
  if power(n[3]-n[1],2)+power(n[4]-n[2],2)<1 then raise exception 'Parede curta demais' using errcode='22023'; end if;
  out_walls:=out_walls||jsonb_build_array(jsonb_build_object('id',id,'a',jsonb_build_array(n[1],n[2]),'b',jsonb_build_array(n[3],n[4]),'kind',w->>'kind')
   ||case when w->>'kind'='door' then jsonb_build_object('secret',coalesce(w->'secret'='true'::jsonb,false)) else '{}'::jsonb end
   ||case when room is not null then jsonb_build_object('room',room) else '{}'::jsonb end);
 end loop;
 if exists(select 1 from jsonb_array_elements(out_walls) x where x ? 'room'
  group by x->>'room' having not bool_or(x->>'kind'='door')) then
  raise exception 'Toda sala precisa de pelo menos uma porta.' using errcode='22023'; end if;
 return out_walls;
end $$;

-- [{id, rect:[x1,y1,x2,y2], closed, doors:[[ax,ay,bx,by]...]}] em pixels do mapa publicado.
-- Porta secreta ainda não revelada não aparece na lista, mas conta para a sala estar fechada.
create function private.room_list(p_walls jsonb,p_open text[],p_revealed text[]) returns jsonb
 language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.room,'rect',jsonb_build_array(r.x1,r.y1,r.x2,r.y2),
   'closed',r.closed,'doors',r.doors) order by r.first),'[]'::jsonb)
 from (
  select w->>'room' room, min(e.ord) first,
   least(min((w->'a'->>0)::numeric),min((w->'b'->>0)::numeric)) x1,
   least(min((w->'a'->>1)::numeric),min((w->'b'->>1)::numeric)) y1,
   greatest(max((w->'a'->>0)::numeric),max((w->'b'->>0)::numeric)) x2,
   greatest(max((w->'a'->>1)::numeric),max((w->'b'->>1)::numeric)) y2,
   not coalesce(bool_or(w->>'kind'='door' and (w->>'id')=any(p_open)),false) closed,
   coalesce(jsonb_agg((w->'a')||(w->'b') order by e.ord) filter (where w->>'kind'='door'
    and (not coalesce((w->>'secret')::boolean,false) or (w->>'id')=any(p_revealed) or (w->>'id')=any(p_open))),'[]'::jsonb) doors
  from jsonb_array_elements(coalesce(p_walls,'[]'::jsonb)) with ordinality e(w,ord)
  where w ? 'room'
  group by w->>'room'
 ) r;
$$;

-- Leitura para qualquer pessoa que vê a cena, em todos os modos (inclusive Livre). O Realtime
-- de visão já avisa quando uma porta abre ou as paredes são publicadas.
create function public.read_tabletop_rooms(p_scene uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare v public.tabletop_scene_vision;
begin
 if not private.account_ready() or not coalesce(private.can_view_tabletop_scene(p_scene),false) then
  raise exception 'Cena indisponível' using errcode='42501'; end if;
 select * into v from public.tabletop_scene_vision where scene_id=p_scene;
 if v.scene_id is null then return '[]'::jsonb; end if;
 return private.room_list(v.walls,v.open_doors,v.revealed_doors);
end $$;

-- Atravessa a borda de alguma sala fechada? Pontos de 0 a 1, como nos tokens. Borda conta como dentro.
create function private.room_move_blocked(p_scene uuid,fx float8,fy float8,tx float8,ty float8) returns boolean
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

-- O mestre move à vontade. O jogador não entra nem sai de sala fechada, nem coloca token nela.
create function private.room_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare campaign uuid; same boolean;
begin
 if auth.uid() is null then return new; end if;
 same:=tg_op='UPDATE' and old.scene_id=new.scene_id;
 if same and new.x is not distinct from old.x and new.y is not distinct from old.y then return new; end if;
 select s.campaign_id into campaign from public.tabletop_scenes s where s.id=new.scene_id;
 if coalesce(private.is_campaign_master(campaign),false) then return new; end if;
 if private.room_move_blocked(new.scene_id,case when same then old.x::float8 else -1 end,case when same then old.y::float8 else -1 end,
   new.x::float8,new.y::float8) then
  raise exception 'Sala fechada' using errcode='42501', hint='room-closed'; end if;
 return new;
end $$;
create trigger tabletop_room_guard before insert or update of x,y,scene_id on public.tabletop_tokens
 for each row execute function private.room_guard();

revoke all on function private.room_list(jsonb,text[],text[]),private.room_move_blocked(uuid,float8,float8,float8,float8),
 private.room_guard(),public.read_tabletop_rooms(uuid) from public,anon,authenticated;
grant execute on function public.read_tabletop_rooms(uuid) to authenticated;

commit;
