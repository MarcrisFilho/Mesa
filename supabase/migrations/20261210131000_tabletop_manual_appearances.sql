begin;

begin;

alter table public.tabletop_tokens
 add column manual_image_asset_id uuid references public.media_assets(id) on delete set null,
 add column manual_variant_image_key uuid;

create function private.tabletop_sheet_appearance_entries(p_link uuid)
returns table(entry_key text,name text,kind text,asset_id uuid)
language sql stable security definer set search_path='' as $$
 with source as (
  select cc.id,private.character_media_source(cc) personal,cc.kind,private.character_variant_sheet(cc.id) sheet
  from public.campaign_characters cc where cc.id=p_link
 ), settings as (
  select source.*,coalesce(sheet #> '{modules,token_state_v1}','{}'::jsonb) options from source
 )
 select distinct on (e.entry_key) e.entry_key,
  coalesce((select nullif(btrim(item->>'name'),'') from jsonb_array_elements(
   case when jsonb_typeof(s.options->'gallery')='array' then s.options->'gallery' else '[]'::jsonb end
  ) with ordinality g(item,pos) where item->>'id'=e.choice and private.media_reference_uuid(item->>'asset_id')=e.asset_id
   order by pos limit 1),nullif(btrim(e.name),''),'Token'),
  e.kind,a.id
 from settings s
 cross join lateral private.character_legacy_token_entries(
  case when s.kind='creature' and s.options->>'normal_asset_id' is null and s.sheet #>> '{modules,creature_v1,tokenId}' is not null
   then s.options || jsonb_build_object('normal_asset_id',s.sheet #>> '{modules,creature_v1,tokenId}') else s.options end
 ) e
 join public.media_assets a on a.id=e.asset_id and a.slot='token' and a.visibility='private'
   and (a.campaign_character_id=s.id or a.character_id=s.personal)
 order by e.entry_key,e.sort_order;
$$;

create function public.list_tabletop_token_appearances(p_link uuid,p_token uuid default null)
returns table(link_id uuid,campaign_name text,id uuid,name text,available boolean,kind text,origin text,
 active boolean,editable boolean,legacy_key text,manual boolean)
language sql stable security definer set search_path='' as $$
 with entity as materialized (
  select cc.id,cc.kind,c.name,private.character_variant_sheet(cc.id) sheet
  from public.campaign_characters cc join public.campaigns c on c.id=cc.campaign_id
  where cc.id=p_link and private.account_ready() and private.is_campaign_master(cc.campaign_id)
 ), effective as materialized (
  select e.*,coalesce(t.manual_variant_image_key,case when t.manual_image_asset_id is null then t.variant_image_key end,
    case when t.id is null then private.character_variant_image(e.id,private.character_token_is_down(e.sheet,true,false),e.sheet) end) as current_file,
   coalesce(t.manual_image_asset_id,case when e.kind='player_character' or t.automatic_down
    then coalesce(t.automatic_image_asset_id,t.image_asset_id) else coalesce(t.image_asset_id,t.automatic_image_asset_id) end,
    case when t.id is null then private.character_token_image(e.id,e.sheet) end) as current_asset,
   t.manual_variant_image_key is not null or t.manual_image_asset_id is not null as manual
  from entity e left join public.tabletop_tokens t on t.id=p_token and t.campaign_character_id=e.id
  where p_token is null or t.id is not null
 ), choices as (
  select e.id as link_id,e.name as campaign_name,null::uuid as id,l.name,
   e.kind<>'player_character' or private.character_legacy_token_available(e.id,l.entry_key) as available,
   l.kind,'sheet'::text as origin,e.current_file is null and coalesce(l.asset_id=e.current_asset,false) as active,
   false as editable,l.entry_key as legacy_key,e.manual
  from effective e cross join lateral private.tabletop_sheet_appearance_entries(e.id) l
  union all
  select e.id,e.name,v.id,v.name,v.available,'variant',case when v.master_created then 'master' else 'player' end,
   coalesce(v.file_id=e.current_file,false),true,null,e.manual
  from effective e join private.character_token_variants v on v.link_id=e.id
 )
 select * from choices order by case kind when 'base' then 0 when 'combat' then 1 when 'down' then 2 else 3 end,name,id;
$$;

create function public.set_tabletop_instance_appearance(p_token uuid,p_key text default null,p_variant uuid default null)
returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare t public.tabletop_tokens%rowtype; chosen uuid; file uuid;
begin
 select x.* into t from public.tabletop_tokens x join public.tabletop_scenes s on s.id=x.scene_id
 where x.id=p_token and private.account_ready() and private.is_campaign_master(s.campaign_id)
  and x.campaign_character_id is not null;
 if not found or num_nonnulls(p_key,p_variant)>1 then raise exception 'Aparência indisponível' using errcode='42501'; end if;
 if p_key is not null then
  select l.asset_id into chosen from private.tabletop_sheet_appearance_entries(t.campaign_character_id) l where l.entry_key=p_key;
  if chosen is null then raise exception 'Aparência indisponível' using errcode='42501'; end if;
 elsif p_variant is not null then
  select v.file_id into file from private.character_token_variants v where v.id=p_variant and v.link_id=t.campaign_character_id for share;
  if file is null then raise exception 'Aparência indisponível' using errcode='42501'; end if;
 end if;
 select * into t from public.tabletop_tokens where id=p_token and campaign_character_id=t.campaign_character_id for update;
 if not found or not exists(select 1 from public.tabletop_scenes s where s.id=t.scene_id and private.is_campaign_master(s.campaign_id))
 then raise exception 'Aparência indisponível' using errcode='42501'; end if;
 if (t.manual_image_asset_id,t.manual_variant_image_key) is not distinct from (chosen,file) then return t; end if;
 update public.tabletop_tokens set manual_image_asset_id=chosen,manual_variant_image_key=file where id=t.id returning * into t;
 return t;
end;
$$;

create function private.sync_tabletop_variant_override() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  update public.tabletop_tokens set manual_variant_image_key=null
  where campaign_character_id=old.link_id and manual_variant_image_key=old.file_id;
 elsif new.file_id<>old.file_id then
  update public.tabletop_tokens set manual_variant_image_key=new.file_id
  where campaign_character_id=old.link_id and manual_variant_image_key=old.file_id;
 end if;
 return null;
end;
$$;
create index tabletop_manual_variant_file_idx on public.tabletop_tokens(manual_variant_image_key) where manual_variant_image_key is not null;
create index tabletop_manual_token_image_idx on public.tabletop_tokens(manual_image_asset_id) where manual_image_asset_id is not null;
create trigger tabletop_override_variant_sync after delete or update of file_id on private.character_token_variants
 for each row execute function private.sync_tabletop_variant_override();

revoke all on function private.tabletop_sheet_appearance_entries(uuid),private.sync_tabletop_variant_override(),
 public.list_tabletop_token_appearances(uuid,uuid),public.set_tabletop_instance_appearance(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.list_tabletop_token_appearances(uuid,uuid),public.set_tabletop_instance_appearance(uuid,text,uuid) to authenticated;

create or replace function private.can_read_asset_before_encounters(p public.media_assets) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id)))
 or private.can_read_team_portrait(p)
 or exists(select 1 from public.clue_revelations r where r.media_asset_id=p.id
  and r.campaign_id=p.campaign_id and private.is_campaign_member(r.campaign_id)
  and (r.recipient_id is null or r.recipient_id=auth.uid()))
 or exists(select 1 from public.tabletop_scenes s where (s.map_asset_id=p.id or s.cover_asset_id=p.id)
  and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.image_asset_id=p.id and s.campaign_id=p.campaign_id and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' and private.can_read_tabletop_token_area(t.scene_id,t.x,t.y) or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.automatic_image_asset_id=p.id and t.campaign_character_id=p.campaign_character_id
   and private.can_view_tabletop_scene(s.id)
   and (t.visibility='campaign' and private.can_read_tabletop_token_area(t.scene_id,t.x,t.y) or private.is_campaign_master(s.campaign_id)))
 or exists(select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
  where t.manual_image_asset_id=p.id and p.slot='token' and private.can_view_tabletop_scene(s.id)
   and (private.is_campaign_master(s.campaign_id) or t.visibility='campaign' and private.can_read_tabletop_token_area(s.id,t.x,t.y)))
 or private.can_read_live_token_asset(p)
 or exists(select 1 from public.narrative_npcs n join public.tabletop_tokens t on t.narrative_npc_id=n.id
  join public.tabletop_scenes s on s.id=t.scene_id
  where p.id=n.portrait_asset_id and p.campaign_id=n.campaign_id
   and s.campaign_id=n.campaign_id and t.visibility='campaign' and t.name_visible and private.can_read_tabletop_token_area(s.id,t.x,t.y)
   and private.can_view_tabletop_scene(s.id)));
$$;

create or replace function public.can_render_character_variant(p_file uuid,p_scene uuid default null,p_variant uuid default null) returns boolean
language sql stable security definer set search_path='' as $$
 select private.account_ready() and (
  (p_scene is not null and p_variant is null and private.can_view_tabletop_scene(p_scene) and exists(
   select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
   where t.scene_id=p_scene and coalesce(t.manual_variant_image_key,case when t.manual_image_asset_id is null then t.variant_image_key end)=p_file and
    (private.is_campaign_master(s.campaign_id) or (t.visibility='campaign' and not exists(
     select 1 from public.tabletop_scene_fog f cross join lateral jsonb_each(f.areas) as area(id,rect)
     where f.scene_id=s.id and (rect->>'hidden')::boolean
      and t.x between (rect->>'x')::numeric and (rect->>'x')::numeric+(rect->>'width')::numeric
      and t.y between (rect->>'y')::numeric and (rect->>'y')::numeric+(rect->>'height')::numeric
    )))))
  or (p_scene is null and p_variant is not null and exists(
   select 1 from private.character_token_variants v where v.id=p_variant and v.file_id=p_file
    and private.can_manage_character_variants(v.link_id) and (v.available or private.can_manage_character_variants(v.link_id,true))))
 );
$$;

commit;
