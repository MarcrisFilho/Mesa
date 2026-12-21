-- Reversão de 20261226120000_tabletop_rooms. As paredes já publicadas continuam no banco e as
-- salas viram paredes comuns: o campo `room` é ignorado e some na próxima publicação.
-- Rode antes de voltar ao site sem salas. Fichas, tokens, mural e visão não mudam.
begin;
drop trigger if exists tabletop_room_guard on public.tabletop_tokens;
drop function if exists private.room_guard();
drop function if exists private.room_move_blocked(uuid,float8,float8,float8,float8);
drop function if exists public.read_tabletop_rooms(uuid);
drop function if exists private.room_list(jsonb,text[],text[]);
create or replace function private.vision_walls(p_walls jsonb,p_width integer,p_height integer) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare w jsonb; out_walls jsonb:='[]'; n numeric[]; ids text[]:='{}'; id text;
begin
 if jsonb_typeof(p_walls) is distinct from 'array' then raise exception 'Paredes inválidas' using errcode='22023'; end if;
 if jsonb_array_length(p_walls)>800 or octet_length(p_walls::text)>200000 then
  raise exception 'Paredes demais nesta cena' using errcode='22023'; end if;
 for w in select value from jsonb_array_elements(p_walls) loop
  if jsonb_typeof(w) is distinct from 'object' or jsonb_typeof(w->'a') is distinct from 'array' or jsonb_typeof(w->'b') is distinct from 'array' then
   raise exception 'Parede inválida' using errcode='22023'; end if;
  id:=w->>'id';
  if id is null or id !~ '^[A-Za-z0-9-]{1,40}$' or id=any(ids) or coalesce(w->>'kind','') not in ('wall','door')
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
   ||case when w->>'kind'='door' then jsonb_build_object('secret',coalesce(w->'secret'='true'::jsonb,false)) else '{}'::jsonb end);
 end loop;
 return out_walls;
end $$;
commit;
