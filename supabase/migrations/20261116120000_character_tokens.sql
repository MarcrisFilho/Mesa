-- Variantes de token sem expor fichas de outros jogadores ou alterar o token manual.
begin;

alter table public.tabletop_tokens add column automatic_image_asset_id uuid
 references public.media_assets(id) on delete set null;
create index tabletop_tokens_auto_image_idx on public.tabletop_tokens(automatic_image_asset_id)
 where automatic_image_asset_id is not null;

create or replace function private.can_edit_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_sheet(p.character_id,p.campaign_character_id)
  or private.can_edit_creation(p.creation_id) or private.is_campaign_master(p.campaign_id)
  or (p.slot='token' and p.campaign_character_id is not null and exists(
   select 1 from public.campaign_characters c where c.id=p.campaign_character_id
    and c.owner_id=auth.uid() and private.is_campaign_member(c.campaign_id))));
$$;

create or replace function private.can_read_asset(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id)))
 or exists(select 1 from public.clue_revelations r where r.media_asset_id=p.id
  and r.campaign_id=p.campaign_id and private.is_campaign_member(r.campaign_id)
  and (r.recipient_id is null or r.recipient_id=auth.uid()))
 or exists(select 1 from public.tabletop_scenes s where s.map_asset_id=p.id
  and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.image_asset_id=p.id and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.automatic_image_asset_id=p.id and t.campaign_character_id=p.campaign_character_id
   and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.narrative_npcs n join public.tabletop_tokens t on t.narrative_npc_id=n.id
  join public.tabletop_scenes s on s.id=t.scene_id
  where p.id=n.portrait_asset_id and p.campaign_id=n.campaign_id
   and s.campaign_id=n.campaign_id and t.visibility='campaign' and t.name_visible
   and private.can_view_tabletop_scene(s.id)));
$$;

create or replace function private.keep_tabletop_map_private() returns trigger language plpgsql set search_path='' as $$
begin
 if new.visibility<>'private' and (exists(select 1 from public.tabletop_scenes where map_asset_id=new.id)
  or exists(select 1 from public.tabletop_tokens where image_asset_id=new.id or automatic_image_asset_id=new.id)
  or exists(select 1 from public.narrative_npcs where portrait_asset_id=new.id or token_asset_id=new.id))
 then raise exception 'Tabletop and NPC images must remain private'; end if;
 return new;
end $$;

create or replace function private.guard_tabletop_token() returns trigger language plpgsql set search_path='' as $$
declare scene_campaign uuid;
begin
 select campaign_id into scene_campaign from public.tabletop_scenes where id=new.scene_id;
 if tg_op='UPDATE' and pg_catalog.pg_trigger_depth()>1
  and old.narrative_npc_id is not null and old.image_asset_id is not null
  and new.image_asset_id is null and new.automatic_image_asset_id is not distinct from old.automatic_image_asset_id
  and exists(select 1 from public.campaign_deletion_jobs j
   join public.campaign_deletion_files f on f.job_id=j.id
   where f.source_asset_id=old.image_asset_id and f.target_asset_id is null
    and j.status='finalizing' and (scene_campaign is null or scene_campaign=j.campaign_id)) then
  if to_jsonb(new)-'image_asset_id' is distinct from to_jsonb(old)-'image_asset_id'
  then raise exception 'Campaign cleanup may only unlink the token image'; end if;
  return new;
 end if;
 if new.narrative_npc_id is not null then
  if not exists(select 1 from public.narrative_npcs n where n.id=new.narrative_npc_id and n.campaign_id=scene_campaign)
  then raise exception 'Token and NPC must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.narrative_npcs n
   join public.media_assets a on a.id=new.image_asset_id where n.id=new.narrative_npc_id
    and a.campaign_id=scene_campaign and a.visibility='private'
    and a.id in (n.portrait_asset_id,n.token_asset_id))
  then raise exception 'NPC image must be private and belong to this NPC'; end if;
  if new.automatic_image_asset_id is not null then raise exception 'Narrative NPC cannot use character image'; end if;
 else
  if not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=scene_campaign)
  then raise exception 'Token and entity must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.image_asset_id and a.campaign_id=scene_campaign and a.slot='token' and a.visibility='private')
  then raise exception 'Token image must be private and belong to this campaign'; end if;
  if new.automatic_image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.automatic_image_asset_id and a.campaign_character_id=new.campaign_character_id
    and a.slot='token' and a.visibility='private')
  then raise exception 'Automatic image must be private and belong to this character'; end if;
 end if;
 if tg_op='UPDATE' and (new.campaign_character_id is distinct from old.campaign_character_id
  or new.narrative_npc_id is distinct from old.narrative_npc_id)
 then raise exception 'Entity link is immutable'; end if;
 return new;
end $$;

create function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
 language plpgsql stable set search_path='' as $$
declare settings jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}'::jsonb);
 normal_id uuid; variant_id uuid; desired uuid; downed boolean;
begin
 begin normal_id:=nullif(settings->>'normal_asset_id','')::uuid;
 exception when invalid_text_representation then normal_id:=null; end;
 variant_id:=null;
 begin
  select exists(select 1 from jsonb_array_elements(coalesce(p_sheet->'conditions','[]'::jsonb)) with ordinality as c(value,ordinal)
   where coalesce(p_sheet #>> array['modules','condition_'||(c.ordinal-1)::text,'active'],'true')<>'false'
    and pg_catalog.lower(coalesce(c.value->>'id','')||' '||coalesce(c.value->>'label','')) ~ '(ca[ií]do|morrendo)') into downed;
  if downed then variant_id:=nullif(settings->>'down_asset_id','')::uuid;
  elsif settings->>'in_combat'='true' then variant_id:=nullif(settings->>'armed_asset_id','')::uuid; end if;
 exception when invalid_text_representation then variant_id:=null;
 end;
 desired:=coalesce(variant_id,normal_id);
 if desired is not null and exists(select 1 from public.media_assets a where a.id=desired
  and a.campaign_character_id=p_character and a.slot='token' and a.visibility='private')
 then return desired; end if;
 if normal_id is not null and exists(select 1 from public.media_assets a where a.id=normal_id
  and a.campaign_character_id=p_character and a.slot='token' and a.visibility='private')
 then return normal_id; end if;
 return null;
end $$;
revoke all on function private.character_token_image(uuid,jsonb) from public,anon,authenticated;

create function private.sync_character_token_image() returns trigger language plpgsql security definer set search_path='' as $$
declare chosen uuid;
begin
 if tg_table_name='campaign_characters' then
  if new.sheet_data is not distinct from old.sheet_data then return new; end if;
  chosen:=private.character_token_image(new.id,new.sheet_data);
  update public.tabletop_tokens set automatic_image_asset_id=chosen
   where campaign_character_id=new.id and automatic_image_asset_id is distinct from chosen;
 else
  select private.character_token_image(c.id,c.sheet_data) into chosen
   from public.campaign_characters c where c.id=new.campaign_character_id;
  if chosen is not null then
   update public.tabletop_tokens set automatic_image_asset_id=chosen where id=new.id;
  end if;
 end if;
 return new;
end $$;
create trigger character_token_image_sync after update of sheet_data on public.campaign_characters
 for each row execute function private.sync_character_token_image();
create trigger character_token_image_insert after insert on public.tabletop_tokens
 for each row when (new.campaign_character_id is not null) execute function private.sync_character_token_image();
revoke all on function private.sync_character_token_image() from public,anon,authenticated;

-- Concede ao dono somente os quatro campos visuais da própria cópia de campanha.
create function public.set_campaign_character_token_setting(p_character uuid,p_field text,p_value text,p_revision bigint)
 returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sheet_row public.campaign_characters%rowtype; asset_id uuid; next_value jsonb; next_sheet jsonb; saved_revision bigint;
begin
 if actor is null or not private.account_ready() or p_field is null
  or p_field not in ('in_combat','normal_asset_id','armed_asset_id','down_asset_id')
  or p_revision is null then raise exception 'Invalid token setting'; end if;
 select * into sheet_row from public.campaign_characters where id=p_character for update;
 if not found or sheet_row.revision<>p_revision or not (
  private.is_campaign_master(sheet_row.campaign_id) or
  (sheet_row.owner_id=actor and private.is_campaign_member(sheet_row.campaign_id)))
 then raise exception 'Token setting unavailable or stale'; end if;
 if p_field='in_combat' then
  if p_value not in ('true','false') or p_value is null then raise exception 'Invalid combat state'; end if;
  next_value:=pg_catalog.to_jsonb(p_value='true');
 else
  if p_value is not null then
   begin asset_id:=p_value::uuid; exception when invalid_text_representation then raise exception 'Invalid token image'; end;
   if not exists(select 1 from public.media_assets a where a.id=asset_id and a.slot='token'
    and a.visibility='private' and a.campaign_character_id=p_character)
   then raise exception 'Token image unavailable'; end if;
  end if;
  next_value:=case when asset_id is null then 'null'::jsonb else pg_catalog.to_jsonb(asset_id::text) end;
 end if;
 next_sheet:=pg_catalog.jsonb_set(sheet_row.sheet_data,'{modules,token_state_v1}',
  coalesce(sheet_row.sheet_data #> '{modules,token_state_v1}','{}'::jsonb),true);
 next_sheet:=pg_catalog.jsonb_set(next_sheet,array['modules','token_state_v1',p_field],next_value,true);
 update public.campaign_characters set sheet_data=next_sheet where id=p_character returning revision into saved_revision;
 return saved_revision;
end $$;
revoke all on function public.set_campaign_character_token_setting(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.set_campaign_character_token_setting(uuid,text,text,bigint) to authenticated;

-- Preenche tokens mecânicos preexistentes sem alterar imagem manual nem geometria.
update public.tabletop_tokens t set automatic_image_asset_id=private.character_token_image(c.id,c.sheet_data)
 from public.campaign_characters c where c.id=t.campaign_character_id
  and private.character_token_image(c.id,c.sheet_data) is not null;

-- A exclusão de campanha copia imagens com novos IDs. Reaponta somente as
-- variantes realmente copiadas na ficha pessoal preservada, na mesma transação.
create function private.remap_preserved_token_images() returns trigger
 language plpgsql security definer set search_path='' as $$
declare mapping record;
begin
 if new.status<>'cleanup' or old.status<>'finalizing' then return new; end if;
 for mapping in
  select m.target_id,pg_catalog.jsonb_object_agg(field.name,f.target_asset_id::text) as replacements
   from public.campaign_deletion_characters m
   join public.characters c on c.id=m.target_id
   cross join (values ('normal_asset_id'),('armed_asset_id'),('down_asset_id')) as field(name)
   join public.campaign_deletion_files f on f.job_id=new.id and f.target_kind='character'
    and f.target_id=m.target_id
    and f.source_asset_id::text=c.sheet_data #>> array['modules','token_state_v1',field.name]
   where m.job_id=new.id and f.target_asset_id is not null
   group by m.target_id
 loop
  update public.characters c set sheet_data=pg_catalog.jsonb_set(c.sheet_data,
   '{modules,token_state_v1}',(c.sheet_data #> '{modules,token_state_v1}')||mapping.replacements,false)
   where c.id=mapping.target_id;
 end loop;
 return new;
end $$;
create trigger remap_preserved_token_images after update of status on public.campaign_deletion_jobs
 for each row execute function private.remap_preserved_token_images();
revoke all on function private.remap_preserved_token_images() from public,anon,authenticated;

commit;
