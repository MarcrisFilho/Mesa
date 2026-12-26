-- Portas das salas no modo Livre. Antes o jogador em Livre não recebia porta nenhuma: o prédio
-- fechado virava um bloco preto sem o botão da entrada, e não havia como pedir para abrir. Agora,
-- em Livre com salas, o jogador recebe as portas que ficam na borda de alguma sala (não as soltas,
-- que em Livre não fecham nada) e pode pedir para abrir uma delas quando está ao alcance e a porta
-- não fica dentro de uma sala fechada onde ele não está. Claro e Escuro não mudam.
-- Depende de 20261230120000_tabletop_room_groups. Reversão: supabase/rollbacks/20270101120000_tabletop_room_doors_free.sql.
begin;
set local lock_timeout='5s';

-- Ids das portas que fecham alguma sala: as anotadas nas salas novas e as das salas antigas (campo room).
create function private.room_door_ids(p_rooms jsonb,p_walls jsonb) returns text[]
 language sql immutable set search_path='' as $$
 select coalesce(array_agg(distinct d),'{}'::text[]) from (
  select jsonb_array_elements_text(r->'doors') d from jsonb_array_elements(coalesce(p_rooms,'[]'::jsonb)) r
  union all
  select w->>'id' from jsonb_array_elements(coalesce(p_walls,'[]'::jsonb)) w where w->>'kind'='door' and w ? 'room'
 ) x;
$$;

-- A porta fica no miolo de uma sala fechada (fora da borda) e o token não está no grupo dela.
create function private.room_door_hidden(p_rooms jsonb,p_walls jsonb,p_open text[],p_revealed text[],p_door jsonb,ox float8,oy float8) returns boolean
 language sql stable set search_path='' as $$
 with r as (select x.value room from jsonb_array_elements(private.room_all(p_rooms,p_walls,p_open,p_revealed)) x),
 m as (select ((p_door->'a'->>0)::float8+(p_door->'b'->>0)::float8)/2 x,((p_door->'a'->>1)::float8+(p_door->'b'->>1)::float8)/2 y)
 select exists(select 1 from r a,m where (a.room->>'closed')::boolean
  and private.room_contains(a.room->'points',m.x,m.y) and private.room_edge_distance(a.room->'points',m.x,m.y)>1.5
  and not exists(select 1 from r o where o.room->>'group'=a.room->>'group' and private.room_contains(o.room->'points',ox,oy)));
$$;

create or replace function public.read_tabletop_vision(p_scene uuid,p_known integer default null) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare s public.tabletop_scenes; v public.tabletop_scene_vision; gm boolean; signal bigint; head jsonb;
begin
 if not private.account_ready() or not coalesce(private.can_view_tabletop_scene(p_scene),false) then
  raise exception 'Cena indisponível' using errcode='42501'; end if;
 select * into s from public.tabletop_scenes where id=p_scene;
 gm:=coalesce(private.is_campaign_master(s.campaign_id),false);
 select * into v from public.tabletop_scene_vision where scene_id=p_scene;
 select g.revision into signal from public.tabletop_vision_signals g where g.scene_id=p_scene and g.master=gm;
 head:=jsonb_build_object('scene_id',p_scene,'mode',coalesce(v.mode,'free'),'signal',coalesce(signal,0),'width',s.width,'height',s.height);
 -- Livre não conta ao jogador que existem paredes prontas. Com salas, manda só as portas delas.
 if not gm and coalesce(v.mode,'free')='free' then
  if v.scene_id is null or cardinality(private.room_door_ids(v.rooms,v.walls))=0 or not private.vision_aligned(v,s) then return head; end if;
  return head||jsonb_build_object('revision',coalesce(v.revision,0),'aligned',true,
   'reach',coalesce(v.reach_px,round(0.25*greatest(s.width,s.height))),
   'doors',coalesce((select jsonb_agg(jsonb_build_object('id',w->>'id','line',(w->'a')||(w->'b'),'open',(w->>'id')=any(v.open_doors)))
     from jsonb_array_elements(v.walls) w where w->>'kind'='door' and (w->>'id')=any(private.room_door_ids(v.rooms,v.walls))
      and (not coalesce((w->>'secret')::boolean,false) or (w->>'id')=any(v.revealed_doors))),'[]'::jsonb),
   'asked',coalesce((select jsonb_agg(r.door_id) from public.tabletop_door_requests r
     where r.scene_id=p_scene and r.actor_id=auth.uid() and r.state='pending' and r.created_at>now()-interval '10 minutes'),'[]'::jsonb));
 end if;
 head:=head||jsonb_build_object('revision',coalesce(v.revision,0),'aligned',v.scene_id is null or private.vision_aligned(v,s),
  'range',coalesce(v.range_px,round(0.45*greatest(s.width,s.height))),'aperture',coalesce(v.aperture,60),
  'reach',coalesce(v.reach_px,round(0.25*greatest(s.width,s.height))),'signals',coalesce(v.signals,true));
 if gm then
  return head||case when p_known=coalesce(v.revision,0) then '{}'::jsonb else jsonb_build_object('walls',coalesce(v.walls,'[]'::jsonb)) end
   ||jsonb_build_object('open',to_jsonb(coalesce(v.open_doors,'{}'::text[])),
   'revealed',to_jsonb(coalesce(v.revealed_doors,'{}'::text[])),
   'lights',coalesce((select jsonb_object_agg(l.token_id,jsonb_build_object('enabled',l.enabled,'direction',l.direction))
     from public.tabletop_token_lights l join public.tabletop_tokens t on t.id=l.token_id where t.scene_id=p_scene),'{}'::jsonb),
   'requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'door',r.door_id,'name',t.display_name) order by r.created_at)
     from public.tabletop_door_requests r join public.tabletop_tokens t on t.id=r.token_id
     where r.scene_id=p_scene and r.state='pending' and r.created_at>now()-interval '10 minutes'),'[]'::jsonb));
 end if;
 if not private.vision_aligned(v,s) then return head; end if;
 return head||jsonb_build_object(
  'walls',coalesce((select jsonb_agg((w->'a')||(w->'b')) from jsonb_array_elements(v.walls) w
    where w->>'kind'='wall' or ((w->>'secret')::boolean and not (w->>'id')=any(v.revealed_doors) and not (w->>'id')=any(v.open_doors))),'[]'::jsonb),
  'doors',coalesce((select jsonb_agg(jsonb_build_object('id',w->>'id','line',(w->'a')||(w->'b'),'open',(w->>'id')=any(v.open_doors)))
    from jsonb_array_elements(v.walls) w where w->>'kind'='door' and (not (w->>'secret')::boolean or (w->>'id')=any(v.revealed_doors))),'[]'::jsonb),
  'lights',coalesce((select jsonb_object_agg(l.token_id,jsonb_build_object('enabled',l.enabled,'direction',l.direction))
    from public.tabletop_token_lights l join public.tabletop_tokens t on t.id=l.token_id
    join public.campaign_characters c on c.id=t.campaign_character_id
    where t.scene_id=p_scene and (c.owner_id=auth.uid() or (c.owner_id is not null and c.kind='player_character'
     and t.visibility='campaign' and private.tabletop_token_uncovered(t.scene_id,t.x,t.y)))),'{}'::jsonb),
  'asked',coalesce((select jsonb_agg(r.door_id) from public.tabletop_door_requests r
    where r.scene_id=p_scene and r.actor_id=auth.uid() and r.state='pending' and r.created_at>now()-interval '10 minutes'),'[]'::jsonb));
end $$;

create or replace function public.request_tabletop_door(p_token uuid,p_door text,p_action uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare t public.tabletop_tokens; s public.tabletop_scenes; v public.tabletop_scene_vision; door jsonb; prior public.tabletop_door_requests;
begin
 select * into t from public.tabletop_tokens where id=p_token;
 if t.id is null or not private.account_ready() or not private.vision_controls(p_token) then
  raise exception 'Porta indisponível' using errcode='42501'; end if;
 select * into s from public.tabletop_scenes where id=t.scene_id for update;
 select * into v from public.tabletop_scene_vision where scene_id=s.id;
 select * into prior from public.tabletop_door_requests where id=p_action;
 if prior.id is not null and prior.actor_id=auth.uid() then return jsonb_build_object('state',prior.state,'repeated',true); end if;
 door:=private.vision_door(v,p_door);
 if door is null or not private.vision_aligned(v,s)
  or ((door->>'secret')::boolean and not p_door=any(v.revealed_doors))
  or private.vision_distance(t.x::float8*s.width,t.y::float8*s.height,(door->'a'->>0)::float8,(door->'a'->>1)::float8,
    (door->'b'->>0)::float8,(door->'b'->>1)::float8)>v.reach_px
  or (coalesce(v.mode,'free')='free' and (not p_door=any(private.room_door_ids(v.rooms,v.walls))
   or private.room_door_hidden(v.rooms,v.walls,v.open_doors,v.revealed_doors,door,t.x::float8*s.width,t.y::float8*s.height)))
  or (coalesce(v.mode,'free')<>'free' and not private.vision_sees_door(p_token,door)) then
  raise exception 'Porta indisponível' using errcode='42501'; end if;
 if p_door=any(v.open_doors) then return jsonb_build_object('state','accepted','repeated',true); end if;
 delete from public.tabletop_door_requests r where r.scene_id=s.id and (r.created_at<now()-interval '1 day'
  or r.state='pending' and r.created_at<now()-interval '10 minutes');
 if exists(select 1 from public.tabletop_door_requests r where r.scene_id=s.id and r.door_id=p_door and r.actor_id=auth.uid() and r.state='pending') then
  return jsonb_build_object('state','pending','repeated',true); end if;
 if not private.vision_once(p_action,'door',interval '2 seconds') then return jsonb_build_object('state','pending','repeated',true); end if;
 insert into public.tabletop_door_requests(id,scene_id,door_id,token_id,actor_id) values(p_action,s.id,p_door,p_token,auth.uid());
 perform private.vision_bump(s.id,false);
 return jsonb_build_object('state','pending');
end $$;

revoke all on function private.room_door_ids(jsonb,jsonb),
 private.room_door_hidden(jsonb,jsonb,text[],text[],jsonb,float8,float8) from public,anon,authenticated;

commit;
