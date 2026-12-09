begin;

-- Pastas de cenas do mestre. Só o mestre da campanha lê e escreve; os
-- jogadores continuam vendo apenas a cena ativa e nunca os nomes das pastas.
create table public.tabletop_scene_folders (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 parent_id uuid references public.tabletop_scene_folders(id) on delete set null,
 name text not null check (length(trim(name)) between 1 and 80),
 sort_order integer not null default 0,
 created_at timestamptz not null default now()
);
create index tabletop_scene_folders_campaign_idx on public.tabletop_scene_folders(campaign_id, sort_order);
create index tabletop_scene_folders_parent_idx on public.tabletop_scene_folders(parent_id);

-- Mesma campanha da pasta-mãe, sem ciclos e no máximo três níveis.
create function private.check_tabletop_scene_folder() returns trigger
 language plpgsql set search_path='' as $$
declare
 cursor_id uuid := new.parent_id;
 depth integer := 1;
 parent_campaign uuid;
 subtree integer;
begin
 if new.parent_id is not null then
  select campaign_id into parent_campaign from public.tabletop_scene_folders where id = new.parent_id;
  if parent_campaign is distinct from new.campaign_id then
   raise exception 'Folder parent belongs to another campaign' using errcode='22023';
  end if;
 end if;
 while cursor_id is not null loop
  if cursor_id = new.id then
   raise exception 'Folder cycle' using errcode='22023';
  end if;
  depth := depth + 1;
  if depth > 3 then
   raise exception 'Folder depth limit' using errcode='22023';
  end if;
  select parent_id into cursor_id from public.tabletop_scene_folders where id = cursor_id;
 end loop;
 if tg_op = 'UPDATE' and new.parent_id is distinct from old.parent_id then
  with recursive below(id, level) as (
   select f.id, 1 from public.tabletop_scene_folders f where f.parent_id = new.id
   union all
   select f.id, b.level + 1 from public.tabletop_scene_folders f join below b on f.parent_id = b.id where b.level < 4
  ) select coalesce(max(level), 0) into subtree from below;
  if depth + subtree > 3 then
   raise exception 'Folder depth limit' using errcode='22023';
  end if;
 end if;
 if tg_op = 'UPDATE' and new.campaign_id is distinct from old.campaign_id then
  raise exception 'Folder campaign is fixed' using errcode='22023';
 end if;
 return new;
end $$;
create trigger tabletop_scene_folders_check before insert or update on public.tabletop_scene_folders
 for each row execute function private.check_tabletop_scene_folder();

alter table public.tabletop_scene_folders enable row level security;
revoke all on public.tabletop_scene_folders from public, anon, authenticated;
grant select, delete on public.tabletop_scene_folders to authenticated;
grant insert(campaign_id, parent_id, name, sort_order) on public.tabletop_scene_folders to authenticated;
grant update(parent_id, name, sort_order) on public.tabletop_scene_folders to authenticated;
create policy tabletop_scene_folders_master on public.tabletop_scene_folders for all to authenticated
 using (private.account_ready() and private.is_campaign_master(campaign_id))
 with check (private.account_ready() and private.is_campaign_master(campaign_id));

-- Cada cena pode ficar numa pasta. Apagar a pasta devolve a cena para "Soltos".
alter table public.tabletop_scenes
 add column folder_id uuid references public.tabletop_scene_folders(id) on delete set null;
create index tabletop_scenes_folder_idx on public.tabletop_scenes(folder_id) where folder_id is not null;

create function private.check_tabletop_scene_folder_campaign() returns trigger
 language plpgsql set search_path='' as $$
begin
 if new.folder_id is not null and not exists (
  select 1 from public.tabletop_scene_folders f where f.id = new.folder_id and f.campaign_id = new.campaign_id
 ) then
  raise exception 'Folder belongs to another campaign' using errcode='22023';
 end if;
 return new;
end $$;
create trigger tabletop_scenes_folder_check before insert or update of folder_id on public.tabletop_scenes
 for each row execute function private.check_tabletop_scene_folder_campaign();
grant insert(folder_id), update(folder_id) on public.tabletop_scenes to authenticated;

-- Anotações gerais do mestre por cena. Ficam fora de tabletop_scenes porque
-- os jogadores podem ler a linha da cena ativa (inclusive a descrição).
create table public.tabletop_scene_notes (
 scene_id uuid primary key references public.tabletop_scenes(id) on delete cascade,
 body text not null default '' check (length(body) <= 20000),
 updated_at timestamptz not null default now()
);
create function private.touch_tabletop_scene_note() returns trigger
 language plpgsql set search_path='' as $$
begin
 new.updated_at := now();
 return new;
end $$;
create trigger tabletop_scene_notes_touch before insert or update on public.tabletop_scene_notes
 for each row execute function private.touch_tabletop_scene_note();

alter table public.tabletop_scene_notes enable row level security;
revoke all on public.tabletop_scene_notes from public, anon, authenticated;
grant select, delete on public.tabletop_scene_notes to authenticated;
grant insert(scene_id, body) on public.tabletop_scene_notes to authenticated;
grant update(body) on public.tabletop_scene_notes to authenticated;
create policy tabletop_scene_notes_master on public.tabletop_scene_notes for all to authenticated
 using (exists (
  select 1 from public.tabletop_scenes s where s.id = scene_id and private.is_campaign_master(s.campaign_id)
 ))
 with check (private.account_ready() and exists (
  select 1 from public.tabletop_scenes s where s.id = scene_id and private.is_campaign_master(s.campaign_id)
 ));

commit;
