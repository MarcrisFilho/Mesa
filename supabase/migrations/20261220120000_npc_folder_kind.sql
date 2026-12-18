begin;

-- Cada pasta de NPCs passa a ser de um tipo só: 'full' (com ficha) ou
-- 'narrative' (sem ficha). O padrão mantém o frontend anterior funcionando.
alter table public.campaign_npc_folders
 add column kind text not null default 'full' check (kind in ('full', 'narrative'));
grant insert(kind) on public.campaign_npc_folders to authenticated;

-- Pastas que já guardam NPCs sem ficha ganham uma cópia desse tipo, com a mesma
-- hierarquia, e os NPCs sem ficha vão para ela. O original só sai se não sobrar
-- nele nenhum NPC com ficha.
do $$
declare
 origin record;
 copy_id uuid;
begin
 create temporary table npc_folder_copies (origin_id uuid primary key, copy_id uuid not null) on commit drop;
 create temporary table npc_folder_full (origin_id uuid primary key) on commit drop;
 insert into npc_folder_full
  with recursive up(id, parent_id) as (
   select f.id, f.parent_id from public.campaign_npc_folders f
    join public.campaign_npc_folder_items i on i.folder_id = f.id and i.campaign_character_id is not null
   union
   select f.id, f.parent_id from public.campaign_npc_folders f join up u on f.id = u.parent_id
  ) select id from up;
 for origin in
  with recursive up(id, parent_id) as (
   select f.id, f.parent_id from public.campaign_npc_folders f
    join public.campaign_npc_folder_items i on i.folder_id = f.id and i.narrative_npc_id is not null
   union
   select f.id, f.parent_id from public.campaign_npc_folders f join up u on f.id = u.parent_id
  ) select f.* from public.campaign_npc_folders f join up u on u.id = f.id
 loop
  insert into public.campaign_npc_folders(campaign_id, name, sort_order, kind)
   values (origin.campaign_id, origin.name, origin.sort_order, 'narrative') returning id into copy_id;
  insert into npc_folder_copies values (origin.id, copy_id);
 end loop;
 update public.campaign_npc_folders f set parent_id = parent.copy_id
  from npc_folder_copies c
  join public.campaign_npc_folders o on o.id = c.origin_id
  join npc_folder_copies parent on parent.origin_id = o.parent_id
  where f.id = c.copy_id;
 update public.campaign_npc_folder_items i set folder_id = c.copy_id
  from npc_folder_copies c where i.folder_id = c.origin_id and i.narrative_npc_id is not null;
 delete from public.campaign_npc_folders f using npc_folder_copies c
  where f.id = c.origin_id and not exists (select 1 from npc_folder_full k where k.origin_id = f.id);
end $$;

-- Subpasta tem o tipo da pasta-mãe, e o tipo não muda depois de criado.
create function private.check_campaign_npc_folder_kind() returns trigger
 language plpgsql set search_path='' as $$
begin
 if tg_op = 'UPDATE' and new.kind is distinct from old.kind then
  raise exception 'Folder kind is fixed' using errcode='22023';
 end if;
 if new.parent_id is not null and not exists (
  select 1 from public.campaign_npc_folders p where p.id = new.parent_id and p.kind = new.kind
 ) then
  raise exception 'Folder parent has another kind' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.check_campaign_npc_folder_kind() from public, anon, authenticated;
create trigger campaign_npc_folders_kind_check before insert or update on public.campaign_npc_folders
 for each row execute function private.check_campaign_npc_folder_kind();

-- O NPC só entra em pasta do próprio tipo.
create function private.check_campaign_npc_folder_item_kind() returns trigger
 language plpgsql set search_path='' as $$
begin
 if not exists (
  select 1 from public.campaign_npc_folders f where f.id = new.folder_id
   and f.kind = case when new.campaign_character_id is not null then 'full' else 'narrative' end
 ) then
  raise exception 'NPC and folder have different kinds' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.check_campaign_npc_folder_item_kind() from public, anon, authenticated;
create trigger campaign_npc_folder_items_kind_check before insert or update on public.campaign_npc_folder_items
 for each row execute function private.check_campaign_npc_folder_item_kind();

commit;
