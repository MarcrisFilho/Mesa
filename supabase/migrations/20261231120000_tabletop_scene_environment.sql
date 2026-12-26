-- Ambiente da cena: período e clima que o mestre escolhe para o mapa. Uma linha pequena por cena.
-- Quem pode ver a cena lê; só o mestre da campanha grava, por save_tabletop_scene_environment.
-- Só cria objetos novos: cena sem linha continua com a arte original.
-- Reversão: supabase/rollbacks/20261231120000_tabletop_scene_environment.sql.
begin;
set local lock_timeout='5s';

create table public.tabletop_scene_environment(
 scene_id uuid primary key references public.tabletop_scenes(id) on delete cascade,
 revision integer not null default 1 check(revision>0),
 period text not null check(period in ('original','day','dusk','night')),
 weather text not null check(weather in ('clear','rain','fog')),
 level smallint not null,
 constraint tabletop_scene_environment_level check((weather='clear' and level=0) or (weather<>'clear' and level between 1 and 3))
);

alter table public.tabletop_scene_environment enable row level security;
revoke all on public.tabletop_scene_environment from public,anon,authenticated;
grant select on public.tabletop_scene_environment to authenticated;
create policy tabletop_scene_environment_read on public.tabletop_scene_environment for select to authenticated
 using(private.can_view_tabletop_scene(scene_id));

-- p_revision é a revisão lida (0 quando a cena ainda não tem ambiente).
create function public.save_tabletop_scene_environment(p_scene uuid,p_revision integer,p_period text,p_weather text,p_level integer)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.tabletop_scene_environment%rowtype;
begin
 -- A trava na cena faz duas gravações simultâneas passarem uma de cada vez.
 perform 1 from public.tabletop_scenes s
  where s.id=p_scene and private.account_ready() and private.is_campaign_master(s.campaign_id) for update;
 if auth.uid() is null or not found
 then raise exception 'Só o mestre muda o ambiente da cena' using errcode='42501'; end if;
 if p_revision is null or p_revision<0 or p_level is null
  or p_period is null or p_period not in ('original','day','dusk','night')
  or p_weather is null or p_weather not in ('clear','rain','fog')
  or (p_weather='clear' and p_level<>0) or (p_weather<>'clear' and p_level not between 1 and 3)
 then raise exception 'Ambiente inválido' using errcode='22023'; end if;

 select * into saved from public.tabletop_scene_environment where scene_id=p_scene;
 if coalesce(saved.revision,0)<>p_revision
 then raise exception 'O ambiente mudou em outra sessão' using errcode='40001'; end if;
 -- Nada mudou: não grava, não avisa ninguém.
 if (coalesce(saved.period,'original'),coalesce(saved.weather,'clear'),coalesce(saved.level,0))
  is distinct from (p_period,p_weather,p_level) then
  insert into public.tabletop_scene_environment(scene_id,period,weather,level) values(p_scene,p_period,p_weather,p_level)
   on conflict(scene_id) do update set period=excluded.period,weather=excluded.weather,level=excluded.level,
    revision=public.tabletop_scene_environment.revision+1
   returning * into saved;
 end if;
 return jsonb_build_object('scene_id',p_scene,'revision',coalesce(saved.revision,0),
  'period',p_period,'weather',p_weather,'level',p_level);
end $$;
revoke all on function public.save_tabletop_scene_environment(uuid,integer,text,text,integer) from public,anon,authenticated;
grant execute on function public.save_tabletop_scene_environment(uuid,integer,text,text,integer) to authenticated;

alter publication supabase_realtime add table public.tabletop_scene_environment;
commit;
