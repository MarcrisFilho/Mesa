begin;

alter table public.tabletop_tokens add column automatic_down boolean not null default false;

create function private.character_token_is_down(p_sheet jsonb,p_player boolean,p_creature boolean) returns boolean
 language plpgsql immutable set search_path='' as $$
declare downed boolean; hp jsonb;
begin
 select exists(select 1 from jsonb_array_elements(coalesce(p_sheet->'conditions','[]'::jsonb)) with ordinality c(value,ordinal)
  where coalesce(p_sheet #>> array['modules','condition_'||(c.ordinal-1)::text,'active'],'true')<>'false'
   and lower(coalesce(c.value->>'id','')||' '||coalesce(c.value->>'label','')) ~ '(ca[ií]do|morrendo)') into downed;
 hp:=case when p_creature then coalesce(nullif(p_sheet #> '{modules,creature_v1,hp,current}','null'::jsonb),p_sheet #> '{resources,pv,current}')
  else p_sheet #> '{resources,pv,current}' end;
 return downed
  or case when jsonb_typeof(hp)='number' then hp::numeric<=0 else false end
  or case when p_player and jsonb_typeof(p_sheet #> '{resources,sanidade,current}')='number'
   then (p_sheet #>> '{resources,sanidade,current}')::numeric<=0 else false end;
end $$;
revoke all on function private.character_token_is_down(jsonb,boolean,boolean) from public,anon,authenticated;

create or replace function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
 language plpgsql stable set search_path='' as $$
declare settings jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}'::jsonb);
 gallery jsonb:=coalesce(p_sheet #> '{modules,token_state_v1,gallery}','[]'::jsonb);
 chosen text; downed boolean; desired uuid; owner_character uuid; player_sheet boolean; creature_sheet boolean;
begin
 select private.character_media_source(c),c.kind='player_character',c.kind='creature' into owner_character,player_sheet,creature_sheet
  from public.campaign_characters c where c.id=p_character;
 downed:=private.character_token_is_down(p_sheet,player_sheet,creature_sheet);
 if downed then
  select a.id into desired from public.media_assets a
   where a.id=private.media_reference_uuid(settings->>'down_asset_id') and a.slot='token' and a.visibility='private'
    and (a.campaign_character_id=p_character or a.character_id=owner_character);
  if desired is not null then return desired; end if;
 end if;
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
 if chosen is null and creature_sheet then chosen:=settings->>'normal_asset_id'; end if;
 begin desired:=chosen::uuid; exception when invalid_text_representation then return null; end;
 if exists(select 1 from public.media_assets a where a.id=desired and a.slot='token' and a.visibility='private'
   and (a.campaign_character_id=p_character or a.character_id=owner_character)) then return desired; end if;
 return null;
end $$;

create or replace function private.sync_character_token_image() returns trigger
 language plpgsql security definer set search_path='' as $$
declare linked public.campaign_characters%rowtype; source_sheet jsonb; chosen uuid; downed boolean;
begin
 if tg_table_name='characters' then
  if new.sheet_data is not distinct from old.sheet_data then return new; end if;
  with visuals as materialized (
   select c.id,private.character_token_image(c.id,new.sheet_data) as asset,
    private.character_token_is_down(new.sheet_data,true,false) as down
   from public.campaign_characters c where c.source_character_id=new.id and c.link_state='live'
  )
  update public.tabletop_tokens t set automatic_image_asset_id=v.asset,automatic_down=v.down
   from visuals v where t.campaign_character_id=v.id
    and (t.automatic_image_asset_id,t.automatic_down) is distinct from (v.asset,v.down);
  return new;
 end if;
 if tg_table_name='campaign_characters' then
  if new.sheet_data is not distinct from old.sheet_data and new.link_state is not distinct from old.link_state then return new; end if;
  if new.link_state='live' and old.link_state='live' then return new; end if;
  linked:=new;
 else
  select * into linked from public.campaign_characters where id=new.campaign_character_id;
  if not found then return new; end if;
 end if;
 if linked.link_state='live' then
  select c.sheet_data into source_sheet from public.characters c where c.id=linked.source_character_id;
 else source_sheet:=linked.sheet_data; end if;
 chosen:=private.character_token_image(linked.id,source_sheet);
 downed:=private.character_token_is_down(source_sheet,linked.kind='player_character',linked.kind='creature');
 update public.tabletop_tokens t set automatic_image_asset_id=chosen,automatic_down=downed
  where t.campaign_character_id=linked.id
   and (tg_table_name<>'tabletop_tokens' or t.id=new.id)
   and (t.automatic_image_asset_id,t.automatic_down) is distinct from (chosen,downed);
 return new;
end $$;
drop trigger character_token_image_sync on public.campaign_characters;
create trigger character_token_image_sync after update of sheet_data,link_state on public.campaign_characters
 for each row execute function private.sync_character_token_image();

with linked as (
 select c.id,c.kind,case when c.link_state='live' then original.sheet_data else c.sheet_data end as sheet
 from public.campaign_characters c left join public.characters original on original.id=c.source_character_id
 where exists(select 1 from public.tabletop_tokens t where t.campaign_character_id=c.id)
), visuals as materialized (
 select id,private.character_token_image(id,sheet) as asset,
  private.character_token_is_down(sheet,kind='player_character',kind='creature') as down
 from linked
)
update public.tabletop_tokens t set automatic_image_asset_id=v.asset,automatic_down=v.down
 from visuals v where t.campaign_character_id=v.id
  and (t.automatic_image_asset_id,t.automatic_down) is distinct from (v.asset,v.down);

commit;
