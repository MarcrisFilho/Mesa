begin;

-- Pastas de NPCs do mestre, no mesmo modelo de tabletop_scene_folders.
-- O vínculo NPC-pasta fica numa tabela própria: mover um NPC não altera a ficha
-- nem a revisão dela, e os jogadores nunca leem nada sobre as pastas.
create table public.campaign_npc_folders (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 parent_id uuid references public.campaign_npc_folders(id) on delete set null,
 name text not null check (length(trim(name)) between 1 and 80),
 sort_order integer not null default 0,
 created_at timestamptz not null default now()
);
create index campaign_npc_folders_campaign_idx on public.campaign_npc_folders(campaign_id, sort_order);
create index campaign_npc_folders_parent_idx on public.campaign_npc_folders(parent_id);

-- Mesma campanha da pasta-mãe, sem ciclos e no máximo três níveis.
create function private.check_campaign_npc_folder() returns trigger
 language plpgsql set search_path='' as $$
declare
 cursor_id uuid := new.parent_id;
 depth integer := 1;
 parent_campaign uuid;
 subtree integer;
begin
 if tg_op = 'UPDATE' and new.campaign_id is distinct from old.campaign_id then
  raise exception 'Folder campaign is fixed' using errcode='22023';
 end if;
 if new.parent_id is not null then
  select campaign_id into parent_campaign from public.campaign_npc_folders where id = new.parent_id;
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
  select parent_id into cursor_id from public.campaign_npc_folders where id = cursor_id;
 end loop;
 if tg_op = 'UPDATE' and new.parent_id is distinct from old.parent_id then
  with recursive below(id, level) as (
   select f.id, 1 from public.campaign_npc_folders f where f.parent_id = new.id
   union all
   select f.id, b.level + 1 from public.campaign_npc_folders f join below b on f.parent_id = b.id where b.level < 4
  ) select coalesce(max(level), 0) into subtree from below;
  if depth + subtree > 3 then
   raise exception 'Folder depth limit' using errcode='22023';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.check_campaign_npc_folder() from public, anon, authenticated;
create trigger campaign_npc_folders_check before insert or update on public.campaign_npc_folders
 for each row execute function private.check_campaign_npc_folder();

-- Cada NPC (com ou sem ficha) fica em no máximo uma pasta. Sem linha = "Soltos".
create table public.campaign_npc_folder_items (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 folder_id uuid not null references public.campaign_npc_folders(id) on delete cascade,
 campaign_character_id uuid unique references public.campaign_characters(id) on delete cascade,
 narrative_npc_id uuid unique references public.narrative_npcs(id) on delete cascade,
 constraint campaign_npc_folder_item_one_npc check (num_nonnulls(campaign_character_id, narrative_npc_id) = 1)
);
create index campaign_npc_folder_items_campaign_idx on public.campaign_npc_folder_items(campaign_id);
create index campaign_npc_folder_items_folder_idx on public.campaign_npc_folder_items(folder_id);

create function private.check_campaign_npc_folder_item() returns trigger
 language plpgsql set search_path='' as $$
begin
 if not exists (
  select 1 from public.campaign_npc_folders f where f.id = new.folder_id and f.campaign_id = new.campaign_id
 ) then
  raise exception 'Folder belongs to another campaign' using errcode='22023';
 end if;
 if new.campaign_character_id is not null and not exists (
  select 1 from public.campaign_characters c
  where c.id = new.campaign_character_id and c.campaign_id = new.campaign_id and c.kind = 'npc'
 ) then
  raise exception 'NPC belongs to another campaign' using errcode='22023';
 end if;
 if new.narrative_npc_id is not null and not exists (
  select 1 from public.narrative_npcs n where n.id = new.narrative_npc_id and n.campaign_id = new.campaign_id
 ) then
  raise exception 'NPC belongs to another campaign' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.check_campaign_npc_folder_item() from public, anon, authenticated;
create trigger campaign_npc_folder_items_check before insert or update on public.campaign_npc_folder_items
 for each row execute function private.check_campaign_npc_folder_item();

alter table public.campaign_npc_folders enable row level security;
revoke all on public.campaign_npc_folders from public, anon, authenticated;
grant select, delete on public.campaign_npc_folders to authenticated;
grant insert(campaign_id, parent_id, name, sort_order) on public.campaign_npc_folders to authenticated;
grant update(parent_id, name, sort_order) on public.campaign_npc_folders to authenticated;
create policy campaign_npc_folders_master on public.campaign_npc_folders for all to authenticated
 using (private.account_ready() and private.is_campaign_master(campaign_id))
 with check (private.account_ready() and private.is_campaign_master(campaign_id));

alter table public.campaign_npc_folder_items enable row level security;
revoke all on public.campaign_npc_folder_items from public, anon, authenticated;
grant select, delete on public.campaign_npc_folder_items to authenticated;
grant insert(campaign_id, folder_id, campaign_character_id, narrative_npc_id)
 on public.campaign_npc_folder_items to authenticated;
grant update(folder_id) on public.campaign_npc_folder_items to authenticated;
create policy campaign_npc_folder_items_master on public.campaign_npc_folder_items for all to authenticated
 using (private.account_ready() and private.is_campaign_master(campaign_id))
 with check (private.account_ready() and private.is_campaign_master(campaign_id));

commit;
