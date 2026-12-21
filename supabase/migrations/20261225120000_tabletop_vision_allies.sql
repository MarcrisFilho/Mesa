-- Visão do Tabletop, parte 2: no Escuro cada um enxerga um círculo pequeno em volta de si e
-- também o que a lanterna dos outros jogadores ilumina, se tiver linha de visão até lá.
-- Repete a conta de createView em src/lib/tabletop-vision.js (nearRadius e lanternas aliadas).
-- Só recria funções: nenhuma tabela, dado ou permissão muda.

-- Caminho livre entre dois pontos (pixels do mapa): paredes e portas fechadas bloqueiam.
create function private.vision_clear(v public.tabletop_scene_vision,ox float8,oy float8,px float8,py float8) returns boolean
 language sql stable set search_path='' as $$
 select not exists(select 1 from jsonb_array_elements(v.walls) w
  where not (w->>'kind'='door' and (w->>'id')=any(v.open_doors))
   and private.vision_crosses(ox,oy,px,py,(w->'a'->>0)::float8,(w->'a'->>1)::float8,(w->'b'->>0)::float8,(w->'b'->>1)::float8));
$$;

-- O ponto cai no feixe da lanterna deste marcador? Sem lanterna gravada vale a padrão: acesa, para leste.
create function private.vision_in_beam(p_token uuid,p_range float8,p_aperture float8,ox float8,oy float8,px float8,py float8) returns boolean
 language plpgsql stable security definer set search_path='' as $$
declare l public.tabletop_token_lights; far float8:=sqrt(power(px-ox,2)+power(py-oy,2)); turn float8;
begin
 select * into l from public.tabletop_token_lights where token_id=p_token;
 if (l.token_id is not null and not l.enabled) or far>p_range then return false; end if;
 if far<1e-6 or p_aperture>=360 then return true; end if;
 turn:=abs(degrees(atan2(py-oy,px-ox))-coalesce(l.direction,0)::float8);
 turn:=turn-360*floor(turn/360);
 return least(turn,360-turn)<=p_aperture/2.0;
end $$;

-- O marcador enxerga este ponto (pixels do mapa)? Quem chama decide posse e ocultação manual.
create or replace function private.vision_sees(p_token uuid,p_x float8,p_y float8) returns boolean
 language plpgsql stable security definer set search_path='' as $$
declare t public.tabletop_tokens; s public.tabletop_scenes; v public.tabletop_scene_vision;
 ox float8; oy float8; far float8; aperture float8;
begin
 select * into t from public.tabletop_tokens where id=p_token;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 if s.id is null or p_x is null or p_y is null or p_x<0 or p_y<0 or p_x>s.width or p_y>s.height then return false; end if;
 select * into v from public.tabletop_scene_vision where scene_id=s.id;
 if v.scene_id is null or v.mode='free' then return true; end if;
 if not private.vision_aligned(v,s) then return false; end if;
 ox:=t.x*s.width; oy:=t.y*s.height;
 if not private.vision_clear(v,ox,oy,p_x,p_y) then return false; end if;
 if v.mode<>'dark' then return true; end if;
 -- Em volta de si, com ou sem lanterna.
 if sqrt(power(p_x-ox,2)+power(p_y-oy,2))<=0.1*least(s.width,s.height) then return true; end if;
 far:=coalesce(v.range_px,round(0.45*greatest(s.width,s.height)));
 aperture:=coalesce(v.aperture,60);
 if private.vision_in_beam(t.id,far,aperture,ox,oy,p_x,p_y) then return true; end if;
 -- Lanterna de outro jogador, vista daqui e alcançando o ponto pelo lado dela.
 return exists(select 1 from public.tabletop_tokens a join public.campaign_characters c on c.id=a.campaign_character_id
  where a.scene_id=s.id and a.id<>t.id and a.visibility='campaign' and c.kind='player_character' and c.owner_id is not null
   and private.tabletop_token_uncovered(a.scene_id,a.x,a.y)
   and private.vision_in_beam(a.id,far,aperture,a.x::float8*s.width,a.y::float8*s.height,p_x,p_y)
   and private.vision_clear(v,a.x::float8*s.width,a.y::float8*s.height,p_x,p_y));
end $$;

-- Igual à versão anterior, com uma diferença: o jogador recebe a lanterna de todos os marcadores
-- de jogador visíveis na cena, não só as próprias.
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
 -- Livre não conta ao jogador que existem paredes prontas.
 if not gm and coalesce(v.mode,'free')='free' then return head; end if;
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

revoke all on function private.vision_clear(public.tabletop_scene_vision,float8,float8,float8,float8) from public,anon,authenticated;
revoke all on function private.vision_in_beam(uuid,float8,float8,float8,float8,float8,float8) from public,anon,authenticated;
