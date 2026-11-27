begin;

create index campaign_npc_media_source_idx on public.campaign_characters(source_character_id)
 where kind='npc' and source_character_id is not null;

create function private.media_reference_uuid(value text) returns uuid
 language sql immutable strict set search_path='' as $$
 select case when value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then value::uuid end
$$;

-- Somente o original do dono da campanha pode fornecer mídia ao NPC atribuído.
create function private.character_media_source(c public.campaign_characters) returns uuid
 language sql stable set search_path='' as $$
 select original.id from public.characters original
 where original.id=c.source_character_id and (
  (c.link_state='live' and c.kind='player_character' and original.owner_id=c.owner_id)
  or (c.kind='npc' and c.sheet_data #>> '{modules,npc_copy_v1,request_id}' is not null
   and exists(select 1 from public.campaigns campaign
    where campaign.id=c.campaign_id and campaign.owner_id=original.owner_id)))
$$;

create function private.restore_npc_media(p_sheet jsonb,p_original jsonb,p_source uuid,p_restore_legacy_gallery boolean)
 returns jsonb language plpgsql stable set search_path='' as $$
declare editor jsonb:=coalesce(p_sheet #> '{modules,mesa_editor_v1}','{}');
 state jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}');
 original_state jsonb:=coalesce(p_original #> '{modules,token_state_v1}','{}');
 portrait text:=p_original #>> '{modules,mesa_editor_v1,portrait_asset_id}';
 field text; source_id text;
begin
 if not editor ? 'portrait_asset_id' and exists(select 1 from public.media_assets a
  where a.id=private.media_reference_uuid(portrait) and a.character_id=p_source and a.slot='portrait') then
  editor:=editor || jsonb_build_object('portrait_asset_id',portrait);
  p_sheet:=jsonb_set(p_sheet,'{modules,mesa_editor_v1}',editor,true);
 end if;
 foreach field in array array['normal_asset_id','armed_asset_id','down_asset_id'] loop
  source_id:=original_state->>field;
  if not state ? field and exists(select 1 from public.media_assets a where a.id=private.media_reference_uuid(source_id)
   and a.character_id=p_source and a.slot='token' and a.visibility='private') then
   state:=state || jsonb_build_object(field,source_id);
  end if;
 end loop;
 if (not state ? 'gallery' or (p_restore_legacy_gallery and state->'gallery'='[]'::jsonb
     and state->'active_id'='null'::jsonb and state->'default_id'='null'::jsonb
     and (state->>'normal_asset_id' is not null or state->>'armed_asset_id' is not null)))
  and jsonb_typeof(original_state->'gallery')='array'
  and private.valid_character_token_gallery(original_state->'gallery',null,p_source) then
  state:=state || jsonb_build_object('gallery',original_state->'gallery',
   'default_id',original_state->'default_id','active_id',original_state->'active_id');
 end if;
 if state<>'{}'::jsonb then p_sheet:=jsonb_set(p_sheet,'{modules,token_state_v1}',state,true); end if;
 return p_sheet;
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
 if scene_campaign is null then raise exception 'Scene unavailable'; end if;
 if new.narrative_npc_id is not null then
  if not exists(select 1 from public.narrative_npcs n where n.id=new.narrative_npc_id and n.campaign_id=scene_campaign)
  then raise exception 'Token and NPC must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.narrative_npcs n
   join public.media_assets a on a.id=new.image_asset_id where n.id=new.narrative_npc_id
    and a.campaign_id=scene_campaign and a.visibility='private'
    and (a.id in (n.portrait_asset_id,n.token_asset_id) or a.slot in ('token','portrait')))
  then raise exception 'NPC image must belong to this campaign'; end if;
  if new.automatic_image_asset_id is not null then raise exception 'Narrative NPC cannot use character image'; end if;
 elsif new.campaign_character_id is not null then
  if not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=scene_campaign)
  then raise exception 'Token and entity must belong to same campaign'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.image_asset_id and a.campaign_id=scene_campaign and a.slot='token' and a.visibility='private')
  then raise exception 'Token image must be private and belong to this campaign'; end if;
  if new.automatic_image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.automatic_image_asset_id and (a.campaign_character_id=new.campaign_character_id or exists(
     select 1 from public.campaign_characters cc where cc.id=new.campaign_character_id
      and private.character_media_source(cc)=a.character_id))
    and a.slot='token' and a.visibility='private')
  then raise exception 'Automatic image must be private and belong to this character'; end if;
 else
  if new.automatic_image_asset_id is not null then raise exception 'Free token cannot use character image'; end if;
  if new.image_asset_id is not null and not exists(select 1 from public.media_assets a
   where a.id=new.image_asset_id and a.campaign_id=scene_campaign
    and a.slot in ('token','portrait') and a.visibility='private')
  then raise exception 'Free token image must belong to this campaign'; end if;
 end if;
 if tg_op='UPDATE' and (new.campaign_character_id is distinct from old.campaign_character_id
  or new.narrative_npc_id is distinct from old.narrative_npc_id)
 then raise exception 'Entity link is immutable'; end if;
 return new;
end $$;
create or replace function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
 language plpgsql stable set search_path='' as $$
declare settings jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}'::jsonb);
 gallery jsonb:=coalesce(p_sheet #> '{modules,token_state_v1,gallery}','[]'::jsonb);
 chosen text; downed boolean; desired uuid; owner_character uuid; player_sheet boolean;
begin
 select private.character_media_source(c),c.kind='player_character' into owner_character,player_sheet
  from public.campaign_characters c where c.id=p_character;
 select exists(select 1 from jsonb_array_elements(coalesce(p_sheet->'conditions','[]'::jsonb)) with ordinality c(value,ordinal)
  where coalesce(p_sheet #>> array['modules','condition_'||(c.ordinal-1)::text,'active'],'true')<>'false'
   and lower(coalesce(c.value->>'id','')||' '||coalesce(c.value->>'label','')) ~ '(ca[ií]do|morrendo)') into downed;
 downed:=downed or (coalesce(player_sheet,false) and (
  coalesce((p_sheet #>> '{resources,pv,current}')::numeric,1)<=0
  or coalesce((p_sheet #>> '{resources,sanidade,current}')::numeric,1)<=0));
 if downed then chosen:=settings->>'down_asset_id'; end if;
 if settings->'gallery' is null then
  if chosen is null and not downed and settings->>'in_combat'='true' then chosen:=settings->>'armed_asset_id'; end if;
  chosen:=coalesce(chosen,settings->>'normal_asset_id');
 end if;
 if chosen is null then
  select item->>'asset_id' into chosen from jsonb_array_elements(gallery) item
   where item->>'id'=coalesce(settings->>'active_id',settings->>'default_id') limit 1;
 end if;
 if chosen is null then
  select item->>'asset_id' into chosen from jsonb_array_elements(gallery) item
   where item->>'id'=settings->>'default_id' limit 1;
 end if;
 if chosen is null then chosen:=gallery->0->>'asset_id'; end if;
 begin desired:=chosen::uuid; exception when invalid_text_representation then return null; end;
 if exists(select 1 from public.media_assets a where a.id=desired and a.slot='token' and a.visibility='private'
   and (a.campaign_character_id=p_character or a.character_id=owner_character)) then return desired; end if;
 return null;
end $$;
create or replace function private.can_read_live_token_asset(p public.media_assets) returns boolean
 language sql stable security definer set search_path='' as $$
 select p.character_id is not null and p.slot='token' and p.visibility='private'
  and exists(select 1 from public.tabletop_tokens t
   join public.tabletop_scenes s on s.id=t.scene_id
   join public.campaign_characters cc on cc.id=t.campaign_character_id
   where t.automatic_image_asset_id=p.id and private.character_media_source(cc)=p.character_id
    and cc.campaign_id=s.campaign_id and private.can_view_tabletop_scene(s.id)
    and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)));
$$;
create or replace function public.copy_personal_character_as_npc(
 p_campaign_id uuid, p_character_id uuid, p_command_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 original public.characters%rowtype;
 target_id uuid;
 copied_sheet jsonb;
begin
 if actor is null or p_campaign_id is null or p_character_id is null or p_command_id is null
  or not private.account_ready() or not private.is_campaign_master(p_campaign_id) then
  raise exception 'Operação não autorizada';
 end if;

 select id into target_id from public.campaign_characters
  where campaign_id=p_campaign_id and kind='npc'
   and sheet_data #>> '{modules,npc_copy_v1,request_id}'=p_command_id::text;
 if target_id is not null then
  if not exists (
   select 1 from public.campaign_characters
    where id=target_id and source_character_id=p_character_id
  ) then raise exception 'Comando já utilizado para outra ficha'; end if;
  return target_id;
 end if;

 select * into original from public.characters
  where id=p_character_id and owner_id=actor for share;
 if not found then raise exception 'Ficha pessoal indisponível'; end if;

 copied_sheet := private.restore_npc_media(
  original.sheet_data #- '{modules,mesa_editor_v1,portrait_asset_id}'
   #- '{modules,token_state_v1,normal_asset_id}' #- '{modules,token_state_v1,armed_asset_id}'
   #- '{modules,token_state_v1,down_asset_id}',original.sheet_data,original.id,false);
 copied_sheet := pg_catalog.jsonb_set(copied_sheet,'{modules}',
  coalesce(copied_sheet->'modules','{}'::jsonb)
   || pg_catalog.jsonb_build_object('npc_copy_v1',
    pg_catalog.jsonb_build_object('request_id',p_command_id::text)),true);

 insert into public.campaign_characters
  (campaign_id,source_character_id,kind,name,notes,sheet_data)
 values (p_campaign_id,p_character_id,'npc',original.name,'',copied_sheet)
 on conflict do nothing returning id into target_id;

 if target_id is null then
  select id into target_id from public.campaign_characters
   where campaign_id=p_campaign_id and kind='npc'
    and source_character_id=p_character_id
    and sheet_data #>> '{modules,npc_copy_v1,request_id}'=p_command_id::text;
  if target_id is null then raise exception 'Não foi possível concluir a cópia'; end if;
  return target_id;
 end if;

 insert into public.content_instances(campaign_character_id,source_instance_id,data)
  select target_id,i.id,i.data from public.content_instances i
   where i.character_id=p_character_id;
 return target_id;
end $$;

-- A atualização aciona a sincronização de tokens da ficha já existente.
-- Entradas e escolhas personalizadas da galeria têm prioridade.
with restored as materialized (
 select npc.id,private.restore_npc_media(npc.sheet_data,original.sheet_data,original.id,
  -- A migração da galeria preencheu o original e o NPC na mesma transação.
  -- Preserva uma galeria vazia quando não há evidência desse preenchimento.
  npc.updated_at=original.updated_at and npc.created_at<npc.updated_at
  and not (coalesce(npc.sheet_data #> '{modules,token_state_v1}','{}') ?| array['normal_asset_id','armed_asset_id'])
  and not exists(select 1 from public.media_assets where campaign_character_id=npc.id and slot='token')) sheet
 from public.campaign_characters npc
 join public.characters original on original.id=private.character_media_source(npc)
 where npc.kind='npc'
)
update public.campaign_characters npc set sheet_data=restored.sheet from restored
 where npc.id=restored.id and npc.sheet_data is distinct from restored.sheet;

-- Algumas galerias já estavam corretas. Recalcula só a imagem automática dos
-- tokens desses NPCs, inclusive os que a recuperação acima não precisou editar.
with resolved as materialized (
 select npc.id,private.character_token_image(npc.id,npc.sheet_data) asset_id
 from public.campaign_characters npc
 where npc.kind='npc' and private.character_media_source(npc) is not null
)
update public.tabletop_tokens token set automatic_image_asset_id=resolved.asset_id from resolved
 where token.campaign_character_id=resolved.id and token.automatic_image_asset_id is distinct from resolved.asset_id;

create function private.detach_npc_media(p_sheet jsonb,p_assets text[]) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare state jsonb:=p_sheet #> '{modules,token_state_v1}'; gallery jsonb; field text;
begin
 if p_sheet #>> '{modules,mesa_editor_v1,portrait_asset_id}'=any(p_assets) then
  p_sheet:=p_sheet #- '{modules,mesa_editor_v1,portrait_asset_id}';
 end if;
 if state is null then return p_sheet; end if;
 foreach field in array array['normal_asset_id','armed_asset_id','down_asset_id'] loop
  if state->>field=any(p_assets) then state:=state-field; end if;
 end loop;
 if jsonb_typeof(state->'gallery')='array' then
  select coalesce(jsonb_agg(item order by position),'[]') into gallery
   from jsonb_array_elements(state->'gallery') with ordinality entry(item,position)
   where not (item->>'asset_id'=any(p_assets));
  if gallery is distinct from state->'gallery' then
   state:=state || jsonb_build_object('gallery',gallery);
   if not exists(select 1 from jsonb_array_elements(gallery) item where item->>'id'=state->>'default_id') then
    state:=state || jsonb_build_object('default_id',gallery->0->'id');
   end if;
   if not exists(select 1 from jsonb_array_elements(gallery) item where item->>'id'=state->>'active_id') then
    state:=state || jsonb_build_object('active_id',state->'default_id');
   end if;
  end if;
 end if;
 return jsonb_set(p_sheet,'{modules,token_state_v1}',state,true);
end $$;

create function private.clear_removed_npc_media() returns trigger
 language plpgsql security definer set search_path='' as $$
declare source_id uuid; assets text[];
begin
 if tg_table_name='characters' then
  source_id:=old.id;
  select array_agg(id::text) into assets from public.media_assets
   where character_id=source_id and slot in ('portrait','token');
 else
  source_id:=old.character_id;
  assets:=array[old.id::text];
 end if;
 if assets is not null then
  update public.campaign_characters npc set sheet_data=private.detach_npc_media(npc.sheet_data,assets)
   where npc.kind='npc' and npc.source_character_id=source_id
    and npc.sheet_data is distinct from private.detach_npc_media(npc.sheet_data,assets);
 end if;
 return old;
end $$;
create trigger clear_original_npc_media before delete on public.characters
 for each row execute function private.clear_removed_npc_media();
create trigger clear_removed_npc_asset before delete on public.media_assets
 for each row when (old.character_id is not null and old.slot in ('portrait','token'))
 execute function private.clear_removed_npc_media();

revoke all on function private.media_reference_uuid(text),private.character_media_source(public.campaign_characters),
 private.restore_npc_media(jsonb,jsonb,uuid,boolean),private.detach_npc_media(jsonb,text[]),
 private.clear_removed_npc_media() from public,anon,authenticated;
-- O trigger de integridade dos tokens também roda nos comandos dos mestres.
grant execute on function private.character_media_source(public.campaign_characters) to authenticated;

commit;
