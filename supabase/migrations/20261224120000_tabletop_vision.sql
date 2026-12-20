-- Visão e iluminação do Tabletop: paredes, portas, lanternas, sinais e ruídos.
-- Só acrescenta tabelas, funções e um gatilho em tabletop_scenes. Cena sem linha aqui é Livre.
-- Publique antes do frontend. Reversão: supabase/rollbacks/20261224120000_tabletop_vision.sql.
--
-- Nenhuma tabela com paredes tem leitura direta. O jogador lê por read_tabletop_vision, que
-- troca porta secreta por parede comum. O Realtime leva só um número de revisão por cena e os
-- avisos já endereçados a cada pessoa.
begin;
set local lock_timeout='5s';

create table public.tabletop_scene_vision (
 scene_id uuid primary key references public.tabletop_scenes(id) on delete cascade,
 mode text not null default 'free' check(mode in ('free','clear','dark')),
 revision integer not null default 0 check(revision>=0),
 width integer not null,
 height integer not null,
 map_asset_id uuid,
 range_px integer not null check(range_px between 20 and 12000),
 aperture integer not null default 60 check(aperture between 10 and 360),
 reach_px integer not null check(reach_px between 10 and 12000),
 signals boolean not null default true,
 walls jsonb not null default '[]' check(jsonb_typeof(walls)='array'),
 open_doors text[] not null default '{}',
 revealed_doors text[] not null default '{}'
);
-- Histórico para restaurar. Só publicação entra aqui; abrir porta e trocar modo não.
create table public.tabletop_vision_revisions (
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 revision integer not null,
 settings jsonb not null,
 walls jsonb not null,
 author_id uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 primary key(scene_id,revision)
);
create index tabletop_vision_revisions_author_idx on public.tabletop_vision_revisions(author_id);
create table public.tabletop_token_lights (
 token_id uuid primary key references public.tabletop_tokens(id) on delete cascade,
 enabled boolean not null default true,
 direction numeric(4,1) not null default 0 check(direction>=0 and direction<360)
);
create table public.tabletop_door_requests (
 id uuid primary key,
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 door_id text not null,
 token_id uuid not null references public.tabletop_tokens(id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','accepted','denied')),
 created_at timestamptz not null default now()
);
create unique index tabletop_door_request_pending on public.tabletop_door_requests(scene_id,door_id,actor_id) where state='pending';
create index tabletop_door_requests_token_idx on public.tabletop_door_requests(token_id);
create index tabletop_door_requests_actor_idx on public.tabletop_door_requests(actor_id);
-- Campainha: avisa que algo mudou, sem dizer o quê. Mestre e jogadores têm contagens separadas.
create table public.tabletop_vision_signals (
 id uuid primary key default gen_random_uuid(),
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 master boolean not null,
 revision bigint not null default 1,
 unique(scene_id,master)
);
-- Sinal, ruído e resposta de porta: uma linha por destinatário, apagada em seguida.
create table public.tabletop_vision_notices (
 id uuid primary key default gen_random_uuid(),
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('signal','noise','door')),
 payload jsonb not null,
 created_at timestamptz not null default now()
);
create index tabletop_vision_notices_scene_idx on public.tabletop_vision_notices(scene_id,created_at);
create index tabletop_vision_notices_recipient_idx on public.tabletop_vision_notices(recipient_id);
-- Ações já executadas, para o reenvio não repetir o efeito.
create table private.tabletop_vision_actions (
 id uuid primary key,
 actor_id uuid not null references auth.users(id) on delete cascade,
 kind text not null,
 created_at timestamptz not null default now()
);
create index tabletop_vision_actions_actor_idx on private.tabletop_vision_actions(actor_id,created_at);

do $$ declare t text;begin
 foreach t in array array['tabletop_scene_vision','tabletop_vision_revisions','tabletop_token_lights',
  'tabletop_door_requests','tabletop_vision_signals','tabletop_vision_notices'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;
revoke all on private.tabletop_vision_actions from public,anon,authenticated;
grant select on public.tabletop_vision_signals,public.tabletop_vision_notices to authenticated;
create policy tabletop_vision_signals_read on public.tabletop_vision_signals for select to authenticated using(
 private.can_view_tabletop_scene(scene_id) and master=exists(
  select 1 from public.tabletop_scenes s where s.id=scene_id and private.is_campaign_master(s.campaign_id)));
create policy tabletop_vision_notices_read on public.tabletop_vision_notices for select to authenticated using(
 recipient_id=(select auth.uid()) and private.can_view_tabletop_scene(scene_id));
alter publication supabase_realtime add table public.tabletop_vision_signals,public.tabletop_vision_notices;

-- ---------------------------------------------------------------- apoio
create function private.vision_bump(p_scene uuid,p_players boolean) returns void
 language sql security definer set search_path='' as $$
 insert into public.tabletop_vision_signals as s(scene_id,master)
  select p_scene,m from unnest(case when p_players then array[true,false] else array[true] end) m
 on conflict(scene_id,master) do update set revision=s.revision+1;
$$;

-- Trava a cena e confirma que quem chama é o mestre dela.
create function private.vision_master(p_scene uuid) returns public.tabletop_scenes
 language plpgsql security definer set search_path='' as $$
declare s public.tabletop_scenes;
begin
 select * into s from public.tabletop_scenes where id=p_scene for update;
 if s.id is null or not private.account_ready() or not coalesce(private.is_campaign_master(s.campaign_id),false) then
  raise exception 'Cena indisponível' using errcode='42501'; end if;
 return s;
end $$;

create function private.vision_ensure(s public.tabletop_scenes) returns public.tabletop_scene_vision
 language plpgsql security definer set search_path='' as $$
declare v public.tabletop_scene_vision;
begin
 insert into public.tabletop_scene_vision(scene_id,width,height,map_asset_id,range_px,reach_px)
  values(s.id,s.width,s.height,s.map_asset_id,round(0.45*greatest(s.width,s.height)),round(0.25*greatest(s.width,s.height)))
  on conflict(scene_id) do nothing;
 select * into v from public.tabletop_scene_vision where scene_id=s.id for update;
 return v;
end $$;

-- Mapa trocado depois da publicação: as paredes podem não bater mais com a arte.
create function private.vision_aligned(v public.tabletop_scene_vision,s public.tabletop_scenes) returns boolean
 language sql immutable set search_path='' as $$
 select v.walls='[]'::jsonb or (v.width=s.width and v.height=s.height and v.map_asset_id is not distinct from s.map_asset_id);
$$;

-- Reenvio: devolve falso se a ação já foi feita por esta pessoa.
create function private.vision_once(p_action uuid,p_kind text,p_gap interval) returns boolean
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if p_action is null or actor is null then raise exception 'Ação inválida' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mesa.vision:'||actor::text,0));
 delete from private.tabletop_vision_actions where actor_id=actor and created_at<now()-interval '1 day';
 if exists(select 1 from private.tabletop_vision_actions where id=p_action and actor_id=actor and kind=p_kind) then return false; end if;
 if exists(select 1 from private.tabletop_vision_actions where actor_id=actor and kind=p_kind and created_at>clock_timestamp()-p_gap) then
  raise exception 'Espere um instante antes de repetir' using errcode='54000'; end if;
 insert into private.tabletop_vision_actions(id,actor_id,kind,created_at) values(p_action,actor,p_kind,clock_timestamp());
 return true;
end $$;

-- O próprio marcador, visível para o grupo, numa cena que a pessoa pode ver.
create function private.vision_controls(p_token uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tabletop_tokens t
  join public.tabletop_scenes s on s.id=t.scene_id
  join public.campaign_characters c on c.id=t.campaign_character_id
  where t.id=p_token and t.visibility='campaign' and c.owner_id=auth.uid() and c.campaign_id=s.campaign_id
   and private.is_campaign_member(s.campaign_id) and private.can_view_tabletop_scene(s.id)
   and private.tabletop_token_uncovered(t.scene_id,t.x,t.y));
$$;

create function private.vision_distance(x float8,y float8,ax float8,ay float8,bx float8,by float8) returns float8
 language sql immutable set search_path='' as $$
 select sqrt(power(x-ax-k.at*(bx-ax),2)+power(y-ay-k.at*(by-ay),2)) from (
  select case when power(bx-ax,2)+power(by-ay,2)=0 then 0 else
   greatest(0,least(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/(power(bx-ax,2)+power(by-ay,2)))) end at) k;
$$;

-- Mesma conta de sightBlocked em src/lib/tabletop-vision.js: encostou, bloqueou.
create function private.vision_crosses(ox float8,oy float8,px float8,py float8,ax float8,ay float8,bx float8,by float8) returns boolean
 language plpgsql immutable set search_path='' as $$
declare far float8:=sqrt(power(px-ox,2)+power(py-oy,2)); dx float8; dy float8; ex float8:=bx-ax; ey float8:=by-ay;
 size float8:=sqrt(power(bx-ax,2)+power(by-ay,2)); qx float8:=ax-ox; qy float8:=ay-oy; turn float8; t float8; u float8;
begin
 if private.vision_distance(ox,oy,ax,ay,bx,by)<0.75 then return true; end if;
 if far<1e-6 then return false; end if;
 dx:=(px-ox)/far; dy:=(py-oy)/far; turn:=dx*ey-dy*ex;
 if abs(turn)<1e-9*size then
  if abs(qx*dy-qy*dx)>0.01 then return false; end if;
  t:=qx*dx+qy*dy; u:=t+ex*dx+ey*dy;
  return greatest(t,u)>=-0.01 and greatest(0,least(t,u))<=far+0.01;
 end if;
 u:=((qx*dy-qy*dx)/turn)*size;
 if u<-0.01 or u>size+0.01 then return false; end if;
 t:=(qx*ey-qy*ex)/turn;
 return t>=-0.01 and t<=far+0.01;
end $$;

-- O marcador enxerga este ponto (pixels do mapa)? Paredes, portas fechadas e lanterna.
-- Quem chama decide posse e ocultação manual.
create function private.vision_sees(p_token uuid,p_x float8,p_y float8) returns boolean
 language plpgsql stable security definer set search_path='' as $$
declare t public.tabletop_tokens; s public.tabletop_scenes; v public.tabletop_scene_vision; l public.tabletop_token_lights;
 ox float8; oy float8; far float8; turn float8;
begin
 select * into t from public.tabletop_tokens where id=p_token;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 if s.id is null or p_x is null or p_y is null or p_x<0 or p_y<0 or p_x>s.width or p_y>s.height then return false; end if;
 select * into v from public.tabletop_scene_vision where scene_id=s.id;
 if v.scene_id is null or v.mode='free' then return true; end if;
 if not private.vision_aligned(v,s) then return false; end if;
 ox:=t.x*s.width; oy:=t.y*s.height;
 if v.mode='dark' then
  select * into l from public.tabletop_token_lights where token_id=p_token;
  if l.token_id is not null and not l.enabled then return false; end if;
  far:=sqrt(power(p_x-ox,2)+power(p_y-oy,2));
  if far>v.range_px then return false; end if;
  if far>=1e-6 and v.aperture<360 then
   turn:=abs(degrees(atan2(p_y-oy,p_x-ox))-coalesce(l.direction,0)::float8);
   turn:=turn-360*floor(turn/360);
   if least(turn,360-turn)>v.aperture/2.0 then return false; end if;
  end if;
 end if;
 return not exists(select 1 from jsonb_array_elements(v.walls) w
  where not (w->>'kind'='door' and (w->>'id')=any(v.open_doors))
   and private.vision_crosses(ox,oy,p_x,p_y,(w->'a'->>0)::float8,(w->'a'->>1)::float8,(w->'b'->>0)::float8,(w->'b'->>1)::float8));
end $$;

-- Ponto pouco antes da porta, para ela não esconder a si mesma nem mostrar o outro lado.
create function private.vision_sees_door(p_token uuid,p_door jsonb) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  cross join lateral (select t.x::float8*s.width ox,t.y::float8*s.height oy) o
  cross join unnest(array[0.5,0.25,0.75,0.1,0.9]::float8[]) f
  cross join lateral (select (p_door->'a'->>0)::float8+((p_door->'b'->>0)::float8-(p_door->'a'->>0)::float8)*f x,
   (p_door->'a'->>1)::float8+((p_door->'b'->>1)::float8-(p_door->'a'->>1)::float8)*f y) d
  cross join lateral (select sqrt(power(d.x-o.ox,2)+power(d.y-o.oy,2)) far) k
  where t.id=p_token and private.tabletop_token_uncovered(t.scene_id,(d.x/s.width)::numeric,(d.y/s.height)::numeric)
   and (k.far<2 or private.vision_sees(p_token,d.x+(o.ox-d.x)*least(1.5,k.far/2)/k.far,d.y+(o.oy-d.y)*least(1.5,k.far/2)/k.far)));
$$;

create function private.vision_door(v public.tabletop_scene_vision,p_door text) returns jsonb
 language sql immutable set search_path='' as $$
 select w from jsonb_array_elements(v.walls) w where w->>'kind'='door' and w->>'id'=p_door;
$$;

-- Confere e normaliza as paredes recebidas do editor.
create function private.vision_walls(p_walls jsonb,p_width integer,p_height integer) returns jsonb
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

create function private.vision_notify(p_scene uuid,p_recipient uuid,p_kind text,p_payload jsonb) returns void
 language sql security definer set search_path='' as $$
 delete from public.tabletop_vision_notices where scene_id=p_scene and created_at<now()-interval '30 seconds';
 insert into public.tabletop_vision_notices(scene_id,recipient_id,kind,payload) values(p_scene,p_recipient,p_kind,p_payload);
$$;

-- ---------------------------------------------------------------- leitura
-- p_known: revisão das paredes que o mestre já tem. Igual à atual, elas não são reenviadas, para
-- que cada lanterna girada custe só algumas centenas de bytes.
create function public.read_tabletop_vision(p_scene uuid,p_known integer default null) returns jsonb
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
    join public.campaign_characters c on c.id=t.campaign_character_id where t.scene_id=p_scene and c.owner_id=auth.uid()),'{}'::jsonb),
  'asked',coalesce((select jsonb_agg(r.door_id) from public.tabletop_door_requests r
    where r.scene_id=p_scene and r.actor_id=auth.uid() and r.state='pending' and r.created_at>now()-interval '10 minutes'),'[]'::jsonb));
end $$;

create function public.read_tabletop_vision_history(p_scene uuid) returns table(revision integer,created_at timestamptz,author text,walls integer,doors integer,mode text)
 language plpgsql stable security definer set search_path='' as $$
begin
 if not private.account_ready() or not exists(select 1 from public.tabletop_scenes s where s.id=p_scene and private.is_campaign_master(s.campaign_id)) then
  raise exception 'Cena indisponível' using errcode='42501'; end if;
 return query select r.revision,r.created_at,a.display_name::text,
  (select count(*)::integer from jsonb_array_elements(r.walls) w where w->>'kind'='wall'),
  (select count(*)::integer from jsonb_array_elements(r.walls) w where w->>'kind'='door'),r.settings->>'mode'
  from public.tabletop_vision_revisions r left join public.managed_accounts a on a.user_id=r.author_id
  where r.scene_id=p_scene order by r.revision desc;
end $$;

-- ---------------------------------------------------------------- mestre
-- Paredes, modo e lanterna entram juntos. Revisão diferente da esperada recusa tudo.
create function public.publish_tabletop_vision(p_scene uuid,p_expected integer,p_spec jsonb) returns jsonb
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

-- Restaurar publica o conteúdo antigo como revisão nova. O modo em uso continua.
create function public.restore_tabletop_vision(p_scene uuid,p_revision integer,p_expected integer) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare old public.tabletop_vision_revisions; live text;
begin
 perform private.vision_master(p_scene);
 select * into old from public.tabletop_vision_revisions r where r.scene_id=p_scene and r.revision=p_revision;
 if old.scene_id is null then raise exception 'Revisão não encontrada' using errcode='22023'; end if;
 select mode into live from public.tabletop_scene_vision where scene_id=p_scene;
 return public.publish_tabletop_vision(p_scene,p_expected,old.settings||jsonb_build_object('walls',old.walls,'mode',live));
end $$;

-- Ajustes rápidos da sessão: não criam revisão.
create function public.set_tabletop_vision_live(p_scene uuid,p_mode text default null,p_signals boolean default null) returns void
 language plpgsql security definer set search_path='' as $$
declare s public.tabletop_scenes; v public.tabletop_scene_vision;
begin
 s:=private.vision_master(p_scene);
 if p_mode is not null and p_mode not in ('free','clear','dark') then raise exception 'Modo inválido' using errcode='22023'; end if;
 v:=private.vision_ensure(s);
 if coalesce(p_mode,v.mode)=v.mode and coalesce(p_signals,v.signals)=v.signals then return; end if;
 update public.tabletop_scene_vision set mode=coalesce(p_mode,mode),signals=coalesce(p_signals,signals) where scene_id=p_scene;
 perform private.vision_bump(p_scene,true);
end $$;

-- Define o estado em vez de alternar: repetir não muda nada.
create function public.set_tabletop_door(p_scene uuid,p_door text,p_open boolean default null,p_revealed boolean default null) returns void
 language plpgsql security definer set search_path='' as $$
declare v public.tabletop_scene_vision; r public.tabletop_door_requests;
begin
 perform private.vision_master(p_scene);
 select * into v from public.tabletop_scene_vision where scene_id=p_scene for update;
 if private.vision_door(v,p_door) is null then raise exception 'Porta não encontrada' using errcode='22023'; end if;
 if coalesce(p_open,p_door=any(v.open_doors))=(p_door=any(v.open_doors))
  and coalesce(p_revealed,p_door=any(v.revealed_doors))=(p_door=any(v.revealed_doors)) then return; end if;
 update public.tabletop_scene_vision set
  open_doors=case when p_open is null then open_doors when p_open then array_append(array_remove(open_doors,p_door),p_door) else array_remove(open_doors,p_door) end,
  revealed_doors=case when p_revealed is null then revealed_doors when p_revealed then array_append(array_remove(revealed_doors,p_door),p_door) else array_remove(revealed_doors,p_door) end
  where scene_id=p_scene;
 if p_open then
  for r in update public.tabletop_door_requests set state='accepted' where scene_id=p_scene and door_id=p_door and state='pending' returning * loop
   perform private.vision_notify(p_scene,r.actor_id,'door',jsonb_build_object('accepted',true));
  end loop;
 end if;
 perform private.vision_bump(p_scene,true);
end $$;

create function public.decide_tabletop_door(p_request uuid,p_accept boolean) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare r public.tabletop_door_requests; v public.tabletop_scene_vision;
begin
 select * into r from public.tabletop_door_requests where id=p_request;
 if r.id is null or p_accept is null then raise exception 'Cena indisponível' using errcode='42501'; end if;
 perform private.vision_master(r.scene_id);
 -- Relido depois da trava da cena: só a primeira decisão vale.
 select * into r from public.tabletop_door_requests where id=p_request for update;
 if r.id is null then raise exception 'Pedido encerrado' using errcode='22023'; end if;
 if r.state<>'pending' then return jsonb_build_object('state',r.state,'repeated',true); end if;
 select * into v from public.tabletop_scene_vision where scene_id=r.scene_id;
 if p_accept and not r.door_id=any(v.open_doors) then
  perform public.set_tabletop_door(r.scene_id,r.door_id,true);
 else
  update public.tabletop_door_requests set state=case when p_accept then 'accepted' else 'denied' end where id=p_request;
  perform private.vision_notify(r.scene_id,r.actor_id,'door',jsonb_build_object('accepted',p_accept));
  perform private.vision_bump(r.scene_id,true);
 end if;
 return jsonb_build_object('state',case when p_accept then 'accepted' else 'denied' end);
end $$;

-- Cada pessoa recebe o texto e um de oito setores, calculado aqui. A origem não sai do banco.
create function public.send_tabletop_noise(p_scene uuid,p_x numeric,p_y numeric,p_text text,p_action uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare s public.tabletop_scenes; target record; message text:=trim(coalesce(p_text,'')); sector jsonb; dx float8; dy float8;
begin
 s:=private.vision_master(p_scene);
 if length(message) not between 1 and 160 or p_x is null or p_y is null or p_x not between 0 and 1 or p_y not between 0 and 1 then
  raise exception 'Ruído inválido' using errcode='22023'; end if;
 if s.status<>'active' then raise exception 'A cena não está ativa' using errcode='22023'; end if;
 if not private.vision_once(p_action,'noise',interval '500 milliseconds') then return; end if;
 for target in select m.user_id,t.x,t.y from public.campaign_members m left join lateral (
   select k.x,k.y from public.tabletop_tokens k join public.campaign_characters c on c.id=k.campaign_character_id
   where k.scene_id=p_scene and c.owner_id=m.user_id and k.visibility='campaign' and private.tabletop_token_uncovered(k.scene_id,k.x,k.y)
   order by k.id limit 1) t on true
  where m.campaign_id=s.campaign_id and m.user_id<>auth.uid() loop
  sector:='null'::jsonb;
  if target.x is not null then
   dx:=(p_x-target.x)::float8*s.width; dy:=(p_y-target.y)::float8*s.height;
   if sqrt(dx*dx+dy*dy)<0.04*greatest(s.width,s.height) then sector:='"near"'::jsonb;
   else sector:=to_jsonb(((floor((degrees(atan2(dy,dx))+382.5)/45))::integer)%8); end if;
  end if;
  perform private.vision_notify(p_scene,target.user_id,'noise',jsonb_build_object('text',message,'sector',sector));
 end loop;
end $$;

-- ---------------------------------------------------------------- jogador
create function public.set_tabletop_light(p_token uuid,p_enabled boolean,p_direction numeric) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare t public.tabletop_tokens; turn numeric; changed integer;
begin
 select * into t from public.tabletop_tokens where id=p_token;
 if t.id is null or not private.account_ready() or not (private.vision_controls(p_token)
  or exists(select 1 from public.tabletop_scenes s where s.id=t.scene_id and private.is_campaign_master(s.campaign_id))) then
  raise exception 'Lanterna indisponível' using errcode='42501'; end if;
 if p_enabled is null or p_direction is null or p_direction='NaN'::numeric or abs(p_direction)>100000 then
  raise exception 'Direção inválida' using errcode='22023'; end if;
 turn:=mod(round(mod(mod(p_direction,360)+360,360),1),360);
 insert into public.tabletop_token_lights as l(token_id,enabled,direction) values(p_token,p_enabled,turn)
  on conflict(token_id) do update set enabled=excluded.enabled,direction=excluded.direction
  where (l.enabled,l.direction) is distinct from (excluded.enabled,excluded.direction);
 get diagnostics changed=row_count;
 -- Só o mestre é avisado, para a prévia. Os outros jogadores não recebem a mira de ninguém.
 if changed>0 then perform private.vision_bump(t.scene_id,false); end if;
 return jsonb_build_object('enabled',p_enabled,'direction',turn);
end $$;

-- A recusa é sempre a mesma: não diz se a porta existe, se é secreta ou se está longe.
create function public.request_tabletop_door(p_token uuid,p_door text,p_action uuid) returns jsonb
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
 if coalesce(v.mode,'free')='free' or door is null or not private.vision_aligned(v,s)
  or ((door->>'secret')::boolean and not p_door=any(v.revealed_doors))
  or private.vision_distance(t.x::float8*s.width,t.y::float8*s.height,(door->'a'->>0)::float8,(door->'a'->>1)::float8,
    (door->'b'->>0)::float8,(door->'b'->>1)::float8)>v.reach_px
  or not private.vision_sees_door(p_token,door) then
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

-- Sinal de 3 segundos. Vai para o mestre e para quem enxerga o ponto agora. Quem envia não
-- fica sabendo quem recebeu.
create function public.send_tabletop_signal(p_scene uuid,p_token uuid,p_x numeric,p_y numeric,p_action uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare s public.tabletop_scenes; v public.tabletop_scene_vision; gm boolean; px float8; py float8; sender text; target uuid; body jsonb;
begin
 if not private.account_ready() or not coalesce(private.can_view_tabletop_scene(p_scene),false) then
  raise exception 'Sinal indisponível' using errcode='42501'; end if;
 select * into s from public.tabletop_scenes where id=p_scene;
 select * into v from public.tabletop_scene_vision where scene_id=p_scene;
 gm:=coalesce(private.is_campaign_master(s.campaign_id),false);
 if p_x is null or p_y is null or p_x not between 0 and 1 or p_y not between 0 and 1 then raise exception 'Sinal inválido' using errcode='22023'; end if;
 px:=p_x::float8*s.width; py:=p_y::float8*s.height;
 if not gm and (not coalesce(v.signals,true) or p_token is null or not private.vision_controls(p_token)
  or not exists(select 1 from public.tabletop_tokens t where t.id=p_token and t.scene_id=p_scene)
  or not private.tabletop_token_uncovered(p_scene,p_x,p_y) or not private.vision_sees(p_token,px,py)) then
  raise exception 'Sinal indisponível' using errcode='42501'; end if;
 if not private.vision_once(p_action,'signal',interval '700 milliseconds') then return; end if;
 select display_name into sender from public.managed_accounts where user_id=auth.uid();
 body:=jsonb_build_object('x',p_x,'y',p_y,'name',left(coalesce(sender,''),40));
 if private.tabletop_token_uncovered(p_scene,p_x,p_y) and s.status='active' then
  for target in select distinct c.owner_id from public.tabletop_tokens t join public.campaign_characters c on c.id=t.campaign_character_id
   join public.campaign_members m on m.campaign_id=s.campaign_id and m.user_id=c.owner_id
   where t.scene_id=p_scene and t.visibility='campaign' and c.owner_id<>auth.uid()
    and private.tabletop_token_uncovered(t.scene_id,t.x,t.y) and private.vision_sees(t.id,px,py) loop
   perform private.vision_notify(p_scene,target,'signal',body);
  end loop;
 end if;
 if not gm then perform private.vision_notify(p_scene,(select owner_id from public.campaigns where id=s.campaign_id),'signal',body); end if;
end $$;

-- Trocar a arte ou o tamanho do mapa cobre a cena restrita até o mestre conferir as paredes.
create function private.vision_map_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.tabletop_scene_vision where scene_id=new.id) then perform private.vision_bump(new.id,true); end if;
 return null;
end $$;
create trigger tabletop_vision_map_changed after update of map_asset_id,width,height on public.tabletop_scenes
 for each row when (old.map_asset_id is distinct from new.map_asset_id or old.width<>new.width or old.height<>new.height)
 execute function private.vision_map_changed();

-- ---------------------------------------------------------------- permissões
do $$ declare routine regprocedure;begin
 for routine in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='private' and p.proname like 'vision\_%') or (n.nspname='public' and p.proname in (
   'read_tabletop_vision','read_tabletop_vision_history','publish_tabletop_vision','restore_tabletop_vision','set_tabletop_vision_live',
   'set_tabletop_door','decide_tabletop_door','send_tabletop_noise','set_tabletop_light','request_tabletop_door','send_tabletop_signal')) loop
  execute format('revoke all on function %s from public,anon,authenticated',routine);
 end loop;
end $$;
grant execute on function public.read_tabletop_vision(uuid,integer),public.read_tabletop_vision_history(uuid),
 public.publish_tabletop_vision(uuid,integer,jsonb),public.restore_tabletop_vision(uuid,integer,integer),
 public.set_tabletop_vision_live(uuid,text,boolean),public.set_tabletop_door(uuid,text,boolean,boolean),
 public.decide_tabletop_door(uuid,boolean),public.send_tabletop_noise(uuid,numeric,numeric,text,uuid),
 public.set_tabletop_light(uuid,boolean,numeric),public.request_tabletop_door(uuid,text,uuid),
 public.send_tabletop_signal(uuid,uuid,numeric,numeric,uuid) to authenticated;

commit;
