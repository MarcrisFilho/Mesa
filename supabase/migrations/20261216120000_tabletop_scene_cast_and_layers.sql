begin;

-- Camadas dos tokens: quem tem layer maior fica na frente. Tokens novos entram
-- no topo da cena. Só o mestre reordena, pela RPC abaixo, numa única chamada.
alter table public.tabletop_tokens
 add column layer integer not null default 0 check (layer between -1000000 and 1000000);
create index tabletop_tokens_scene_layer_idx on public.tabletop_tokens(scene_id, layer);

create function private.stack_new_tabletop_token() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 select coalesce(max(t.layer), 0) + 1 into new.layer from public.tabletop_tokens t where t.scene_id = new.scene_id;
 return new;
end $$;
create trigger tabletop_tokens_stack before insert on public.tabletop_tokens
 for each row execute function private.stack_new_tabletop_token();

-- Recebe os tokens da cena do fundo para a frente e grava a ordem de uma vez.
-- Tokens fora da lista mantêm a camada atual.
create function public.order_tabletop_tokens(p_scene uuid, p_tokens uuid[])
 returns setof public.tabletop_tokens
 language plpgsql security definer set search_path='' as $$
declare scene_campaign uuid;
begin
 select s.campaign_id into scene_campaign from public.tabletop_scenes s where s.id = p_scene;
 if scene_campaign is null or not private.account_ready() or not private.is_campaign_master(scene_campaign) then
  raise exception 'Somente o mestre organiza as camadas da cena' using errcode='42501';
 end if;
 if coalesce(array_length(p_tokens, 1), 0) > 500 then
  raise exception 'Lista de tokens grande demais' using errcode='22023';
 end if;
 return query
  update public.tabletop_tokens t set layer = o.position::integer
  from unnest(p_tokens) with ordinality as o(id, position)
  where t.id = o.id and t.scene_id = p_scene and t.layer is distinct from o.position::integer
  returning t.*;
end $$;
revoke all on function public.order_tabletop_tokens(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.order_tabletop_tokens(uuid, uuid[]) to authenticated;

-- Elenco da cena: quem o mestre quer trazer quando abrir o mapa. Só o mestre
-- lê e escreve; os jogadores nunca recebem esta lista.
create table public.tabletop_scene_cast (
 id uuid primary key default gen_random_uuid(),
 scene_id uuid not null references public.tabletop_scenes(id) on delete cascade,
 campaign_character_id uuid references public.campaign_characters(id) on delete cascade,
 narrative_npc_id uuid references public.narrative_npcs(id) on delete cascade,
 sort_order integer not null default 0,
 created_at timestamptz not null default now(),
 check (num_nonnulls(campaign_character_id, narrative_npc_id) = 1),
 unique (scene_id, campaign_character_id),
 unique (scene_id, narrative_npc_id)
);
create index tabletop_scene_cast_scene_idx on public.tabletop_scene_cast(scene_id, sort_order);

create function private.check_tabletop_scene_cast() returns trigger
 language plpgsql set search_path='' as $$
declare scene_campaign uuid;
begin
 select campaign_id into scene_campaign from public.tabletop_scenes where id = new.scene_id;
 if new.campaign_character_id is not null and not exists (
  select 1 from public.campaign_characters c where c.id = new.campaign_character_id and c.campaign_id = scene_campaign
 ) then
  raise exception 'Character belongs to another campaign' using errcode='22023';
 end if;
 if new.narrative_npc_id is not null and not exists (
  select 1 from public.narrative_npcs n where n.id = new.narrative_npc_id and n.campaign_id = scene_campaign
 ) then
  raise exception 'NPC belongs to another campaign' using errcode='22023';
 end if;
 if tg_op = 'UPDATE' and (new.scene_id, new.campaign_character_id, new.narrative_npc_id)
  is distinct from (old.scene_id, old.campaign_character_id, old.narrative_npc_id) then
  raise exception 'Cast entry is fixed' using errcode='22023';
 end if;
 return new;
end $$;
create trigger tabletop_scene_cast_check before insert or update on public.tabletop_scene_cast
 for each row execute function private.check_tabletop_scene_cast();

alter table public.tabletop_scene_cast enable row level security;
revoke all on public.tabletop_scene_cast from public, anon, authenticated;
grant select, delete on public.tabletop_scene_cast to authenticated;
grant insert(scene_id, campaign_character_id, narrative_npc_id, sort_order) on public.tabletop_scene_cast to authenticated;
grant update(sort_order) on public.tabletop_scene_cast to authenticated;
create policy tabletop_scene_cast_master on public.tabletop_scene_cast for all to authenticated
 using (exists (
  select 1 from public.tabletop_scenes s where s.id = scene_id and private.is_campaign_master(s.campaign_id)
 ))
 with check (private.account_ready() and exists (
  select 1 from public.tabletop_scenes s where s.id = scene_id and private.is_campaign_master(s.campaign_id)
 ));

-- Traz para o mapa todo o elenco que ainda não tem token nesta cena, em grade
-- perto do centro. Devolve os tokens criados.
create function public.bring_tabletop_scene_cast(p_scene uuid)
 returns setof public.tabletop_tokens
 language plpgsql security definer set search_path='' as $$
declare
 scene_campaign uuid;
 missing integer;
 cols integer;
 gap numeric := 0.07;
begin
 select s.campaign_id into scene_campaign from public.tabletop_scenes s where s.id = p_scene for update;
 if scene_campaign is null or not private.account_ready() or not private.is_campaign_master(scene_campaign) then
  raise exception 'Somente o mestre traz o elenco para a cena' using errcode='42501';
 end if;
 select count(*) into missing from public.tabletop_scene_cast c
  where c.scene_id = p_scene and not exists (
   select 1 from public.tabletop_tokens t where t.scene_id = p_scene
    and (t.campaign_character_id = c.campaign_character_id or t.narrative_npc_id = c.narrative_npc_id));
 if missing = 0 then return; end if;
 cols := ceil(sqrt(missing))::integer;
 return query
  with pending as (
   select c.*, row_number() over (order by c.sort_order, c.created_at, c.id) - 1 as slot
   from public.tabletop_scene_cast c
   where c.scene_id = p_scene and not exists (
    select 1 from public.tabletop_tokens t where t.scene_id = p_scene
     and (t.campaign_character_id = c.campaign_character_id or t.narrative_npc_id = c.narrative_npc_id))
  )
  insert into public.tabletop_tokens(scene_id, campaign_character_id, narrative_npc_id, display_name, image_asset_id, x, y)
  select p_scene, p.campaign_character_id, p.narrative_npc_id,
   coalesce(ch.name, n.name),
   case when n.id is not null then coalesce(n.token_asset_id, n.portrait_asset_id) end,
   least(0.95, greatest(0.05, 0.5 + ((p.slot % cols) - (cols - 1) / 2.0) * gap)),
   least(0.95, greatest(0.05, 0.5 + ((p.slot / cols) - (ceil(missing::numeric / cols) - 1) / 2.0) * gap))
  from pending p
  left join public.campaign_characters ch on ch.id = p.campaign_character_id
  left join public.narrative_npcs n on n.id = p.narrative_npc_id
  returning *;
end $$;
revoke all on function public.bring_tabletop_scene_cast(uuid) from public, anon, authenticated;
grant execute on function public.bring_tabletop_scene_cast(uuid) to authenticated;

-- Reordena várias cenas numa chamada (arrastar e soltar na página de cenas).
-- As posições já ocupadas por essas cenas são redistribuídas na nova ordem,
-- então cenas fora da lista não mudam de lugar.
create function public.order_tabletop_scenes(p_campaign uuid, p_scenes uuid[])
 returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Scene unavailable' using errcode='42501';
 end if;
 if coalesce(array_length(p_scenes, 1), 0) > 500 then
  raise exception 'Lista de cenas grande demais' using errcode='22023';
 end if;
 perform 1 from public.campaigns where id = p_campaign for update;
 if exists(select 1 from public.campaign_deletion_jobs j where j.campaign_id = p_campaign
  and j.status in ('copying','aborting','finalizing','cleanup')) then
  raise exception 'Scene unavailable';
 end if;
 if exists(select 1 from unnest(p_scenes) x(id) left join public.tabletop_scenes s on s.id = x.id
  where s.campaign_id is distinct from p_campaign) then
  raise exception 'Scene unavailable';
 end if;
 with wanted as (
  select x.id, x.position from unnest(p_scenes) with ordinality as x(id, position)
 ), slots as (
  select s.sort_order, row_number() over (order by s.sort_order, s.created_at desc, s.id) as position
  from public.tabletop_scenes s where s.id = any(p_scenes)
 )
 update public.tabletop_scenes t set sort_order = slots.sort_order
 from wanted join slots on slots.position = wanted.position
 where t.id = wanted.id and t.sort_order is distinct from slots.sort_order;
 return true;
end $$;
revoke all on function public.order_tabletop_scenes(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.order_tabletop_scenes(uuid, uuid[]) to authenticated;

commit;
