begin;

alter table public.tabletop_scenes add column combat_enabled boolean not null default false;
grant update(combat_enabled) on public.tabletop_scenes to authenticated;

create or replace function private.valid_document(kind text,data jsonb) returns boolean
 language plpgsql immutable set search_path='' as $$
declare gallery jsonb; checked jsonb:=data;
begin
 if kind='sheet' and data #> '{modules,token_state_v1,gallery}' is not null then
  gallery:=data #> '{modules,token_state_v1,gallery}';
  if jsonb_typeof(gallery)<>'array' then return false; end if;
  if exists(select 1 from jsonb_array_elements(gallery) item where jsonb_typeof(item)<>'object'
   or jsonb_typeof(item->'id')<>'string' or length(item->>'id') not between 1 and 80
   or jsonb_typeof(item->'name')<>'string' or length(trim(item->>'name')) not between 1 and 80
   or coalesce(item->>'asset_id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
   or (select count(*) from jsonb_object_keys(item))<>3) then return false; end if;
  if (select count(distinct item->>'id')<>count(*) from jsonb_array_elements(gallery) item) then return false; end if;
  checked:=data #- '{modules,token_state_v1,gallery}';
 end if;
 return coalesce(octet_length(data::text)<=262144 and private.contract_schema(kind) is not null
  and private.matches_schema(private.contract_schema(kind),checked),false);
end $$;

-- Migração sem mover arquivos: os três IDs antigos permanecem na ficha como
-- compatibilidade; a galeria passa a ser a fonte de verdade.
update public.characters c set sheet_data=jsonb_set(c.sheet_data,'{modules,token_state_v1}',
 coalesce(c.sheet_data #> '{modules,token_state_v1}','{}'::jsonb)||jsonb_build_object(
  'gallery',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'asset_id',v.asset))
   from (values ('normal','Normal',c.sheet_data #>> '{modules,token_state_v1,normal_asset_id}'),
    ('armed','Combate / Armado',c.sheet_data #>> '{modules,token_state_v1,armed_asset_id}')) v(id,name,asset)
   where v.asset is not null), '[]'::jsonb),
  'default_id',case when c.sheet_data #>> '{modules,token_state_v1,normal_asset_id}' is not null then 'normal'
   when c.sheet_data #>> '{modules,token_state_v1,armed_asset_id}' is not null then 'armed' else null end,
  'active_id',case when c.sheet_data #>> '{modules,token_state_v1,in_combat}'='true'
   and c.sheet_data #>> '{modules,token_state_v1,armed_asset_id}' is not null then 'armed'
   when c.sheet_data #>> '{modules,token_state_v1,normal_asset_id}' is not null then 'normal'
   else null end),true)
 where c.sheet_data #> '{modules,token_state_v1,gallery}' is null;
update public.campaign_characters c set sheet_data=jsonb_set(c.sheet_data,'{modules,token_state_v1}',
 coalesce(c.sheet_data #> '{modules,token_state_v1}','{}'::jsonb)||jsonb_build_object(
  'gallery',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'asset_id',v.asset))
   from (values ('normal','Normal',c.sheet_data #>> '{modules,token_state_v1,normal_asset_id}'),
    ('armed','Combate / Armado',c.sheet_data #>> '{modules,token_state_v1,armed_asset_id}')) v(id,name,asset)
   where v.asset is not null), '[]'::jsonb),
  'default_id',case when c.sheet_data #>> '{modules,token_state_v1,normal_asset_id}' is not null then 'normal'
   when c.sheet_data #>> '{modules,token_state_v1,armed_asset_id}' is not null then 'armed' else null end,
  'active_id',case when c.sheet_data #>> '{modules,token_state_v1,in_combat}'='true'
   and c.sheet_data #>> '{modules,token_state_v1,armed_asset_id}' is not null then 'armed'
   when c.sheet_data #>> '{modules,token_state_v1,normal_asset_id}' is not null then 'normal'
   else null end),true)
 where c.sheet_data #> '{modules,token_state_v1,gallery}' is null;

create or replace function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
 language plpgsql stable set search_path='' as $$
declare settings jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}'::jsonb);
 gallery jsonb:=coalesce(p_sheet #> '{modules,token_state_v1,gallery}','[]'::jsonb);
 chosen text; downed boolean; desired uuid; owner_character uuid; player_sheet boolean;
begin
 select source_character_id,kind='player_character' into owner_character,player_sheet
  from public.campaign_characters where id=p_character and link_state='live';
 if not found then select kind='player_character' into player_sheet from public.campaign_characters where id=p_character; end if;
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
revoke all on function private.character_token_image(uuid,jsonb) from public,anon,authenticated;

create or replace function private.valid_character_token_gallery(p_gallery jsonb,p_character uuid,p_source uuid) returns boolean
 language sql stable set search_path='' as $$
 select coalesce(jsonb_typeof(p_gallery)='array'
  and not exists(select 1 from jsonb_array_elements(p_gallery) item
   where jsonb_typeof(item)<>'object' or jsonb_typeof(item->'id')<>'string'
    or length(item->>'id') not between 1 and 80 or jsonb_typeof(item->'name')<>'string'
    or length(trim(item->>'name')) not between 1 and 80
    or not exists(select 1 from public.media_assets a where a.id::text=item->>'asset_id'
     and a.slot='token' and a.visibility='private'
     and (a.campaign_character_id=p_character or a.character_id=p_source)))
  and (select count(distinct item->>'id')=count(*) from jsonb_array_elements(p_gallery) item),false)
$$;
revoke all on function private.valid_character_token_gallery(jsonb,uuid,uuid) from public,anon,authenticated;

create function private.guard_character_token_gallery() returns trigger language plpgsql security definer set search_path='' as $$
declare gallery jsonb; source_id uuid; campaign_sheet_id uuid;
begin
 gallery:=new.sheet_data #> '{modules,token_state_v1,gallery}';
 if gallery is null then return new; end if;
 if tg_table_name='characters' then source_id:=new.id;
 else campaign_sheet_id:=new.id;source_id:=new.source_character_id; end if;
 if not private.valid_character_token_gallery(gallery,campaign_sheet_id,source_id)
 then raise exception 'Token gallery unavailable'; end if;
 if new.sheet_data #>> '{modules,token_state_v1,down_asset_id}' is not null and not exists(
  select 1 from public.media_assets a where a.id::text=new.sheet_data #>> '{modules,token_state_v1,down_asset_id}'
   and a.slot='token' and a.visibility='private'
   and (a.character_id=source_id or a.campaign_character_id=campaign_sheet_id))
 then raise exception 'Downed token unavailable'; end if;
 return new;
end $$;
create trigger character_gallery_guard after insert or update of sheet_data on public.characters
 for each row execute function private.guard_character_token_gallery();
create trigger campaign_character_gallery_guard after insert or update of sheet_data on public.campaign_characters
 for each row execute function private.guard_character_token_gallery();

-- A preservação de uma campanha copia imagens para novos IDs; remapeia também
-- a galeria, além dos três campos legados já tratados pela função anterior.
create or replace function private.remap_preserved_token_images() returns trigger
 language plpgsql security definer set search_path='' as $$
declare rec record; replacements jsonb; settings jsonb; gallery jsonb; field text;
begin
 if new.status<>'cleanup' or old.status<>'finalizing' then return new; end if;
 for rec in select c.id,c.sheet_data from public.campaign_deletion_characters m
  join public.characters c on c.id=m.target_id where m.job_id=new.id loop
  select coalesce(jsonb_object_agg(f.source_asset_id::text,f.target_asset_id::text),'{}'::jsonb)
   into replacements from public.campaign_deletion_files f where f.job_id=new.id
    and f.target_kind='character' and f.target_id=rec.id and f.target_asset_id is not null;
  settings:=rec.sheet_data #> '{modules,token_state_v1}';
  if settings is null then continue; end if;
  foreach field in array array['normal_asset_id','armed_asset_id','down_asset_id'] loop
   if replacements ? coalesce(settings->>field,'') then
    settings:=jsonb_set(settings,array[field],to_jsonb(replacements->>(settings->>field)),true); end if;
  end loop;
  if jsonb_typeof(settings->'gallery')='array' then
   select coalesce(jsonb_agg(case when replacements ? item->>'asset_id'
    then jsonb_set(item,'{asset_id}',to_jsonb(replacements->>(item->>'asset_id')),true)
    else item end order by ordinal),'[]'::jsonb) into gallery
    from jsonb_array_elements(settings->'gallery') with ordinality entries(item,ordinal);
   settings:=jsonb_set(settings,'{gallery}',gallery,true);
  end if;
  update public.characters set sheet_data=jsonb_set(rec.sheet_data,'{modules,token_state_v1}',settings,true)
   where id=rec.id;
 end loop;
 return new;
end $$;
revoke all on function private.remap_preserved_token_images() from public,anon,authenticated;

create or replace function public.set_campaign_character_token_setting(p_character uuid,p_field text,p_value text,p_revision bigint)
 returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); c public.campaign_characters%rowtype; gallery jsonb; state jsonb; value jsonb; saved bigint;
begin
 if actor is null or not private.account_ready() or p_field not in ('gallery','default_id','active_id','down_asset_id')
  or p_revision is null then raise exception 'Invalid token setting'; end if;
 select * into c from public.campaign_characters where id=p_character for update;
 if not found or c.revision<>p_revision or not (private.is_campaign_master(c.campaign_id) or
  (c.owner_id=actor and private.is_campaign_member(c.campaign_id))) then raise exception 'Token setting unavailable or stale'; end if;
 state:=coalesce(c.sheet_data #> '{modules,token_state_v1}','{}'::jsonb);
 gallery:=coalesce(state->'gallery','[]'::jsonb);
 if p_field='gallery' then
  begin value:=p_value::jsonb; exception when others then raise exception 'Invalid gallery'; end;
  if not private.valid_character_token_gallery(value,c.id,c.source_character_id) then raise exception 'Invalid gallery'; end if;
  state:=jsonb_set(state,'{gallery}',value,true);
  if not exists(select 1 from jsonb_array_elements(value) item where item->>'id'=state->>'default_id') then
   state:=jsonb_set(state,'{default_id}',coalesce(value->0->'id','null'::jsonb),true); end if;
  if not exists(select 1 from jsonb_array_elements(value) item where item->>'id'=state->>'active_id') then
   state:=jsonb_set(state,'{active_id}',coalesce(state->'default_id','null'::jsonb),true); end if;
 elsif p_field='down_asset_id' then
  if p_value is not null and not exists(select 1 from public.media_assets a where a.id::text=p_value
   and a.slot='token' and a.visibility='private' and (a.campaign_character_id=c.id or a.character_id=c.source_character_id))
   then raise exception 'Token image unavailable'; end if;
  state:=jsonb_set(state,'{down_asset_id}',coalesce(to_jsonb(p_value),'null'::jsonb),true);
 else
  if p_value is null or not exists(select 1 from jsonb_array_elements(gallery) item where item->>'id'=p_value)
   then raise exception 'Token unavailable'; end if;
  state:=jsonb_set(state,array[p_field],to_jsonb(p_value),true);
 end if;
 update public.campaign_characters set sheet_data=jsonb_set(c.sheet_data,'{modules,token_state_v1}',state,true)
  where id=c.id returning revision into saved;
 return saved;
end $$;
revoke all on function public.set_campaign_character_token_setting(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.set_campaign_character_token_setting(uuid,text,text,bigint) to authenticated;

create or replace function public.choose_my_tabletop_token(p_token uuid,p_choice text,p_revision bigint)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tabletop_tokens%rowtype; cc public.campaign_characters%rowtype;
 s public.tabletop_scenes%rowtype; c public.characters%rowtype; gallery jsonb;
begin
 select * into t from public.tabletop_tokens where id=p_token for update;
 select * into cc from public.campaign_characters where id=t.campaign_character_id;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 if actor is null or not private.account_ready() or t.id is null or t.revision<>p_revision
  or cc.kind<>'player_character' or cc.link_state<>'live' or cc.owner_id<>actor
  or cc.campaign_id<>s.campaign_id or s.status<>'active' or t.visibility<>'campaign'
  or not private.is_campaign_member(s.campaign_id) or not private.can_view_tabletop_scene(s.id)
 then raise exception 'Appearance unavailable'; end if;
 select * into c from public.characters where id=cc.source_character_id and owner_id=actor for update;
 gallery:=coalesce(c.sheet_data #> '{modules,token_state_v1,gallery}','[]'::jsonb);
 if p_choice is null or not exists(select 1 from jsonb_array_elements(gallery) item where item->>'id'=p_choice)
 then raise exception 'Token unavailable'; end if;
 update public.characters set sheet_data=jsonb_set(c.sheet_data,'{modules,token_state_v1,active_id}',to_jsonb(p_choice),true)
  where id=c.id;
 select * into t from public.tabletop_tokens where id=p_token;
 return t;
end $$;
revoke all on function public.choose_my_tabletop_token(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.choose_my_tabletop_token(uuid,text,bigint) to authenticated;

-- IDs de comandos expirados impedem que um retry gere outra rolagem/evento.
create table private.expired_dice_commands(actor_id uuid not null,command_id uuid not null,request_hash text not null,
 primary key(actor_id,command_id));
create table private.expired_tabletop_commands(actor_id uuid not null,command_id uuid not null,
 primary key(actor_id,command_id));
revoke all on private.expired_dice_commands,private.expired_tabletop_commands from public,anon,authenticated;
grant select on private.expired_dice_commands to service_role;

create or replace function private.trim_dice_history() returns trigger language plpgsql security definer set search_path='' as $$
declare scope_key text; expired_ids uuid[];
begin
 scope_key:=coalesce('personal:'||new.character_id::text,'sheet:'||new.campaign_character_id::text,
  'campaign:'||new.campaign_id::text,'actor:'||new.actor_id::text);
 perform pg_advisory_xact_lock(hashtextextended(scope_key,0));
 select array_agg(id) into expired_ids from (
  select id from public.dice_rolls r where
   coalesce('personal:'||r.character_id::text,'sheet:'||r.campaign_character_id::text,
    'campaign:'||r.campaign_id::text,'actor:'||r.actor_id::text)=scope_key
   order by created_at desc,id desc offset 5) older;
 insert into private.expired_dice_commands(actor_id,command_id,request_hash)
 select actor_id,command_id,request_hash from public.dice_rolls where id=any(expired_ids)
 on conflict do nothing;
 delete from public.dice_rolls r where r.id=any(expired_ids)
  and not exists(select 1 from public.tabletop_attack_requests q where q.attack_roll_id=r.id or q.damage_roll_id=r.id)
  and not exists(select 1 from public.encounter_participants p where p.initiative_roll_id=r.id)
  and not exists(select 1 from public.dice_rolls child where child.critical_source_roll_id=r.id)
  and not (r.action_type='attack' and r.result #>> '{details,critical,isCritical}'='true'
   and not exists(select 1 from public.dice_rolls child where child.critical_source_roll_id=r.id));
 return null;
end $$;
create trigger dice_rolls_trim after insert on public.dice_rolls for each row execute function private.trim_dice_history();
do $$ begin
 insert into private.expired_dice_commands(actor_id,command_id,request_hash)
 select actor_id,command_id,request_hash from public.dice_rolls where id in
  (select id from (select id,row_number() over(partition by
    coalesce('personal:'||character_id::text,'sheet:'||campaign_character_id::text,
     'campaign:'||campaign_id::text,'actor:'||actor_id::text) order by created_at desc,id desc) rank
    from public.dice_rolls) ranked where rank>5) on conflict do nothing;
 delete from public.dice_rolls r where r.id in
  (select id from (select id,row_number() over(partition by
    coalesce('personal:'||character_id::text,'sheet:'||campaign_character_id::text,
     'campaign:'||campaign_id::text,'actor:'||actor_id::text) order by created_at desc,id desc) rank
    from public.dice_rolls) ranked where rank>5)
  and not exists(select 1 from public.tabletop_attack_requests q where q.attack_roll_id=r.id or q.damage_roll_id=r.id)
  and not exists(select 1 from public.encounter_participants p where p.initiative_roll_id=r.id)
  and not exists(select 1 from public.dice_rolls child where child.critical_source_roll_id=r.id)
  and not (r.action_type='attack' and r.result #>> '{details,critical,isCritical}'='true');
end $$;

create or replace function private.trim_tabletop_events() returns trigger language plpgsql security definer set search_path='' as $$
declare expired_ids uuid[];
begin
 perform pg_advisory_xact_lock(hashtextextended('scene:'||new.scene_id::text,0));
 select array_agg(id) into expired_ids from (select id from public.tabletop_events
  where scene_id=new.scene_id order by created_at desc,id desc offset 5) older;
 insert into private.expired_tabletop_commands(actor_id,command_id)
 select actor_id,command_id from public.tabletop_events where id=any(expired_ids) on conflict do nothing;
 delete from public.tabletop_events where id=any(expired_ids);
 return null;
end $$;
create trigger tabletop_events_trim after insert on public.tabletop_events for each row execute function private.trim_tabletop_events();
insert into private.expired_tabletop_commands(actor_id,command_id)
 select actor_id,command_id from public.tabletop_events where id in
  (select id from (select id,row_number() over(partition by scene_id order by created_at desc,id desc) rank
   from public.tabletop_events) ranked where rank>5) on conflict do nothing;
delete from public.tabletop_events where id in
 (select id from (select id,row_number() over(partition by scene_id order by created_at desc,id desc) rank
  from public.tabletop_events) ranked where rank>5);

create or replace function public.expired_dice_command(p_actor uuid,p_command uuid) returns text
 language sql security definer stable set search_path='' as $$
 select request_hash from private.expired_dice_commands where actor_id=p_actor and command_id=p_command
$$;
revoke all on function public.expired_dice_command(uuid,uuid) from public,anon,authenticated;
grant execute on function public.expired_dice_command(uuid,uuid) to service_role;

create function private.reject_expired_dice_command() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.expired_dice_commands where actor_id=new.actor_id and command_id=new.command_id)
 then raise exception 'Roll command expired'; end if;
 return new;
end $$;
create trigger dice_rolls_expired_guard before insert on public.dice_rolls for each row execute function private.reject_expired_dice_command();
create function private.reject_expired_tabletop_command() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.expired_tabletop_commands where actor_id=new.actor_id and command_id=new.command_id)
 then raise exception 'Tabletop command expired'; end if;
 return new;
end $$;
create trigger tabletop_events_expired_guard before insert on public.tabletop_events for each row execute function private.reject_expired_tabletop_command();

do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime')
  and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime'
   and schemaname='public' and tablename='dice_rolls') then
  alter publication supabase_realtime add table public.dice_rolls;
 end if;
end $$;

commit;
