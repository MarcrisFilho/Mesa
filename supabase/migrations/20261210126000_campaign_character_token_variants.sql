begin;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('mesa-token-variants','mesa-token-variants',false,5242880,array['image/webp','image/png','image/jpeg']);

create table private.character_token_files (
 id uuid primary key,
 link_id uuid references public.campaign_characters(id) on delete set null,
 uploader uuid not null,
 variant_id uuid not null,
 replaces boolean not null,
 name text not null check(char_length(name) between 1 and 80),
 state text not null default 'pending' check(state in ('pending','active','retired')),
 created_at timestamptz not null default now()
);
create index character_token_files_link_idx on private.character_token_files(link_id);
create index character_token_files_cleanup_idx on private.character_token_files(uploader,created_at) where state in ('pending','retired');

create table private.character_token_variants (
 id uuid primary key,
 link_id uuid not null references public.campaign_characters(id) on delete cascade,
 file_id uuid not null unique references private.character_token_files(id),
 name text not null check(char_length(name) between 1 and 80),
 creator uuid not null,
 master_created boolean not null,
 available boolean not null,
 created_at timestamptz not null default now(),
 unique(link_id,id)
);
create table private.character_token_selection (
 link_id uuid primary key references public.campaign_characters(id) on delete cascade,
 variant_id uuid not null,
 foreign key(link_id,variant_id) references private.character_token_variants(link_id,id) on delete cascade
);
alter table private.character_token_files enable row level security;
alter table private.character_token_variants enable row level security;
alter table private.character_token_selection enable row level security;
revoke all on private.character_token_files,private.character_token_variants,private.character_token_selection from public,anon,authenticated;

-- Realtime contains only invalidations directed at a single account. No variant IDs or filenames.
create table public.character_token_notices (
 viewer_id uuid not null,
 link_id uuid not null,
 revision bigint not null default 1,
 primary key(viewer_id,link_id)
);
alter table public.character_token_notices enable row level security;
revoke all on public.character_token_notices from public,anon,authenticated;
grant select on public.character_token_notices to authenticated;
alter publication supabase_realtime add table public.character_token_notices;

create function private.can_manage_character_variants(p_link uuid,p_master_only boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select private.account_ready() and exists(select 1 from public.campaign_characters cc
  where cc.id=p_link and cc.kind='player_character' and (
   private.is_campaign_master(cc.campaign_id) or (not p_master_only and cc.owner_id=auth.uid()
    and cc.link_state in ('live','legacy') and private.is_campaign_member(cc.campaign_id))));
$$;

create policy character_token_notices_read on public.character_token_notices for select to authenticated
 using(viewer_id=auth.uid() and private.can_manage_character_variants(link_id));

create function private.notify_character_variants(p_link uuid,p_player boolean) returns void
language sql security definer set search_path='' as $$
 insert into public.character_token_notices(viewer_id,link_id)
 select distinct u.viewer_id,cc.id from public.campaign_characters cc join public.campaigns c on c.id=cc.campaign_id
 cross join lateral (values(c.owner_id),(case when p_player then cc.owner_id end)) u(viewer_id)
 where cc.id=p_link and u.viewer_id is not null
 on conflict(viewer_id,link_id) do update set revision=public.character_token_notices.revision+1;
$$;

alter table public.tabletop_tokens add column variant_image_key uuid;

-- This scope is a campaign link. A personal original can be linked to several campaigns.
create table private.character_token_legacy_hidden (
 link_id uuid not null references public.campaign_characters(id) on delete cascade,
 entry_key text not null,
 primary key(link_id,entry_key)
);
alter table private.character_token_legacy_hidden enable row level security;
revoke all on private.character_token_legacy_hidden from public,anon,authenticated;

create function private.character_legacy_token_entries(settings jsonb)
returns table(entry_key text,choice text,name text,kind text,sort_order bigint,asset_id uuid)
language sql stable set search_path='' as $$
 with gallery as materialized (
  select item,ordinality from jsonb_array_elements(case when jsonb_typeof(settings->'gallery')='array'
   then settings->'gallery' else '[]'::jsonb end) with ordinality as items(item,ordinality)
 )
 select 'base','normal','Token base','base',coalesce((select ordinality+2 from gallery where item->>'id'='normal' order by ordinality limit 1),
  case when jsonb_typeof(settings->'gallery')='array' then 2147483646 else 0 end),private.media_reference_uuid(coalesce(
  (select item->>'asset_id' from gallery where item->>'id'='normal' order by ordinality limit 1),
  settings->>'normal_asset_id'))
 union all
 select 'combat','armed','Token de combate','combat',coalesce((select ordinality+2 from gallery where item->>'id'='armed' order by ordinality limit 1),
  case when jsonb_typeof(settings->'gallery')='array' then 2147483647 else 1 end),private.media_reference_uuid(coalesce(
  (select item->>'asset_id' from gallery where item->>'id'='armed' order by ordinality limit 1),
  settings->>'armed_asset_id'))
 union all
 select 'down',null,'Token caído','down',2::bigint,private.media_reference_uuid(settings->>'down_asset_id')
 union all
 select 'gallery:'||(item->>'id'),item->>'id',item->>'name','gallery',ordinality+2,
  private.media_reference_uuid(item->>'asset_id')
 from gallery where item->>'id' not in ('normal','armed') and item->>'name' is not null;
$$;

create function private.character_legacy_token_available(p_link uuid,p_key text) returns boolean
language sql stable set search_path='' as $$
 select not exists (select 1 from private.character_token_legacy_hidden where link_id=p_link and entry_key=p_key);
$$;

create function private.character_player_token_image(p_link uuid,p_source uuid,p_sheet jsonb,p_down boolean) returns uuid
language sql stable set search_path='' as $$
 select e.asset_id
 from private.character_legacy_token_entries(p_sheet #> '{modules,token_state_v1}') e
 join public.media_assets a on a.id=e.asset_id and a.slot='token' and a.visibility='private'
  and (a.campaign_character_id=p_link or a.character_id=p_source)
 where private.character_legacy_token_available(p_link,e.entry_key) and (e.kind<>'down' or p_down)
 order by case
  when e.kind='down' then 0
  when e.kind='combat' and not p_down and p_sheet #>> '{modules,token_state_v1,in_combat}'='true' then 1
  when e.choice=coalesce(p_sheet #>> '{modules,token_state_v1,active_id}',p_sheet #>> '{modules,token_state_v1,default_id}') then 2
  when e.choice=p_sheet #>> '{modules,token_state_v1,default_id}' then 3
  else 4 end,e.sort_order
 limit 1;
$$;

create or replace function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
 language plpgsql stable set search_path='' as $$
declare settings jsonb:=coalesce(p_sheet #> '{modules,token_state_v1}','{}'::jsonb);
 gallery jsonb:=coalesce(p_sheet #> '{modules,token_state_v1,gallery}','[]'::jsonb);
 chosen text; downed boolean; desired uuid; owner_character uuid; player_sheet boolean; creature_sheet boolean;
begin
 select private.character_media_source(c),c.kind='player_character',c.kind='creature' into owner_character,player_sheet,creature_sheet
  from public.campaign_characters c where c.id=p_character;
 downed:=private.character_token_is_down(p_sheet,player_sheet,creature_sheet);
 if player_sheet then
  return private.character_player_token_image(p_character,owner_character,p_sheet,downed);
 end if;
 if downed then
  select a.id into desired from public.media_assets a
   where a.id=private.media_reference_uuid(settings->>'down_asset_id') and a.slot='token' and a.visibility='private'
    and (a.campaign_character_id=p_character or a.character_id=owner_character);
  if desired is not null then return desired; end if;
 end if;
 if not downed and settings->>'in_combat'='true' then
  select item->>'asset_id' into chosen from jsonb_array_elements(gallery) item where item->>'id'='armed' limit 1;
  chosen:=coalesce(chosen,settings->>'armed_asset_id');
 end if;
 if settings->'gallery' is null then chosen:=coalesce(chosen,settings->>'normal_asset_id'); end if;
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

create function private.character_variant_image(p_link uuid,p_down boolean,p_sheet jsonb) returns uuid
language sql stable security definer set search_path='' as $$
 select v.file_id from private.character_token_selection active
 join private.character_token_variants v on v.id=active.variant_id and v.link_id=active.link_id
 where active.link_id=p_link and not p_down
  and not (p_sheet #>> '{modules,token_state_v1,in_combat}' is not distinct from 'true'
   and private.character_legacy_token_available(p_link,'combat') and exists(
    select 1 from private.character_legacy_token_entries(p_sheet #> '{modules,token_state_v1}') where kind='combat' and asset_id is not null));
$$;

create function private.character_variant_sheet(p_link uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when cc.link_state='live' then original.sheet_data else cc.sheet_data end
 from public.campaign_characters cc left join public.characters original on original.id=cc.source_character_id
 where cc.id=p_link;
$$;

create function private.derive_tabletop_character_variant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 new.variant_image_key:=private.character_variant_image(new.campaign_character_id,new.automatic_down,
  private.character_variant_sheet(new.campaign_character_id));
 return new;
end;
$$;
create trigger tabletop_character_variant before insert or update of automatic_down,automatic_image_asset_id,campaign_character_id
 on public.tabletop_tokens for each row execute function private.derive_tabletop_character_variant();

create function private.refresh_tabletop_character_variant(p_link uuid) returns void
language sql security definer set search_path='' as $$
 with source as materialized (
  select private.character_variant_sheet(p_link) as sheet
 ), media as materialized (
  select private.character_token_image(p_link,source.sheet) as legacy,
   private.character_variant_image(p_link,private.character_token_is_down(source.sheet,true,false),source.sheet) as variant
  from source
 )
 update public.tabletop_tokens t set automatic_image_asset_id=media.legacy,variant_image_key=media.variant
 from media where t.campaign_character_id=p_link and
  (t.automatic_image_asset_id,t.variant_image_key) is distinct from (media.legacy,media.variant);
$$;

create function private.refresh_character_variants_on_legacy_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare link uuid;
begin
 if new.sheet_data #> '{modules,token_state_v1}' is not distinct from old.sheet_data #> '{modules,token_state_v1}' then return new; end if;
 for link in select cc.id from public.campaign_characters cc where cc.kind='player_character' and
  ((tg_table_name='characters' and cc.link_state='live' and cc.source_character_id=new.id)
   or (tg_table_name='campaign_characters' and cc.link_state='legacy' and cc.id=new.id))
 loop
  -- A selection made in the original gallery is an explicit return to the sheet's appearance.
  if new.sheet_data #>> '{modules,token_state_v1,active_id}' is distinct from old.sheet_data #>> '{modules,token_state_v1,active_id}' then
   delete from private.character_token_selection where link_id=link;
  end if;
  perform private.refresh_tabletop_character_variant(link);
  perform private.notify_character_variants(link,true);
 end loop;
 return new;
end;
$$;
create trigger zz_character_variants_legacy after update of sheet_data on public.characters
 for each row execute function private.refresh_character_variants_on_legacy_change();
create trigger zz_character_variants_legacy after update of sheet_data on public.campaign_characters
 for each row execute function private.refresh_character_variants_on_legacy_change();

create function public.list_character_token_variants(p_link uuid default null,p_character uuid default null)
returns table(link_id uuid,campaign_name text,id uuid,name text,available boolean,kind text,origin text,active boolean,editable boolean,legacy_key text)
language sql stable security definer set search_path='' as $$
 with links as materialized (
  select cc.id, c.name as campaign, private.is_campaign_master(cc.campaign_id) as master,
   case when p_link is not null then
    case when cc.link_state='live' then original.sheet_data else cc.sheet_data end #> '{modules,token_state_v1}' end as settings
  from public.campaign_characters cc join public.campaigns c on c.id=cc.campaign_id
  left join public.characters original on original.id=cc.source_character_id and cc.link_state='live'
  where ((p_link is not null and p_character is null and cc.id=p_link) or
         (p_link is null and cc.source_character_id=p_character and cc.owner_id=auth.uid() and cc.link_state='live'))
    and private.can_manage_character_variants(cc.id)
 )
 select l.id,l.campaign,v.id,v.name,v.available,'variant',case when v.master_created then 'master' else 'player' end,
  s.variant_id is not distinct from v.id,l.master or v.creator=auth.uid() and not v.master_created,null::text
 from links l join private.character_token_variants v on v.link_id=l.id
 left join private.character_token_selection s on s.link_id=l.id
 where l.master or v.available
 union all
 select l.id,l.campaign,null,legacy.name,
  hidden.entry_key is null,legacy.kind,'sheet',
  hidden.entry_key is null and s.variant_id is null and
   legacy.choice=coalesce(l.settings->>'active_id',l.settings->>'default_id'),false,legacy.entry_key
 from links l
 left join private.character_token_selection s on s.link_id=l.id
 cross join lateral private.character_legacy_token_entries(l.settings) legacy
 left join private.character_token_legacy_hidden hidden on hidden.link_id=l.id and hidden.entry_key=legacy.entry_key
 where p_link is not null and (l.master or hidden.entry_key is null and (legacy.kind<>'gallery' or legacy.asset_id is not null));
$$;

create function public.set_character_legacy_token_availability(p_link uuid,p_key text,p_available boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.can_manage_character_variants(p_link,true) or p_available is null then
  raise exception 'Token unavailable' using errcode='42501';
 end if;
 perform 1 from public.campaign_characters where id=p_link for update;
 if not found or not exists (
  select 1 from private.character_legacy_token_entries(private.character_variant_sheet(p_link) #> '{modules,token_state_v1}')
  where entry_key=p_key
 ) then raise exception 'Token unavailable' using errcode='42501'; end if;
 if p_available then
  delete from private.character_token_legacy_hidden where link_id=p_link and entry_key=p_key;
 else
  insert into private.character_token_legacy_hidden(link_id,entry_key) values(p_link,p_key) on conflict do nothing;
 end if;
 if found then
  perform private.refresh_tabletop_character_variant(p_link);
  perform private.notify_character_variants(p_link,true);
 end if;
end;
$$;

create function public.list_tabletop_master_characters(p_campaign uuid)
returns table(id uuid,name text,player text) language sql stable security definer set search_path='' as $$
 select cc.id,coalesce(original.name,cc.name),coalesce(ma.display_name,'Jogador indisponível')
 from public.campaign_characters cc left join public.characters original on original.id=cc.source_character_id and cc.link_state='live'
 left join public.managed_accounts ma on ma.user_id=cc.owner_id
 where cc.campaign_id=p_campaign and cc.kind='player_character' and private.account_ready() and private.is_campaign_master(p_campaign)
 order by coalesce(original.name,cc.name),cc.id;
$$;

create function public.reserve_character_token_variant(p_link uuid,p_variant uuid,p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); entry private.character_token_variants; title text:=btrim(p_name); file uuid:=gen_random_uuid();
begin
 if not private.can_manage_character_variants(p_link) or title is null or char_length(title) not between 1 and 80
 then raise exception 'Token unavailable' using errcode='42501'; end if;
 perform 1 from public.campaign_characters where id=p_link for update;
 if p_variant is not null then
  select * into entry from private.character_token_variants where id=p_variant and link_id=p_link
   and (private.can_manage_character_variants(p_link,true) or creator=actor and not master_created and available);
  if not found then raise exception 'Token unavailable' using errcode='42501'; end if;
 end if;
 if (select count(*) from private.character_token_files where uploader=actor and link_id=p_link and state='pending' and created_at>now()-interval '1 hour')>=4
 then raise exception 'Há uploads em andamento para esta ficha.'; end if;
 insert into private.character_token_files(id,link_id,uploader,variant_id,replaces,name)
  values(file,p_link,actor,coalesce(p_variant,gen_random_uuid()),p_variant is not null,title);
 return file;
end;
$$;

create function private.can_upload_character_variant(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.character_token_files f where f.id::text=p_path and f.uploader=auth.uid()
  and f.state='pending' and f.created_at>now()-interval '1 hour' and private.can_manage_character_variants(f.link_id));
$$;
create policy mesa_variant_storage_select on storage.objects as restrictive for select to authenticated,anon
 using(bucket_id<>'mesa-token-variants');
create policy mesa_variant_storage_insert_guard on storage.objects as restrictive for insert to authenticated,anon
 with check(bucket_id<>'mesa-token-variants' or private.can_upload_character_variant(name));
create policy mesa_variant_storage_insert on storage.objects for insert to authenticated
 with check(bucket_id='mesa-token-variants' and private.can_upload_character_variant(name));
create policy mesa_variant_storage_update on storage.objects as restrictive for update to authenticated,anon
 using(bucket_id<>'mesa-token-variants') with check(bucket_id<>'mesa-token-variants');
create policy mesa_variant_storage_delete on storage.objects as restrictive for delete to authenticated,anon
 using(bucket_id<>'mesa-token-variants');

create function public.confirm_character_token_variant(p_link uuid,p_file uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); upload private.character_token_files; entry private.character_token_variants;
 master boolean:=private.can_manage_character_variants(p_link,true); visible boolean;
begin
 if not private.can_manage_character_variants(p_link) then raise exception 'Token unavailable' using errcode='42501'; end if;
 perform 1 from public.campaign_characters where id=p_link for update;
 select * into upload from private.character_token_files where id=p_file and link_id=p_link and uploader=actor for update;
 if not found then raise exception 'Token unavailable' using errcode='42501'; end if;
 if upload.state='active' then return upload.variant_id; end if;
 if upload.state<>'pending' or upload.created_at<=now()-interval '1 hour'
  or not exists(select 1 from storage.objects where bucket_id='mesa-token-variants' and name=p_file::text)
 then raise exception 'Upload indisponível.'; end if;
 select * into entry from private.character_token_variants where id=upload.variant_id and link_id=p_link;
 if found then
  if not (master or entry.creator=actor and not entry.master_created and entry.available) then raise exception 'Token unavailable' using errcode='42501'; end if;
  update private.character_token_variants set file_id=p_file,name=upload.name where id=entry.id;
  update private.character_token_files set state='retired' where id=entry.file_id;
  visible:=entry.available;
 elsif not upload.replaces then
  if (select count(*) from private.character_token_variants where link_id=p_link)>=60 then raise exception 'Limite de tokens atingido.'; end if;
  visible:=not master;
  insert into private.character_token_variants(id,link_id,file_id,name,creator,master_created,available)
   values(upload.variant_id,p_link,p_file,upload.name,actor,master,visible);
 else raise exception 'Token unavailable' using errcode='42501'; end if;
 update private.character_token_files set state='active' where id=p_file;
 if entry.id is not null then perform private.refresh_tabletop_character_variant(p_link); end if;
 perform private.notify_character_variants(p_link,visible);
 return upload.variant_id;
end;
$$;

create function private.retire_character_variant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update private.character_token_files set state='retired' where id=old.file_id;
 return old;
end;
$$;
create trigger retire_character_variant after delete on private.character_token_variants
 for each row execute function private.retire_character_variant();

create function public.manage_character_token_variant(p_link uuid,p_variant uuid,p_action text,p_name text default null,p_available boolean default null)
returns void language plpgsql security definer set search_path='' as $$
declare entry private.character_token_variants; prior private.character_token_variants; title text:=btrim(p_name);
 master boolean:=private.can_manage_character_variants(p_link,true); public_notice boolean;
begin
 if not private.can_manage_character_variants(p_link) or coalesce(p_action,'') not in ('select','rename','availability','delete','reset')
 then raise exception 'Token unavailable' using errcode='42501'; end if;
 perform 1 from public.campaign_characters where id=p_link for update;
 select v.* into prior from private.character_token_selection s join private.character_token_variants v on v.id=s.variant_id where s.link_id=p_link;
 if p_action='reset' then
  if prior.id is null or (not master and not prior.available) then return; end if;
  delete from private.character_token_selection where link_id=p_link;
  public_notice:=prior.available;
 else
  select * into entry from private.character_token_variants where id=p_variant and link_id=p_link and (master or available);
  if not found or (p_action in ('rename','delete') and not (master or entry.creator=auth.uid() and not entry.master_created))
   or (p_action='availability' and not master) then raise exception 'Token unavailable' using errcode='42501'; end if;
  public_notice:=entry.available;
  case p_action
   when 'select' then
    if prior.id=entry.id then return; end if;
    public_notice:=entry.available or coalesce(prior.available,false);
    insert into private.character_token_selection(link_id,variant_id) values(p_link,entry.id)
     on conflict(link_id) do update set variant_id=excluded.variant_id;
   when 'rename' then
    if title is null or char_length(title) not between 1 and 80 then raise exception 'Informe um nome válido.'; end if;
    if title=entry.name then return; end if;
    update private.character_token_variants set name=title where id=entry.id;
   when 'availability' then
    if p_available is null or p_available=entry.available then return; end if;
    public_notice:=true;
    update private.character_token_variants set available=p_available where id=entry.id;
    if not p_available and prior.id=entry.id then delete from private.character_token_selection where link_id=p_link; end if;
   when 'delete' then delete from private.character_token_variants where id=entry.id;
  end case;
 end if;
 if p_action in ('select','reset') or prior.id=entry.id and p_action in ('availability','delete') then
  perform private.refresh_tabletop_character_variant(p_link);
 end if;
 perform private.notify_character_variants(p_link,public_notice);
end;
$$;

-- Used by the authenticated Edge media resolver. Browser clients receive no direct Storage read capability.
create function public.can_render_character_variant(p_file uuid,p_scene uuid default null,p_variant uuid default null) returns boolean
language sql stable security definer set search_path='' as $$
 select private.account_ready() and (
  (p_scene is not null and p_variant is null and private.can_view_tabletop_scene(p_scene) and exists(
   select 1 from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
   where t.scene_id=p_scene and t.variant_image_key=p_file and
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
create function public.resolve_character_variant_preview(p_variant uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select v.file_id from private.character_token_variants v where v.id=p_variant
  and private.can_manage_character_variants(v.link_id) and (v.available or private.can_manage_character_variants(v.link_id,true));
$$;

create function public.claim_character_variant_cleanup(p_abandon uuid default null) returns setof uuid
language plpgsql security definer set search_path='' as $$
begin
 if not private.account_ready() then return; end if;
 if p_abandon is not null then
  update private.character_token_files set state='retired' where id=p_abandon and uploader=auth.uid() and state='pending';
 end if;
 return query select f.id from private.character_token_files f where
  (f.uploader=auth.uid() or private.can_manage_character_variants(f.link_id,true)) and
  (f.state='retired' and (f.created_at<=now()-interval '1 hour' or exists(
    select 1 from storage.objects o where o.bucket_id='mesa-token-variants' and o.name=f.id::text))
   or f.state='pending' and (f.link_id is null or f.created_at<=now()-interval '1 hour'))
  order by f.created_at limit 16;
end;
$$;
create function public.finish_character_variant_cleanup(p_files uuid[]) returns void
language sql security definer set search_path='' as $$
 delete from private.character_token_files f where f.id=any(p_files)
  and (f.state='retired' or f.state='pending' and (f.link_id is null or f.created_at<=now()-interval '1 hour'))
  and not exists(select 1 from storage.objects o where o.bucket_id='mesa-token-variants' and o.name=f.id::text);
$$;

create or replace function public.choose_my_tabletop_token(p_token uuid,p_choice text,p_revision bigint)
 returns public.tabletop_tokens language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.tabletop_tokens%rowtype; cc public.campaign_characters%rowtype;
 s public.tabletop_scenes%rowtype; c public.characters%rowtype;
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
 if p_choice is null or not exists(
  select 1 from private.character_legacy_token_entries(c.sheet_data #> '{modules,token_state_v1}') e
  where e.choice=p_choice and e.asset_id is not null and private.character_legacy_token_available(cc.id,e.entry_key))
 then raise exception 'Token unavailable'; end if;
 update public.characters set sheet_data=jsonb_set(c.sheet_data,'{modules,token_state_v1,active_id}',to_jsonb(p_choice),true)
  where id=c.id;
 select * into t from public.tabletop_tokens where id=p_token;
 return t;
end $$;
revoke all on function private.can_manage_character_variants(uuid,boolean),private.notify_character_variants(uuid,boolean),
 private.character_variant_image(uuid,boolean,jsonb),private.character_variant_sheet(uuid),private.derive_tabletop_character_variant(),
 private.refresh_tabletop_character_variant(uuid),private.refresh_character_variants_on_legacy_change(),
 private.retire_character_variant(),private.can_upload_character_variant(text),
 private.character_legacy_token_entries(jsonb),private.character_legacy_token_available(uuid,text),
 private.character_player_token_image(uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.can_upload_character_variant(text) to anon,authenticated;
grant execute on function private.can_manage_character_variants(uuid,boolean) to authenticated;

revoke all on function public.list_character_token_variants(uuid,uuid),public.reserve_character_token_variant(uuid,uuid,text),
 public.list_tabletop_master_characters(uuid),public.set_character_legacy_token_availability(uuid,text,boolean),
 public.confirm_character_token_variant(uuid,uuid),public.manage_character_token_variant(uuid,uuid,text,text,boolean),
 public.can_render_character_variant(uuid,uuid,uuid),public.resolve_character_variant_preview(uuid),
 public.claim_character_variant_cleanup(uuid),public.finish_character_variant_cleanup(uuid[]) from public,anon,authenticated;
grant execute on function public.list_character_token_variants(uuid,uuid),public.reserve_character_token_variant(uuid,uuid,text),
 public.list_tabletop_master_characters(uuid),public.set_character_legacy_token_availability(uuid,text,boolean),
 public.confirm_character_token_variant(uuid,uuid),public.manage_character_token_variant(uuid,uuid,text,text,boolean),
 public.can_render_character_variant(uuid,uuid,uuid),public.resolve_character_variant_preview(uuid),
 public.claim_character_variant_cleanup(uuid) to authenticated;
grant execute on function public.finish_character_variant_cleanup(uuid[]) to service_role;

commit;
