begin;

create or replace function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
 language plpgsql stable set search_path='' as $$
declare settings jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}'::jsonb);
 normal_id uuid; variant_id uuid; desired uuid; downed boolean; player_sheet boolean;
begin
 select cc.kind='player_character' into player_sheet from public.campaign_characters cc where cc.id=p_character;
 begin normal_id:=nullif(settings->>'normal_asset_id','')::uuid;
 exception when invalid_text_representation then normal_id:=null; end;
 variant_id:=null;
 begin
  select exists(select 1 from jsonb_array_elements(coalesce(p_sheet->'conditions','[]'::jsonb)) with ordinality as c(value,ordinal)
   where coalesce(p_sheet #>> array['modules','condition_'||(c.ordinal-1)::text,'active'],'true')<>'false'
    and pg_catalog.lower(coalesce(c.value->>'id','')||' '||coalesce(c.value->>'label','')) ~ '(ca[ií]do|morrendo)') into downed;
  if coalesce(player_sheet,false) and (
   coalesce((p_sheet #>> '{resources,pv,current}')::numeric,1)<=0 or
   coalesce((p_sheet #>> '{resources,sanidade,current}')::numeric,1)<=0) then downed:=true; end if;
  if downed then variant_id:=nullif(settings->>'down_asset_id','')::uuid;
  elsif settings->>'in_combat'='true' then variant_id:=nullif(settings->>'armed_asset_id','')::uuid; end if;
 exception when invalid_text_representation then variant_id:=null;
 end;
 desired:=coalesce(variant_id,normal_id);
 if desired is not null and exists(select 1 from public.media_assets a where a.id=desired
  and (a.campaign_character_id=p_character or exists(
   select 1 from public.campaign_characters cc where cc.id=p_character
    and cc.link_state='live' and cc.source_character_id=a.character_id))
  and a.slot='token' and a.visibility='private') then return desired; end if;
 if normal_id is not null and exists(select 1 from public.media_assets a where a.id=normal_id
  and (a.campaign_character_id=p_character or exists(
   select 1 from public.campaign_characters cc where cc.id=p_character
    and cc.link_state='live' and cc.source_character_id=a.character_id))
  and a.slot='token' and a.visibility='private') then return normal_id; end if;
 return null;
end $$;
revoke all on function private.character_token_image(uuid,jsonb) from public,anon,authenticated;

create function public.resize_tabletop_token(p_token uuid,p_size numeric,p_revision bigint)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tabletop_tokens%rowtype; s public.tabletop_scenes%rowtype;
 cc public.campaign_characters%rowtype; master_access boolean;
begin
 if actor is null or not private.account_ready() or p_size is null or p_size<0.4 or p_size>3 or p_revision is null
 then raise exception 'Token size unavailable'; end if;
 select * into t from public.tabletop_tokens where id=p_token for update;
 if not found then raise exception 'Token size unavailable'; end if;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 select * into cc from public.campaign_characters where id=t.campaign_character_id;
 master_access:=private.is_campaign_master(s.campaign_id);
 if s.id is null or not private.can_view_tabletop_scene(s.id) or not (
  master_access or (cc.id is not null and cc.campaign_id=s.campaign_id
   and cc.kind='player_character' and cc.link_state='live' and cc.owner_id=actor
   and t.visibility='campaign' and s.status='active' and private.is_campaign_member(s.campaign_id)))
 then raise exception 'Token size unavailable'; end if;
 if t.revision<>p_revision then raise exception 'Token revision changed'; end if;
 update public.tabletop_tokens set size=p_size where id=t.id returning * into t;
 return t;
end $$;
revoke all on function public.resize_tabletop_token(uuid,numeric,bigint) from public,anon,authenticated;
grant execute on function public.resize_tabletop_token(uuid,numeric,bigint) to authenticated;

create or replace function public.set_my_tabletop_appearance(p_token uuid,p_mode text,p_revision bigint)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tabletop_tokens%rowtype; cc public.campaign_characters%rowtype;
 s public.tabletop_scenes%rowtype; c public.characters%rowtype; downed boolean;
begin
 if actor is null or not private.account_ready() or p_mode not in ('normal','combat','down')
 then raise exception 'Appearance unavailable'; end if;
 select * into t from public.tabletop_tokens where id=p_token for update;
 select * into cc from public.campaign_characters where id=t.campaign_character_id;
 select * into s from public.tabletop_scenes where id=t.scene_id;
 if t.id is null or t.revision<>p_revision or cc.id is null or cc.kind<>'player_character'
  or cc.link_state<>'live' or cc.owner_id<>actor or cc.campaign_id<>s.campaign_id
  or s.status<>'active' or not private.is_campaign_member(s.campaign_id)
  or not private.can_view_tabletop_scene(s.id)
 then raise exception 'Appearance unavailable'; end if;
 select * into c from public.characters where id=cc.source_character_id and owner_id=actor for update;
 if not found then raise exception 'Original unavailable'; end if;
 select exists(select 1 from jsonb_array_elements(private.tabletop_team_conditions(c.sheet_data)) condition
  where lower(coalesce(condition->>'id','')||' '||coalesce(condition->>'label','')) ~ '(ca[ií]do|morrendo)') into downed;
 downed:=downed or coalesce((c.sheet_data #>> '{resources,pv,current}')::numeric,1)<=0
  or coalesce((c.sheet_data #>> '{resources,sanidade,current}')::numeric,1)<=0;
 if (p_mode='down' and not downed) or (p_mode<>'down' and downed)
 then raise exception 'Appearance must follow the sheet resources and conditions'; end if;
 if p_mode<>'down' then
  update public.characters set sheet_data=jsonb_set(
   jsonb_set(c.sheet_data,'{modules,token_state_v1}',coalesce(c.sheet_data #> '{modules,token_state_v1}','{}'::jsonb),true),
   '{modules,token_state_v1,in_combat}',to_jsonb(p_mode='combat'),true) where id=c.id;
 end if;
 update public.tabletop_tokens set visual_state=case when p_mode='down' then 'down' else 'normal' end
  where id=t.id returning * into t;
 return t;
end $$;
revoke all on function public.set_my_tabletop_appearance(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.set_my_tabletop_appearance(uuid,text,bigint) to authenticated;

commit;
