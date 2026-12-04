begin;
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

create or replace function private.sync_character_token_image() returns trigger
 language plpgsql security definer set search_path='' as $$
declare chosen uuid; link_row public.campaign_characters%rowtype;
begin
 if tg_table_name='characters' then
  if new.sheet_data is not distinct from old.sheet_data then return new; end if;
  update public.tabletop_tokens t set automatic_image_asset_id=private.character_token_image(cc.id,new.sheet_data)
   from public.campaign_characters cc where cc.source_character_id=new.id and cc.link_state='live'
    and t.campaign_character_id=cc.id
    and t.automatic_image_asset_id is distinct from private.character_token_image(cc.id,new.sheet_data);
 elsif tg_table_name='campaign_characters' then
  if new.link_state='live' or new.sheet_data is not distinct from old.sheet_data then return new; end if;
  chosen:=private.character_token_image(new.id,new.sheet_data);
  update public.tabletop_tokens set automatic_image_asset_id=chosen
   where campaign_character_id=new.id and automatic_image_asset_id is distinct from chosen;
 else
  select * into link_row from public.campaign_characters where id=new.campaign_character_id;
  if link_row.link_state='live' then
   select private.character_token_image(link_row.id,c.sheet_data) into chosen
    from public.characters c where c.id=link_row.source_character_id;
  else chosen:=private.character_token_image(link_row.id,link_row.sheet_data); end if;
  if chosen is not null then update public.tabletop_tokens set automatic_image_asset_id=chosen where id=new.id; end if;
 end if;
 return new;
end $$;
drop trigger character_token_image_sync on public.campaign_characters;
create trigger character_token_image_sync after update of sheet_data on public.campaign_characters
 for each row execute function private.sync_character_token_image();
with linked as (
 select c.id,c.kind,case when c.link_state='live' then original.sheet_data else c.sheet_data end as sheet
 from public.campaign_characters c left join public.characters original on original.id=c.source_character_id
 where exists(select 1 from public.tabletop_tokens t where t.campaign_character_id=c.id)
), visuals as materialized (
 select id,private.character_token_image(id,sheet) as asset
 from linked
)
update public.tabletop_tokens t set automatic_image_asset_id=v.asset
 from visuals v where t.campaign_character_id=v.id
  and t.automatic_image_asset_id is distinct from v.asset;

alter table public.tabletop_tokens drop column automatic_down;
drop function private.character_token_is_down(jsonb,boolean,boolean);
commit;
