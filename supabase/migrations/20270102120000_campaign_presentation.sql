-- Modo presencial: a TV mostra só o que o mestre publicou. A projeção sai daqui com uma lista
-- explícita de campos; token oculto, área coberta, nota, parede de sala fechada e PV de inimigo
-- nunca entram nela. Só o mestre da campanha publica e lê; jogador e outra campanha são recusados.
-- Só cria objetos novos. Os gatilhos apenas somam 1 ao aviso, e só com uma sessão aberta.
-- Reversão: supabase/rollbacks/20270102120000_campaign_presentation.sql.
begin;
set local lock_timeout='5s';

create table public.campaign_presentations(
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 session_id uuid not null default gen_random_uuid(),
 active boolean not null default true,
 control integer not null default 1 check(control>0),
 scene_id uuid references public.tabletop_scenes(id) on delete set null,
 camera jsonb not null default '{"x":0.5,"y":0.5,"zoom":1}',
 live boolean not null default true,
 blackout boolean not null default false,
 hud jsonb not null default '{"style":"compact","pe":false,"san":false,"combat":true,"rolls":true,"off":[]}',
 -- Cena congelada: o que a TV mostra enquanto "Ao vivo" está desligado.
 frozen jsonb,
 published_at timestamptz,
 started_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '12 hours'
);
alter table public.campaign_presentations enable row level security;
revoke all on public.campaign_presentations from public,anon,authenticated;
create index campaign_presentations_scene on public.campaign_presentations(scene_id);

-- Campainha: a tela lê a projeção de novo quando `revision` sobe. `draft` conta mudanças que ainda
-- não foram para a TV. Nenhum dado da cena passa pelo Realtime.
create table public.campaign_presentation_signals(
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 revision bigint not null default 1,
 draft bigint not null default 0
);
alter table public.campaign_presentation_signals enable row level security;
revoke all on public.campaign_presentation_signals from public,anon,authenticated;
grant select on public.campaign_presentation_signals to authenticated;
create policy campaign_presentation_signals_read on public.campaign_presentation_signals for select to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id));

-- ---------------------------------------------------------------- projeção

-- Salas fechadas sem nenhum jogador no grupo delas. Sala dentro de outra oculta não é contada.
create function private.presentation_rooms(p_rooms jsonb,p_players jsonb) returns jsonb
 language sql stable set search_path='' as $$
 with r as (select x.n,x.value room from jsonb_array_elements(coalesce(p_rooms,'[]'::jsonb)) with ordinality x(value,n)),
 h as (select r.n,r.room->'points' points from r where (r.room->>'closed')::boolean
  and not exists(select 1 from r o,jsonb_array_elements(p_players) p where o.room->>'group'=r.room->>'group'
   and private.room_contains(o.room->'points',(p->>0)::float8,(p->>1)::float8))),
 inside as (select a.n i,b.n j from h a join h b on a.n<>b.n
  where not exists(select 1 from jsonb_array_elements(a.points) q
   where not private.room_contains(b.points,(q->>0)::float8,(q->>1)::float8)))
 select coalesce(jsonb_agg(h.points order by h.n),'[]'::jsonb) from h
 where not exists(select 1 from inside w where w.i=h.n
  and (w.j<h.n or not exists(select 1 from inside b where b.i=w.j and b.j=h.n)));
$$;

create function private.presentation_scene(p_scene uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare s public.tabletop_scenes; v public.tabletop_scene_vision; mode text; aligned boolean;
 players jsonb; rooms jsonb; out_scene jsonb;
begin
 select * into s from public.tabletop_scenes where id=p_scene;
 if s.id is null then return null; end if;
 select * into v from public.tabletop_scene_vision where scene_id=p_scene;
 mode:=coalesce(v.mode,'free');
 aligned:=v.scene_id is null or private.vision_aligned(v,s);
 -- Quem empresta os olhos para a TV: tokens de jogador que todos já podem ver.
 select coalesce(jsonb_agg(jsonb_build_array(t.x*s.width,t.y*s.height,t.id) order by t.id),'[]'::jsonb) into players
  from public.tabletop_tokens t join public.campaign_characters c on c.id=t.campaign_character_id
  where t.scene_id=s.id and t.visibility='campaign' and c.kind='player_character' and c.owner_id is not null
   and private.tabletop_token_uncovered(t.scene_id,t.x,t.y);
 rooms:=case when v.scene_id is null or not aligned then '[]'::jsonb else
  private.presentation_rooms(private.room_all(v.rooms,v.walls,v.open_doors,v.revealed_doors),players) end;
 out_scene:=jsonb_build_object('id',s.id,'name',s.name,'width',s.width,'height',s.height,'map',s.map_asset_id,'mode',mode,
  'fog',coalesce((select jsonb_agg(jsonb_build_object('x',a.value->'x','y',a.value->'y','width',a.value->'width','height',a.value->'height') order by a.key)
    from public.tabletop_scene_fog f cross join lateral jsonb_each(f.areas) a
    where f.scene_id=s.id and (a.value->>'hidden')::boolean),'[]'::jsonb),
  'environment',(select jsonb_build_object('period',e.period,'weather',e.weather,'level',e.level)
    from public.tabletop_scene_environment e where e.scene_id=s.id),
  'rooms',rooms);
 -- Na dúvida, cobre: paredes de outro mapa ou ninguém para enxergar.
 if mode<>'free' and (not aligned or jsonb_array_length(players)=0) then
  return out_scene||jsonb_build_object('covered',case when aligned then 'no-token' else 'map' end,'tokens','[]'::jsonb);
 end if;
 if mode<>'free' then
  out_scene:=out_scene||jsonb_build_object(
   'range',coalesce(v.range_px,round(0.45*greatest(s.width,s.height))),'aperture',coalesce(v.aperture,60),
   -- Barreiras sem id, sem tipo e sem dizer o que é porta. O miolo das salas ocultas fica de fora.
   'walls',coalesce((select jsonb_agg((w->'a')||(w->'b') order by n) from jsonb_array_elements(v.walls) with ordinality e(w,n)
     where not (w->>'kind'='door' and (w->>'id')=any(v.open_doors))
      and not exists(select 1 from jsonb_array_elements(rooms) r,
       lateral (select ((w->'a'->>0)::float8+(w->'b'->>0)::float8)/2 x,((w->'a'->>1)::float8+(w->'b'->>1)::float8)/2 y) m
       where private.room_contains(r,m.x,m.y) and private.room_edge_distance(r,m.x,m.y)>1.5
        and private.room_contains(r,(w->'a'->>0)::float8,(w->'a'->>1)::float8)
        and private.room_contains(r,(w->'b'->>0)::float8,(w->'b'->>1)::float8))),'[]'::jsonb),
   'lights',coalesce((select jsonb_object_agg(l.token_id,jsonb_build_object('enabled',l.enabled,'direction',l.direction))
     from public.tabletop_token_lights l where l.token_id in (select (p->>2)::uuid from jsonb_array_elements(players) p)),'{}'::jsonb));
 end if;
 return out_scene||jsonb_build_object('tokens',coalesce((
  select jsonb_agg(jsonb_build_object('id',t.id,'x',t.x,'y',t.y,'size',t.size,'rotation',t.rotation,'flipped',t.flipped,
    'player',k.player,'person',t.narrative_npc_id is not null,
    'label',case when t.name_visible then t.display_name end,
    'state',case when t.campaign_character_id is not null and t.automatic_down then 'down' else t.visual_state end,
    'file',coalesce(t.manual_variant_image_key,case when t.manual_image_asset_id is null then t.variant_image_key end),
    'image',coalesce(t.manual_image_asset_id,case when (t.campaign_character_id is not null and t.automatic_down)
      or exists(select 1 from public.tabletop_team_status m where m.link_id=t.campaign_character_id)
     then coalesce(t.automatic_image_asset_id,t.image_asset_id) else coalesce(t.image_asset_id,t.automatic_image_asset_id) end))
   order by t.layer,t.id)
  from public.tabletop_tokens t
  cross join lateral (select exists(select 1 from jsonb_array_elements(players) p where p->>2=t.id::text) player) k
  where t.scene_id=s.id and t.visibility='campaign' and private.tabletop_token_uncovered(t.scene_id,t.x,t.y)
   and (k.player or (
    not exists(select 1 from jsonb_array_elements(rooms) r where private.room_contains(r,t.x::float8*s.width,t.y::float8*s.height))
    and (mode='free' or exists(select 1 from jsonb_array_elements(players) p
     where private.vision_sees((p->>2)::uuid,t.x::float8*s.width,t.y::float8*s.height)))))),'[]'::jsonb));
end $$;

create function private.presentation_hud(p_campaign uuid,p_hud jsonb) returns jsonb
 language sql stable security definer set search_path='' as $$
 select case when p_hud->>'style'='none' then '[]'::jsonb else coalesce(jsonb_agg(
  jsonb_build_object('id',t.link_id,'name',t.name,'portrait',t.portrait_asset_id,
   'pv',jsonb_build_array(t.pv_current,t.pv_max))
  ||case when (p_hud->>'pe')::boolean then jsonb_build_object('pe',jsonb_build_array(t.pe_current,t.pe_max)) else '{}'::jsonb end
  ||case when (p_hud->>'san')::boolean then jsonb_build_object('san',jsonb_build_array(t.san_current,t.san_max)) else '{}'::jsonb end
  order by t.name,t.link_id),'[]'::jsonb) end
 from public.tabletop_team_status t where t.campaign_id=p_campaign and not p_hud->'off' ? t.link_id::text;
$$;

-- Ordem de iniciativa só com quem os jogadores já podem conhecer, e só nome e se é a vez.
create function private.presentation_combat(p_campaign uuid) returns jsonb
 language sql stable security definer set search_path='' as $$
 with e as (select * from public.campaign_encounters where campaign_id=p_campaign and combat_v2 and status='active' limit 1),
 o as (select p.*,row_number() over(order by p.turn_order,p.created_at,p.id)-1 pos
  from public.encounter_participants p join e on e.id=p.encounter_id where p.turn_order is not null)
 select jsonb_build_object('round',greatest(e.round_number,1),'order',coalesce((select jsonb_agg(jsonb_build_object(
   'name',coalesce(c.card->>'name',t.name),'player',o.kind='player_character','turn',o.pos=e.turn_index) order by o.pos)
  from o left join public.encounter_player_cards c on c.participant_id=o.id
  left join public.tabletop_team_status t on t.link_id=o.campaign_character_id
  where o.visibility='campaign' and o.campaign_character_id is not null
   and case when o.kind='player_character' then t.link_id is not null else c.participant_id is not null end),'[]'::jsonb))
 from e;
$$;

create function private.presentation_roll(p_campaign uuid) returns jsonb
 language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',r.id,'who',(select coalesce(max(t.name),'') from public.tabletop_team_status t
   where t.link_id=r.campaign_character_id),'name',r.result->>'name','total',r.result->'total')
 from public.dice_rolls r where r.campaign_id=p_campaign and r.visibility='campaign' and r.created_at>now()-interval '15 seconds'
 order by r.created_at desc,r.id desc limit 1;
$$;

-- ---------------------------------------------------------------- avisos

create function private.presentation_ring(p_campaign uuid) returns void
 language sql security definer set search_path='' as $$
 update public.campaign_presentation_signals s set revision=s.revision+1 from public.campaign_presentations p
  where s.campaign_id=p_campaign and p.campaign_id=p_campaign and p.active and p.expires_at>now();
$$;
-- Mudança na cena do ar: toca a TV se estiver ao vivo; senão, só marca que há algo por publicar.
create function private.presentation_scene_ring(p_scene uuid) returns void
 language sql security definer set search_path='' as $$
 update public.campaign_presentation_signals s set
   revision=s.revision+case when p.live then 1 else 0 end,draft=s.draft+case when p.live then 0 else 1 end
  from public.campaign_presentations p
  where p.scene_id=p_scene and s.campaign_id=p.campaign_id and p.active and p.expires_at>now();
$$;

create function private.presentation_token_changed() returns trigger
 language plpgsql security definer set search_path='' as $$
declare before boolean:=false; after boolean:=false;
begin
 -- Token oculto não toca a campainha: nem a existência dele chega à TV.
 if tg_op<>'INSERT' then before:=old.visibility='campaign' and private.tabletop_token_uncovered(old.scene_id,old.x,old.y); end if;
 if tg_op<>'DELETE' then after:=new.visibility='campaign' and private.tabletop_token_uncovered(new.scene_id,new.x,new.y); end if;
 if after then perform private.presentation_scene_ring(new.scene_id); end if;
 if before and (not after or old.scene_id<>new.scene_id) then perform private.presentation_scene_ring(old.scene_id); end if;
 return null;
end $$;
create function private.presentation_part_changed() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform private.presentation_scene_ring(case when tg_op='DELETE' then old.scene_id else new.scene_id end);
 return null;
end $$;
create function private.presentation_light_changed() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform private.presentation_scene_ring(t.scene_id) from public.tabletop_tokens t
  where t.id=new.token_id and t.visibility='campaign';
 return null;
end $$;
create function private.presentation_scene_changed() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 -- Cena apagada: a TV volta para a espera, mesmo congelada. Roda antes, enquanto o vínculo existe.
 if tg_op='DELETE' then
  update public.campaign_presentation_signals s set revision=s.revision+1 from public.campaign_presentations p
   where p.scene_id=old.id and s.campaign_id=p.campaign_id and p.active;
  update public.campaign_presentations set scene_id=null,frozen=null,control=control+1 where scene_id=old.id;
  return old;
 end if;
 perform private.presentation_scene_ring(new.id);
 return null;
end $$;
create function private.presentation_campaign_changed() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform private.presentation_ring(case when tg_op='DELETE' then old.campaign_id else new.campaign_id end);
 return null;
end $$;

create trigger zz_presentation_token_insert after insert or delete on public.tabletop_tokens
 for each row execute function private.presentation_token_changed();
create trigger zz_presentation_token_update after update on public.tabletop_tokens
 for each row when(old.* is distinct from new.*) execute function private.presentation_token_changed();
create trigger zz_presentation_fog after insert or update or delete on public.tabletop_scene_fog
 for each row execute function private.presentation_part_changed();
create trigger zz_presentation_vision after insert or update on public.tabletop_scene_vision
 for each row execute function private.presentation_part_changed();
create trigger zz_presentation_environment after insert or update or delete on public.tabletop_scene_environment
 for each row execute function private.presentation_part_changed();
create trigger zz_presentation_light after insert or update on public.tabletop_token_lights
 for each row execute function private.presentation_light_changed();
create trigger zz_presentation_scene_update after update of name,map_asset_id,width,height on public.tabletop_scenes
 for each row when((old.name,old.map_asset_id,old.width,old.height) is distinct from (new.name,new.map_asset_id,new.width,new.height))
 execute function private.presentation_scene_changed();
create trigger zz_presentation_scene_delete before delete on public.tabletop_scenes
 for each row execute function private.presentation_scene_changed();
create trigger zz_presentation_team after insert or delete on public.tabletop_team_status
 for each row execute function private.presentation_campaign_changed();
create trigger zz_presentation_team_update after update on public.tabletop_team_status for each row
 when((old.name,old.portrait_asset_id,old.pv_current,old.pv_max,old.pe_current,old.pe_max,old.san_current,old.san_max)
  is distinct from (new.name,new.portrait_asset_id,new.pv_current,new.pv_max,new.pe_current,new.pe_max,new.san_current,new.san_max))
 execute function private.presentation_campaign_changed();
create trigger zz_presentation_encounter after update of turn_index,round_number,status on public.campaign_encounters
 for each row when((old.turn_index,old.round_number,old.status) is distinct from (new.turn_index,new.round_number,new.status))
 execute function private.presentation_campaign_changed();
create trigger zz_presentation_encounter_state after insert or update on public.encounter_live_state
 for each row execute function private.presentation_campaign_changed();
create trigger zz_presentation_roll after insert on public.dice_rolls
 for each row when(new.campaign_id is not null and new.visibility='campaign') execute function private.presentation_campaign_changed();

-- ---------------------------------------------------------------- comandos do mestre

create function private.presentation_master(p_campaign uuid) returns void
 language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.account_ready() or not coalesce(private.is_campaign_master(p_campaign),false)
 then raise exception 'Só o mestre da campanha controla a TV' using errcode='42501'; end if;
end $$;

create function private.presentation_camera(p jsonb) returns jsonb
 language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'x') is distinct from 'number'
  or jsonb_typeof(p->'y') is distinct from 'number' or jsonb_typeof(p->'zoom') is distinct from 'number'
 then raise exception 'Enquadramento inválido' using errcode='22023'; end if;
 return jsonb_build_object('x',round(greatest(0,least(1,(p->>'x')::numeric)),4),'y',round(greatest(0,least(1,(p->>'y')::numeric)),4),
  'zoom',round(greatest(1,least(8,(p->>'zoom')::numeric)),3));
end $$;

create function private.presentation_hud_config(p jsonb) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare k text;
begin
 if jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'style','') not in ('none','compact','full')
  or jsonb_typeof(p->'off') is distinct from 'array' or jsonb_array_length(p->'off')>50
  or exists(select 1 from jsonb_array_elements(p->'off') x where jsonb_typeof(x)<>'string' or length(x#>>'{}')>40)
 then raise exception 'HUD inválido' using errcode='22023'; end if;
 foreach k in array array['pe','san','combat','rolls'] loop
  if jsonb_typeof(p->k) is distinct from 'boolean' then raise exception 'HUD inválido' using errcode='22023'; end if;
 end loop;
 return jsonb_build_object('style',p->'style','pe',p->'pe','san',p->'san','combat',p->'combat','rolls',p->'rolls','off',p->'off');
end $$;

-- Trava a linha e confere a revisão que a janela do mestre leu.
create function private.presentation_open(p_campaign uuid,p_control integer) returns public.campaign_presentations
 language plpgsql security definer set search_path='' as $$
declare p public.campaign_presentations;
begin
 perform private.presentation_master(p_campaign);
 select * into p from public.campaign_presentations where campaign_id=p_campaign for update;
 if p.campaign_id is null or not p.active or p.expires_at<=now()
 then raise exception 'A sessão presencial terminou' using errcode='P0002'; end if;
 if p.control is distinct from p_control
 then raise exception 'A TV mudou em outra janela' using errcode='40001'; end if;
 return p;
end $$;

create function public.read_presentation_control(p_campaign uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare p public.campaign_presentations; n bigint;
begin
 perform private.presentation_master(p_campaign);
 select * into p from public.campaign_presentations where campaign_id=p_campaign;
 if p.campaign_id is null or not p.active or p.expires_at<=now() then return jsonb_build_object('active',false); end if;
 select s.revision into n from public.campaign_presentation_signals s where s.campaign_id=p_campaign;
 return jsonb_build_object('active',true,'session',p.session_id,'control',p.control,'revision',n,'scene_id',p.scene_id,
  'camera',p.camera,'live',p.live,'blackout',p.blackout,'hud',p.hud,'published_at',p.published_at,'expires_at',p.expires_at,
  'pending',not p.live and p.scene_id is not null and p.frozen is distinct from private.presentation_scene(p.scene_id));
end $$;

create function public.start_presentation(p_campaign uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
begin
 perform private.presentation_master(p_campaign);
 if not exists(select 1 from public.campaigns where id=p_campaign and status<>'archived')
 then raise exception 'Campanha arquivada' using errcode='42501'; end if;
 -- Já aberta (outra janela do mestre): entra na mesma. HUD escolhido antes é lembrado.
 insert into public.campaign_presentations as p(campaign_id) values(p_campaign)
 on conflict(campaign_id) do update set session_id=gen_random_uuid(),active=true,control=p.control+1,scene_id=null,frozen=null,
  camera='{"x":0.5,"y":0.5,"zoom":1}',live=true,blackout=false,published_at=null,started_at=now(),expires_at=now()+interval '12 hours'
  where not p.active or p.expires_at<=now();
 insert into public.campaign_presentation_signals as s(campaign_id) values(p_campaign)
 on conflict(campaign_id) do update set revision=s.revision+1;
 return public.read_presentation_control(p_campaign);
end $$;

-- Troca cena, enquadramento e tudo que depende da cena de uma vez só.
create function public.publish_presentation(p_campaign uuid,p_control integer,p_scene uuid,p_camera jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare p public.campaign_presentations;
begin
 p:=private.presentation_open(p_campaign,p_control);
 if not exists(select 1 from public.tabletop_scenes where id=p_scene and campaign_id=p_campaign)
 then raise exception 'Cena indisponível' using errcode='42501'; end if;
 update public.campaign_presentations set scene_id=p_scene,camera=private.presentation_camera(p_camera),blackout=false,
  frozen=case when live then null else private.presentation_scene(p_scene) end,
  control=control+1,published_at=now(),expires_at=now()+interval '12 hours' where campaign_id=p_campaign;
 perform private.presentation_ring(p_campaign);
 return public.read_presentation_control(p_campaign);
end $$;

-- p_patch aceita camera, live, blackout e hud. Qualquer outra chave é recusada.
create function public.set_presentation(p_campaign uuid,p_control integer,p_patch jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare p public.campaign_presentations;
begin
 p:=private.presentation_open(p_campaign,p_control);
 if jsonb_typeof(p_patch) is distinct from 'object' or p_patch-array['camera','live','blackout','hud']<>'{}'::jsonb
  or (p_patch ? 'live' and jsonb_typeof(p_patch->'live')<>'boolean')
  or (p_patch ? 'blackout' and jsonb_typeof(p_patch->'blackout')<>'boolean')
 then raise exception 'Comando inválido' using errcode='22023'; end if;
 update public.campaign_presentations set
  camera=case when p_patch ? 'camera' then private.presentation_camera(p_patch->'camera') else camera end,
  blackout=case when p_patch ? 'blackout' then (p_patch->>'blackout')::boolean else blackout end,
  hud=case when p_patch ? 'hud' then private.presentation_hud_config(p_patch->'hud') else hud end,
  live=case when p_patch ? 'live' then (p_patch->>'live')::boolean else live end,
  frozen=case when not p_patch ? 'live' or (p_patch->>'live')::boolean=live then frozen
   when (p_patch->>'live')::boolean then null else private.presentation_scene(scene_id) end,
  control=control+1,expires_at=now()+interval '12 hours' where campaign_id=p_campaign;
 perform private.presentation_ring(p_campaign);
 return public.read_presentation_control(p_campaign);
end $$;

-- Encerrar vale de qualquer janela, sem revisão: é o botão de segurança.
create function public.end_presentation(p_campaign uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
begin
 perform private.presentation_master(p_campaign);
 update public.campaign_presentations set active=false,scene_id=null,frozen=null,control=control+1 where campaign_id=p_campaign;
 update public.campaign_presentation_signals set revision=revision+1 where campaign_id=p_campaign;
 return jsonb_build_object('active',false);
end $$;

-- O que a TV recebe. Uma leitura só: cena, tokens, névoa, câmera e HUD são do mesmo instante.
create function public.read_presentation(p_campaign uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare p public.campaign_presentations; n bigint; head jsonb;
begin
 perform private.presentation_master(p_campaign);
 select * into p from public.campaign_presentations where campaign_id=p_campaign;
 select s.revision into n from public.campaign_presentation_signals s where s.campaign_id=p_campaign;
 if p.campaign_id is null or not p.active or p.expires_at<=now()
 then return jsonb_build_object('active',false,'revision',coalesce(n,0)); end if;
 head:=jsonb_build_object('active',true,'session',p.session_id,'revision',n,'expires_at',p.expires_at,'blackout',p.blackout);
 -- Tela preta é preta também na rede.
 if p.blackout or p.scene_id is null then return head; end if;
 return head||jsonb_build_object('camera',p.camera,'scene',case when p.live then private.presentation_scene(p.scene_id) else p.frozen end,
  'style',p.hud->'style','hud',private.presentation_hud(p_campaign,p.hud),
  'combat',case when (p.hud->>'combat')::boolean then private.presentation_combat(p_campaign) end,
  'roll',case when (p.hud->>'rolls')::boolean then private.presentation_roll(p_campaign) end);
end $$;

-- Prévia de uma cena ainda não publicada, pela mesma projeção da TV.
create function public.preview_presentation(p_campaign uuid,p_scene uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 perform private.presentation_master(p_campaign);
 if not exists(select 1 from public.tabletop_scenes where id=p_scene and campaign_id=p_campaign)
 then raise exception 'Cena indisponível' using errcode='42501'; end if;
 return private.presentation_scene(p_scene);
end $$;

do $$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and p.proname like 'presentation\_%') or (n.nspname='public' and p.proname in
   ('read_presentation_control','start_presentation','publish_presentation','set_presentation','end_presentation','read_presentation','preview_presentation'))
 loop execute format('revoke all on function %s from public,anon,authenticated',f); end loop;
end $$;
grant execute on function public.read_presentation_control(uuid),public.start_presentation(uuid),
 public.publish_presentation(uuid,integer,uuid,jsonb),public.set_presentation(uuid,integer,jsonb),
 public.end_presentation(uuid),public.read_presentation(uuid),public.preview_presentation(uuid,uuid) to authenticated;

alter publication supabase_realtime add table public.campaign_presentation_signals;
commit;
