begin;

-- Existing campaign sheets remain intact until their owner and master reconcile them.
alter table public.campaign_characters add column link_state text not null default 'legacy'
 check (link_state in ('legacy','live'));
alter table public.campaign_characters add constraint live_player_link_only
 check (link_state <> 'live' or (kind = 'player_character' and owner_id is not null
  and source_character_id is not null and sheet_data = '{}'::jsonb));
create index campaign_live_source_idx on public.campaign_characters(source_character_id)
 where link_state = 'live';

create or replace function private.guard_live_player_link() returns trigger
 language plpgsql set search_path = '' as $$
begin
 if tg_op = 'UPDATE' and old.link_state = 'live' and
  (new.link_state is distinct from old.link_state or new.owner_id is distinct from old.owner_id
   or new.source_character_id is distinct from old.source_character_id
   or new.campaign_id is distinct from old.campaign_id or new.kind is distinct from old.kind
   or new.sheet_data is distinct from old.sheet_data)
 then raise exception 'Live link is immutable'; end if;
 if new.link_state = 'live' and not exists (
  select 1 from public.characters c where c.id = new.source_character_id and c.owner_id = new.owner_id
 ) then raise exception 'Live link must reference its owner''s personal character'; end if;
 return new;
end $$;
create trigger guard_live_player_link before insert or update on public.campaign_characters
 for each row execute function private.guard_live_player_link();
revoke all on function private.guard_live_player_link() from public, anon, authenticated;

-- A linked original cannot disappear through a personal delete or account cleanup.
create or replace function private.guard_linked_personal_delete() returns trigger
 language plpgsql set search_path = '' as $$
begin
 if exists(select 1 from public.campaign_characters cc
  where cc.source_character_id = old.id and cc.link_state = 'live')
 then raise exception 'Remove the campaign links before deleting this character'; end if;
 return old;
end $$;
create trigger guard_linked_personal_delete before delete on public.characters
 for each row execute function private.guard_linked_personal_delete();
revoke all on function private.guard_linked_personal_delete() from public, anon, authenticated;

create or replace function public.join_campaign_by_code(p_code uuid,p_character_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();invite_row public.campaign_invites%rowtype;
 personal public.characters%rowtype;campaign_row public.campaigns%rowtype;
begin
 if actor is null or not private.account_ready()
  or not exists(select 1 from public.managed_accounts where user_id=actor and role='player')
 then raise exception 'Acesso não autorizado'; end if;
 select * into invite_row from public.campaign_invites where invite_code=p_code and is_active
  and expires_at>now() and uses<max_uses for update;
 if not found or (invite_row.recipient_id is not null and invite_row.recipient_id<>actor)
 then raise exception 'Convite indisponível'; end if;
 select * into campaign_row from public.campaigns where id=invite_row.campaign_id;
 if campaign_row.status='archived' or campaign_row.owner_id=actor then raise exception 'Campanha indisponível'; end if;
 select * into personal from public.characters where id=p_character_id and owner_id=actor;
 if not found then raise exception 'Personagem indisponível'; end if;
 if campaign_row.rule_pack='base' and personal.ruleset='base_survival' then raise exception 'Regras incompatíveis'; end if;
 if exists(select 1 from public.campaign_members where campaign_id=campaign_row.id and user_id=actor)
 then raise exception 'Você já participa desta campanha'; end if;
 insert into public.campaign_members(campaign_id,user_id) values(campaign_row.id,actor);
 insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,notes,sheet_data,link_state)
 values(campaign_row.id,actor,personal.id,'player_character',personal.name,'','{}'::jsonb,'live');
 update public.campaign_invites set uses=uses+1 where id=invite_row.id;
 return campaign_row.id;
end $$;

-- The master can administer only originals actually linked to their campaign.
create policy characters_select_linked_master on public.characters for select to authenticated using (
 private.account_ready() and exists(select 1 from public.campaign_characters cc
  where cc.source_character_id=characters.id and cc.owner_id=characters.owner_id and cc.link_state='live'
   and private.is_campaign_master(cc.campaign_id)));
create policy characters_update_linked_master on public.characters for update to authenticated
 using (private.account_ready() and exists(select 1 from public.campaign_characters cc
  where cc.source_character_id=characters.id and cc.owner_id=characters.owner_id and cc.link_state='live'
   and private.is_campaign_master(cc.campaign_id)))
 with check (private.account_ready() and exists(select 1 from public.campaign_characters cc
  where cc.source_character_id=characters.id and cc.owner_id=characters.owner_id and cc.link_state='live'
   and private.is_campaign_master(cc.campaign_id)));

-- Existing copies remain usable by their owner while reconciliation is pending.
create policy campaign_characters_update_legacy_owner on public.campaign_characters
 for update to authenticated using (private.account_ready() and link_state='legacy'
  and owner_id=auth.uid() and private.is_campaign_member(campaign_id))
 with check (private.account_ready() and link_state='legacy'
  and owner_id=auth.uid() and private.is_campaign_member(campaign_id));

create or replace function private.can_edit_sheet(p_personal uuid,p_campaign uuid) returns boolean
 language sql stable set search_path='' as $$
 select private.account_ready() and (
  exists(select 1 from public.characters c where c.id=p_personal and
   (c.owner_id=auth.uid() or exists(select 1 from public.campaign_characters cc
    where cc.source_character_id=c.id and cc.owner_id=c.owner_id and cc.link_state='live'
     and private.is_campaign_master(cc.campaign_id))))
  or exists(select 1 from public.campaign_characters c where c.id=p_campaign and
   (private.is_campaign_master(c.campaign_id) or
    (c.link_state='legacy' and c.owner_id=auth.uid() and private.is_campaign_member(c.campaign_id)))));
$$;

-- Row deletion removes only campaign state. Legacy copies need reconciliation first.
create or replace function public.unlink_campaign_character(p_link uuid) returns boolean
 language plpgsql security definer set search_path='' as $$
declare link_row public.campaign_characters%rowtype;
begin
 if not private.account_ready() then raise exception 'Acesso não autorizado'; end if;
 select * into link_row from public.campaign_characters where id=p_link for update;
 if not found then return true; end if;
 if link_row.kind<>'player_character' or not private.is_campaign_master(link_row.campaign_id)
 then raise exception 'Acesso não autorizado'; end if;
 if link_row.link_state<>'live' then raise exception 'Reconcilie a cópia antes de remover o vínculo'; end if;
 delete from public.campaign_characters where id=p_link;
 return true;
end $$;
revoke all on function public.unlink_campaign_character(uuid) from public,anon,authenticated;
grant execute on function public.unlink_campaign_character(uuid) to authenticated;

-- Resolve the token/link relationship without exposing another player's sheet row.
create or replace function private.can_read_live_token_asset(p public.media_assets) returns boolean
 language sql stable security definer set search_path='' as $$
 select p.character_id is not null and p.slot='token' and p.visibility='private'
  and exists(select 1 from public.tabletop_tokens t
   join public.tabletop_scenes s on s.id=t.scene_id
   join public.campaign_characters cc on cc.id=t.campaign_character_id
   where t.automatic_image_asset_id=p.id and cc.link_state='live'
    and cc.source_character_id=p.character_id and cc.owner_id=(select owner_id from public.characters where id=p.character_id)
    and cc.campaign_id=s.campaign_id and private.can_view_tabletop_scene(s.id)
    and (t.visibility='campaign' or private.is_campaign_master(s.campaign_id)));
$$;
revoke all on function private.can_read_live_token_asset(public.media_assets) from public,anon,authenticated;
grant execute on function private.can_read_live_token_asset(public.media_assets) to authenticated;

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
 or private.can_read_live_token_asset(p)
 or exists(select 1 from public.narrative_npcs n join public.tabletop_tokens t on t.narrative_npc_id=n.id
  join public.tabletop_scenes s on s.id=t.scene_id
  where p.id=n.portrait_asset_id and p.campaign_id=n.campaign_id
   and s.campaign_id=n.campaign_id and t.visibility='campaign' and t.name_visible
   and private.can_view_tabletop_scene(s.id)));
$$;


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
   where a.id=new.automatic_image_asset_id and (a.campaign_character_id=new.campaign_character_id or exists(
     select 1 from public.campaign_characters cc where cc.id=new.campaign_character_id
      and cc.link_state='live' and cc.source_character_id=a.character_id))
    and a.slot='token' and a.visibility='private')
  then raise exception 'Automatic image must be private and belong to this character'; end if;
 end if;
 if tg_op='UPDATE' and (new.campaign_character_id is distinct from old.campaign_character_id
  or new.narrative_npc_id is distinct from old.narrative_npc_id)
 then raise exception 'Entity link is immutable'; end if;
 return new;
end $$;


create or replace function private.character_token_image(p_character uuid,p_sheet jsonb) returns uuid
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
  and (a.campaign_character_id=p_character or exists(
   select 1 from public.campaign_characters cc where cc.id=p_character
    and cc.link_state='live' and cc.source_character_id=a.character_id))
  and a.slot='token' and a.visibility='private')
 then return desired; end if;
 if normal_id is not null and exists(select 1 from public.media_assets a where a.id=normal_id
  and (a.campaign_character_id=p_character or exists(
   select 1 from public.campaign_characters cc where cc.id=p_character
    and cc.link_state='live' and cc.source_character_id=a.character_id))
  and a.slot='token' and a.visibility='private')
 then return normal_id; end if;
 return null;
end $$;
revoke all on function private.character_token_image(uuid,jsonb) from public,anon,authenticated;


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
create trigger live_character_token_image_sync after update of sheet_data on public.characters
 for each row execute function private.sync_character_token_image();

create or replace function public.remove_campaign_member(p_campaign uuid,p_member uuid,p_command uuid)
returns public.campaign_events language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved public.campaign_events;
begin
 if actor is null or not private.account_ready() or not private.is_campaign_master(p_campaign) or p_member=actor
 then raise exception 'Sem permissão'; end if;
 select * into saved from public.campaign_events where actor_id=actor and command_id=p_command;
 if found then
  if saved.event_type<>'member_removed' or saved.campaign_id<>p_campaign or saved.entity_id<>p_member then raise exception 'Command reused'; end if;
  return saved;
 end if;
 perform 1 from public.campaigns where id=p_campaign for update;
 delete from public.campaign_members where campaign_id=p_campaign and user_id=p_member;
 if not found then raise exception 'Participante indisponível'; end if;
 delete from public.campaign_characters where campaign_id=p_campaign and owner_id=p_member and link_state='live';
 update public.campaign_characters set owner_id=null where campaign_id=p_campaign and owner_id=p_member and link_state='legacy';
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(p_campaign,actor,p_command,'member_removed','account',p_member,'{}','master') returning * into saved;
 return saved;
end $$;

create table private.reconcile_authorizations (
 transaction_id bigint not null, character_id uuid not null,
 primary key(transaction_id,character_id)
);
revoke all on private.reconcile_authorizations from public,anon,authenticated;
create function private.may_reconcile_personal(p_character uuid) returns boolean
 language sql volatile security definer set search_path='' as $$
 select exists(select 1 from private.reconcile_authorizations
  where transaction_id=pg_catalog.txid_current() and character_id=p_character);
$$;
revoke all on function private.may_reconcile_personal(uuid) from public,anon;
grant execute on function private.may_reconcile_personal(uuid) to authenticated,service_role;

create or replace function private.guard_standard_nex() returns trigger language plpgsql set search_path='' as $$
declare mode text; value numeric;
begin
 if tg_table_name='campaign_characters' then
  if new.link_state='live' then return new; end if;
 end if;
 -- Existing legacy rows remain untouched; new personal rows must use the v1 creator.
 if tg_op='INSERT' and tg_table_name='characters' and current_user<>'service_role'
    and (new.sheet_data->>'schema_version' is distinct from '1'
         or new.sheet_data #>> '{identity,nex}' is distinct from '5')
 then raise exception 'Standard characters start at NEX 5'; end if;
 -- A direct NEX edit stays forbidden even while switching to a manual/level profile.
 if tg_op='UPDATE' and current_user<>'service_role'
    and new.sheet_data #> '{identity,nex}' is distinct from old.sheet_data #> '{identity,nex}' then
  if tg_table_name<>'characters' or not private.may_reconcile_personal(new.id)
  then raise exception 'Use progression command'; end if;
 end if;
 if new.sheet_data->>'schema_version' is distinct from '1' then return new; end if;
 mode:=coalesce(new.sheet_data #>> '{modules,mesa_editor_v1,progression_mode}','nex');
 if mode<>'nex' then return new; end if;
 if new.sheet_data #> '{identity,nex}' is null or new.sheet_data #> '{identity,nex}'='null'::jsonb then return new; end if;
 value:=(new.sheet_data #>> '{identity,nex}')::numeric;
 if value not in (5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99) then raise exception 'Invalid standard NEX'; end if;
 return new;
end $$;

create or replace function private.validate_sheet_update() returns trigger
 language plpgsql set search_path='' as $$
declare checked_sheet jsonb; is_creature boolean:=false;
begin
 if tg_op='UPDATE' then
  if tg_table_name='campaign_characters' then
   if new.link_state='live' then new.revision:=old.revision+1; return new; end if;
  end if;
  new.revision:=old.revision+1;
  if new.sheet_data is not distinct from old.sheet_data then return new; end if;
  if old.sheet_data->>'schema_version'='1' and not new.sheet_data ? 'schema_version' then
   raise exception 'Schema downgrade forbidden';
  end if;
 end if;
 if tg_table_name='campaign_characters' then is_creature:=new.kind='creature'; end if;
 if is_creature then
  if pg_catalog.octet_length(new.sheet_data::text)>262144 or
   ((new.sheet_data #> '{modules,creature_v1}') is not null and
    not private.valid_creature_document(new.sheet_data #> '{modules,creature_v1}')) then
   raise exception 'Invalid creature sheet';
  end if;
  checked_sheet:=new.sheet_data;
  if checked_sheet #> '{modules,creature_v1}' is not null then
   checked_sheet:=pg_catalog.jsonb_set(checked_sheet,'{modules}',
    (checked_sheet->'modules')-'creature_v1',false);
  end if;
  if checked_sheet ? 'schema_version' and not private.valid_document('sheet',checked_sheet) then
   raise exception 'Invalid sheet contract';
  end if;
 elsif new.sheet_data ? 'schema_version' and not private.valid_document('sheet',new.sheet_data) then
  raise exception 'Invalid sheet contract';
 end if;
 return new;
end $$;


create table public.legacy_character_backups (
 id uuid primary key default gen_random_uuid(), link_id uuid not null unique,
 campaign_id uuid not null, owner_id uuid not null, original_id uuid not null,
 original_row jsonb not null, copied_row jsonb not null,
 original_instances jsonb not null, copied_instances jsonb not null,
 original_claims jsonb not null, copied_claims jsonb not null,
 original_assets jsonb not null, copied_assets jsonb not null,
 original_progression jsonb not null, copied_progression jsonb not null,
 decision text not null check(decision in ('preserve_original','adopt_copy')),
 confirmed_by uuid not null, created_at timestamptz not null default now()
);
alter table public.legacy_character_backups enable row level security;
create policy legacy_backups_read on public.legacy_character_backups for select to authenticated using (
 private.account_ready() and (owner_id=auth.uid() or private.is_campaign_master(campaign_id)));
revoke all on public.legacy_character_backups from public,anon,authenticated;
grant select on public.legacy_character_backups to authenticated;

create or replace function public.preview_legacy_character_link(p_link uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare link_row public.campaign_characters%rowtype; original public.characters%rowtype;
 copy_count integer; original_count integer; copy_assets integer; original_assets integer;
begin
 if not private.account_ready() then raise exception 'Acesso não autorizado'; end if;
 select * into link_row from public.campaign_characters where id=p_link and kind='player_character';
 if not found or not (private.is_campaign_master(link_row.campaign_id)
  or (link_row.owner_id=auth.uid() and private.is_campaign_member(link_row.campaign_id)))
 then raise exception 'Ficha indisponível'; end if;
 if link_row.link_state='live' then return jsonb_build_object('state','live'); end if;
 select * into original from public.characters where id=link_row.source_character_id
  and owner_id=link_row.owner_id;
 if not found then return jsonb_build_object('state','orphan','copy',to_jsonb(link_row),
  'reason','A ficha pessoal original ou o proprietário não está disponível. Nenhum dado será alterado.'); end if;
 select count(*) into copy_count from public.content_instances where campaign_character_id=p_link;
 select count(*) into original_count from public.content_instances where character_id=original.id;
 select count(*) into copy_assets from public.media_assets where campaign_character_id=p_link;
 select count(*) into original_assets from public.media_assets where character_id=original.id;
 return jsonb_build_object('state','legacy','copy',to_jsonb(link_row),
  'can_adopt',private.valid_document('sheet',link_row.sheet_data),
  'original',to_jsonb(original),'copy_instances',copy_count,'original_instances',original_count,
  'copy_assets',copy_assets,'original_assets',original_assets,
  'original_content',(select coalesce(jsonb_agg(jsonb_build_object(
   'type',i.data #>> '{snapshot,type}','name',i.data #>> '{snapshot,name}',
   'quantity',i.data->'quantity','state',i.data->'state') order by i.created_at),'[]'::jsonb)
   from public.content_instances i where i.character_id=original.id),
  'copy_content',(select coalesce(jsonb_agg(jsonb_build_object(
   'type',i.data #>> '{snapshot,type}','name',i.data #>> '{snapshot,name}',
   'quantity',i.data->'quantity','state',i.data->'state') order by i.created_at),'[]'::jsonb)
   from public.content_instances i where i.campaign_character_id=p_link),
  'backup_exists',exists(select 1 from public.legacy_character_backups where link_id=p_link));
end $$;
revoke all on function public.preview_legacy_character_link(uuid) from public,anon,authenticated;
grant execute on function public.preview_legacy_character_link(uuid) to authenticated;

create or replace function public.confirm_legacy_link_reconciliation(
 p_link uuid,p_copy_revision bigint,p_original_revision bigint,p_decision text,p_confirm boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare link_row public.campaign_characters%rowtype; original public.characters%rowtype;
begin
 if not private.account_ready() or p_confirm is not true or p_decision is null
  or p_decision not in ('preserve_original','adopt_copy')
 then raise exception 'Confirmação explícita necessária'; end if;
 select * into link_row from public.campaign_characters where id=p_link for update;
 if not found then raise exception 'Cópia indisponível'; end if;
 if link_row.link_state='live' then
  if exists(select 1 from public.legacy_character_backups where link_id=p_link and decision=p_decision)
  then return link_row.source_character_id; end if;
  raise exception 'Vínculo já convertido';
 end if;
 if link_row.kind<>'player_character' or link_row.owner_id is null or
  not (private.is_campaign_master(link_row.campaign_id)
   or (link_row.owner_id=auth.uid() and private.is_campaign_member(link_row.campaign_id)))
 then raise exception 'Acesso não autorizado'; end if;
 select * into original from public.characters where id=link_row.source_character_id
  and owner_id=link_row.owner_id for update;
 if not found then raise exception 'Original indisponível; preserve a cópia para análise manual'; end if;
 if link_row.revision<>p_copy_revision or original.revision<>p_original_revision
 then raise exception 'Ficha alterada; compare novamente antes de confirmar'; end if;
 if exists(select 1 from public.content_instances i where i.source_instance_id in
  (select id from public.content_instances where campaign_character_id=p_link)
  and i.campaign_character_id is distinct from p_link)
 then raise exception 'Instâncias externas dependem da cópia; análise manual necessária'; end if;
 insert into public.legacy_character_backups(link_id,campaign_id,owner_id,original_id,
  original_row,copied_row,original_instances,copied_instances,original_claims,copied_claims,
  original_assets,copied_assets,original_progression,copied_progression,decision,confirmed_by)
 values(p_link,link_row.campaign_id,link_row.owner_id,original.id,
  to_jsonb(original),to_jsonb(link_row),
  (select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from public.content_instances i where i.character_id=original.id),
  (select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from public.content_instances i where i.campaign_character_id=p_link),
  (select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from public.official_ritual_claims c where c.character_id=original.id),
  (select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from public.official_ritual_claims c where c.campaign_character_id=p_link),
  (select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from public.media_assets a where a.character_id=original.id),
  (select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from public.media_assets a where a.campaign_character_id=p_link),
  (select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) from public.progression_events e where e.character_id=original.id),
  (select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) from public.progression_events e where e.campaign_character_id=p_link),
  p_decision,auth.uid());
 -- Keep files under the personal character even when its current portrait/token differs.
 update public.media_assets set character_id=original.id,campaign_character_id=null
  where campaign_character_id=p_link;
 if p_decision='adopt_copy' then
  if not private.valid_document('sheet',link_row.sheet_data) then
   raise exception 'Cópia incompatível; preservação manual necessária'; end if;
  if exists(select 1 from public.content_instances i where i.source_instance_id in
   (select id from public.content_instances where character_id=original.id)
   and i.character_id is distinct from original.id)
  then raise exception 'Instâncias externas dependem do original; análise manual necessária'; end if;
  delete from public.content_instances where character_id=original.id;
  update public.content_instances set character_id=original.id,campaign_character_id=null,
   source_creation_id=null,source_revision=null,
   source_instance_id=case when source_instance_id in
    (select id from public.content_instances where campaign_character_id=p_link)
    then source_instance_id else null end
   where campaign_character_id=p_link;
  update public.official_ritual_claims set character_id=original.id,campaign_character_id=null
   where campaign_character_id=p_link;
  delete from public.progression_events where character_id=original.id;
  update public.progression_events set character_id=original.id,campaign_character_id=null,campaign_id=null
   where campaign_character_id=p_link;
  insert into private.reconcile_authorizations(transaction_id,character_id)
   values(pg_catalog.txid_current(),original.id);
  update public.characters set name=link_row.name,concept=left(link_row.notes,1000),
   sheet_data=link_row.sheet_data where id=original.id;
  delete from private.reconcile_authorizations where transaction_id=pg_catalog.txid_current()
   and character_id=original.id;
 else
  delete from public.content_instances where campaign_character_id=p_link;
 end if;
 -- The adopt path changed the original above; use its committed-in-transaction sheet.
 select * into original from public.characters where id=original.id;
 update public.campaign_characters set link_state='live',sheet_data='{}'::jsonb,notes=''
  where id=p_link;
 update public.tabletop_tokens set automatic_image_asset_id=private.character_token_image(p_link,original.sheet_data)
  where campaign_character_id=p_link
   and automatic_image_asset_id is distinct from private.character_token_image(p_link,original.sheet_data);
 return original.id;
end $$;
revoke all on function public.confirm_legacy_link_reconciliation(uuid,bigint,bigint,text,boolean) from public,anon,authenticated;
grant execute on function public.confirm_legacy_link_reconciliation(uuid,bigint,bigint,text,boolean) to authenticated;

create or replace function public.claim_official_ritual(p_personal uuid,p_campaign_character uuid,p_ritual_id text,p_element text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_sheet jsonb;v_campaign uuid;v_nex integer;v_step integer;v_circle integer;v_count integer;v_id uuid;v_element text;r public.official_rituals%rowtype;v_snapshot jsonb;v_instance jsonb;
begin
 if pg_catalog.num_nonnulls(p_personal,p_campaign_character)<>1 or not private.account_ready() or auth.uid() is null then raise exception 'Acesso não autorizado'; end if;
 if p_personal is not null then
  select c.sheet_data into v_sheet from public.characters c where c.id=p_personal and (c.owner_id=auth.uid() or exists(
   select 1 from public.campaign_characters cc where cc.source_character_id=c.id
    and cc.owner_id=c.owner_id and cc.link_state='live'
    and private.is_campaign_master(cc.campaign_id))) for update;
 else
  select c.sheet_data,c.campaign_id into v_sheet,v_campaign from public.campaign_characters c where c.id=p_campaign_character for update;
  if not found or not (private.is_campaign_master(v_campaign) or exists(
   select 1 from public.campaign_characters cc where cc.id=p_campaign_character
    and cc.link_state='legacy' and cc.owner_id=auth.uid()
    and private.is_campaign_member(cc.campaign_id)))
  then raise exception 'Ficha indisponível'; end if;
 end if;
 if not found or v_sheet->>'schema_version' is distinct from '1' or v_sheet #>> '{identity,class,id}' is distinct from 'ocultista' then raise exception 'Seleção oficial indisponível para esta ficha'; end if;
 select * into r from public.official_rituals where id=p_ritual_id;
 if not found then raise exception 'Ritual inexistente'; end if;
 if r.element='Medo' then raise exception 'Pré-requisitos de Medo ainda não validados para seleção automática'; end if;
 if r.element='Varia' then
  if p_element is null or not (r.data->'elementos' ? p_element) then raise exception 'Escolha um elemento válido'; end if;
  v_element:=p_element;
 else
  if p_element is not null and p_element<>r.element then raise exception 'Elemento inválido'; end if;
  v_element:=r.element;
 end if;
 select i.id into v_id from public.content_instances i
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
  and i.data #>> '{snapshot,origin,id}'='official-ritual:'||r.id
  and i.data #>> '{state,selected_element}'=v_element
 limit 1;
 if found then return v_id; end if;
 if pg_catalog.jsonb_typeof(v_sheet->'rules') is distinct from 'object' then raise exception 'Regras da ficha indisponíveis'; end if;
 v_nex:=(v_sheet #>> '{identity,nex}')::integer;
 v_step:=pg_catalog.array_position(array[5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99],v_nex);
 if v_step is null then raise exception 'NEX padrão não confirmado'; end if;
 v_circle:=case when v_nex>=85 then 4 when v_nex>=55 then 3 when v_nex>=25 then 2 else 1 end;
 if r.circle>v_circle then raise exception 'Círculo ainda indisponível'; end if;
 -- Rituais personalizados já aprendidos também ocupam uma vaga do registro
 -- geral desta ficha. Instâncias de itens não são rituais conhecidos.
 select count(*) into v_count from public.content_instances i
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
   and i.data #>> '{snapshot,type}'='ritual';
 if v_count>=v_step+2 then raise exception 'Limite de rituais conhecidos atingido neste NEX'; end if;
 v_snapshot:=pg_catalog.jsonb_build_object(
  'schema_version',1,'name',r.name,'type','ritual','description',r.data->>'descricao','element',pg_catalog.lower(v_element),
  'secondary_elements','[]'::jsonb,'rules',v_sheet->'rules',
  'origin',pg_catalog.jsonb_build_object('id','official-ritual:'||r.id,'version','1','label',r.name,'source','official_rituals'),
  'mechanics',pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('circle',r.circle,'execution',r.data->>'execucao',
   'range',r.data->>'alcance','target',r.data->>'alvo_ou_area','duration',r.data->>'duracao','resistance',r.data->>'resistencia',
   'properties',pg_catalog.jsonb_build_object('catalog_id',r.id),
   'extensions',pg_catalog.jsonb_build_object('catalog_json',r.data::text))),
  'effects','[]'::jsonb);
 v_instance:=pg_catalog.jsonb_build_object('schema_version',1,'snapshot',v_snapshot,'quantity',1,'equipped',false,
  'state',pg_catalog.jsonb_build_object('selected_element',v_element),'modifications','[]'::jsonb,'curses','[]'::jsonb,
  'adjustments','[]'::jsonb,'notes','');
 if not private.valid_document('instance',v_instance) then raise exception 'Ritual incompatível com a ficha'; end if;
 insert into public.content_instances(character_id,campaign_character_id,data) values(p_personal,p_campaign_character,v_instance) returning id into v_id;
 insert into public.official_ritual_claims(character_id,campaign_character_id,ritual_id,instance_id,selected_element)
 values(p_personal,p_campaign_character,r.id,v_id,v_element);
 return v_id;
end$$;

create or replace function public.begin_campaign_deletion(p_actor uuid,p_campaign uuid,p_name text,p_revision bigint,p_command uuid)
returns public.campaign_deletion_jobs language plpgsql security invoker set search_path='' as $$
declare saved public.campaign_deletion_jobs%rowtype;campaign_row public.campaigns%rowtype;
 role_name text;new_job uuid;planned_count integer;
begin
 if p_actor is null or p_campaign is null or p_command is null or p_name is null or p_revision is null
 then raise exception 'Invalid deletion request'; end if;
 select role into role_name from public.managed_accounts
 where user_id=p_actor and active and not must_change_password;
 if role_name is null or role_name not in ('admin','master') then raise exception 'Master required'; end if;
 select * into saved from public.campaign_deletion_jobs where campaign_id=p_campaign;
 if found then
  if saved.owner_id<>p_actor then raise exception 'Deletion unavailable'; end if;
  return saved;
 end if;
 select * into campaign_row from public.campaigns where id=p_campaign;
 if not found or campaign_row.owner_id<>p_actor or campaign_row.name<>p_name
  or campaign_row.revision<>p_revision then raise exception 'Campaign or revision changed'; end if;
 perform private.lock_campaign_deletion_sources(p_campaign);
 select * into campaign_row from public.campaigns where id=p_campaign;
 if not found or campaign_row.owner_id<>p_actor or campaign_row.name<>p_name
  or campaign_row.revision<>p_revision then raise exception 'Campaign or revision changed'; end if;
 if exists(select 1 from public.campaign_characters cc
  left join public.managed_accounts a on a.user_id=cc.owner_id
  left join public.characters original on original.id=cc.source_character_id
  where cc.campaign_id=p_campaign and cc.kind='player_character'
   -- Uma conta master/admin também pode ser dona de personagem jogável.
   -- O vínculo legítimo depende de owner_id + kind, não do papel do usuário.
   and (cc.owner_id is null or a.user_id is null
    or (original.id is not null and original.owner_id<>cc.owner_id)))
 then raise exception 'Player character owner is ambiguous'; end if;
 if exists(select 1 from public.campaign_characters cc where cc.campaign_id=p_campaign
   and cc.kind='player_character' and cc.sheet_data ? 'schema_version'
   and not private.valid_document('sheet',cc.sheet_data))
 then raise exception 'Player sheet contract is invalid'; end if;
 if exists(select 1 from public.content_instances i
   join public.campaign_characters cc on cc.id=i.campaign_character_id
   left join public.creations cr on cr.id=i.source_creation_id
   where cc.campaign_id=p_campaign and cc.kind='player_character' and i.source_creation_id is not null
    and not (cr.campaign_id=p_campaign or (cr.campaign_id is null and cr.author_id=cc.owner_id)))
 then raise exception 'Inventory source belongs to another owner or campaign'; end if;
 -- Não alterar vínculos externos à campanha por ON DELETE SET NULL.
 if exists(select 1 from public.content_instances outside_instance
   join public.content_instances source_instance on source_instance.id=outside_instance.source_instance_id
   join public.campaign_characters cc on cc.id=source_instance.campaign_character_id
   where cc.campaign_id=p_campaign and (outside_instance.character_id is not null
    or outside_instance.campaign_character_id not in (select id from public.campaign_characters where campaign_id=p_campaign)))
 or exists(select 1 from public.content_instances i join public.creations cr on cr.id=i.source_creation_id
   where cr.campaign_id=p_campaign and (i.character_id is not null
    or i.campaign_character_id not in (select id from public.campaign_characters where campaign_id=p_campaign)))
 or exists(select 1 from public.creation_shares sh join public.creations cr on cr.id=sh.creation_id
   where cr.campaign_id=p_campaign and sh.campaign_id<>p_campaign)
 or exists(select 1 from public.creations cr join public.creation_shares sh on sh.id=cr.source_share_id
   where sh.campaign_id=p_campaign and cr.campaign_id is distinct from p_campaign)
 or exists(select 1 from public.encounter_participants ep join public.campaign_characters cc on cc.id=ep.campaign_character_id
   join public.campaign_encounters e on e.id=ep.encounter_id
   where cc.campaign_id=p_campaign and e.campaign_id<>p_campaign)
 or exists(select 1 from public.campaign_characters outside_character
   join public.creations cr on cr.id=outside_character.source_creation_id
   where cr.campaign_id=p_campaign and outside_character.campaign_id<>p_campaign)
 or exists(select 1 from public.tabletop_scenes outside_scene
   join public.media_assets asset on asset.id=outside_scene.map_asset_id
   where outside_scene.campaign_id<>p_campaign and (asset.campaign_id=p_campaign
    or asset.campaign_character_id in (select id from public.campaign_characters where campaign_id=p_campaign)
    or asset.creation_id in (select id from public.creations where campaign_id=p_campaign)))
 or exists(select 1 from public.campaign_clues outside_clue
   join public.media_assets asset on asset.id=outside_clue.media_asset_id
   where outside_clue.campaign_id<>p_campaign and (asset.campaign_id=p_campaign
    or asset.campaign_character_id in (select id from public.campaign_characters where campaign_id=p_campaign)
    or asset.creation_id in (select id from public.creations where campaign_id=p_campaign)))
 or exists(select 1 from public.tabletop_tokens outside_token
   join public.tabletop_scenes scene on scene.id=outside_token.scene_id
   join public.media_assets asset on asset.id=outside_token.image_asset_id
   where scene.campaign_id<>p_campaign and (asset.campaign_id=p_campaign
    or asset.campaign_character_id in (select id from public.campaign_characters where campaign_id=p_campaign)
    or asset.creation_id in (select id from public.creations where campaign_id=p_campaign)))
 or exists(select 1 from public.campaign_clues clue join public.campaign_sessions session on session.id=clue.session_id
   where session.campaign_id=p_campaign and clue.campaign_id<>p_campaign)
 or exists(select 1 from public.campaign_encounters encounter join public.campaign_sessions session on session.id=encounter.session_id
   where session.campaign_id=p_campaign and encounter.campaign_id<>p_campaign)
 or exists(select 1 from public.tabletop_links link
   join public.tabletop_scenes source on source.id=link.source_scene_id
   join public.tabletop_scenes destination on destination.id=link.destination_scene_id
   where (source.campaign_id=p_campaign) is distinct from (destination.campaign_id=p_campaign))
 or exists(select 1 from public.tabletop_tokens token join public.tabletop_scenes scene on scene.id=token.scene_id
   join public.campaign_characters cc on cc.id=token.campaign_character_id
   where (scene.campaign_id=p_campaign) is distinct from (cc.campaign_id=p_campaign))
 or exists(select 1 from public.tabletop_events event
   join public.tabletop_scenes event_scene on event_scene.id=event.scene_id
   join public.tabletop_tokens token on token.id=event.token_id
   join public.tabletop_scenes token_scene on token_scene.id=token.scene_id
   where (event_scene.campaign_id=p_campaign) is distinct from (token_scene.campaign_id=p_campaign))
 or exists(select 1 from public.tabletop_attack_requests request
   join public.tabletop_scenes scene on scene.id=request.scene_id
   left join public.dice_rolls attack_roll on attack_roll.id=request.attack_roll_id
   left join public.dice_rolls damage_roll on damage_roll.id=request.damage_roll_id
   left join public.game_actions action on action.id=request.resource_action_id
   where scene.campaign_id<>p_campaign and (attack_roll.campaign_id=p_campaign
    or damage_roll.campaign_id=p_campaign or action.campaign_id=p_campaign))
 or exists(select 1 from public.tabletop_attack_requests request
   join public.tabletop_scenes scene on scene.id=request.scene_id
   left join public.tabletop_tokens attacker on attacker.id=request.attacker_token_id
   left join public.tabletop_scenes attacker_scene on attacker_scene.id=attacker.scene_id
   left join public.tabletop_tokens target on target.id=request.target_token_id
   left join public.tabletop_scenes target_scene on target_scene.id=target.scene_id
   where scene.campaign_id<>p_campaign and (attacker_scene.campaign_id=p_campaign or target_scene.campaign_id=p_campaign))
 or exists(select 1 from public.encounter_participants participant
   join public.campaign_encounters encounter on encounter.id=participant.encounter_id
   join public.dice_rolls roll on roll.id=participant.initiative_roll_id
   where encounter.campaign_id<>p_campaign and roll.campaign_id=p_campaign)
 or exists(select 1 from public.dice_rolls roll where roll.campaign_character_id in
   (select id from public.campaign_characters where campaign_id=p_campaign)
   and roll.campaign_id is not null and roll.campaign_id<>p_campaign)
 or exists(select 1 from public.game_actions action where action.campaign_character_id in
   (select id from public.campaign_characters where campaign_id=p_campaign)
   and action.campaign_id is not null and action.campaign_id<>p_campaign)
 or exists(select 1 from public.progression_events event where event.campaign_character_id in
   (select id from public.campaign_characters where campaign_id=p_campaign)
   and event.campaign_id is not null and event.campaign_id<>p_campaign)
 or exists(select 1 from public.game_actions action where action.campaign_id=p_campaign and action.character_id is not null)
 or exists(select 1 from public.progression_events event where event.campaign_id=p_campaign and event.character_id is not null)
 then raise exception 'External references require manual review'; end if;
 insert into public.campaign_deletion_jobs(campaign_id,owner_id,command_id,campaign_name,source_fingerprint)
 values(p_campaign,p_actor,p_command,campaign_row.name,private.campaign_deletion_fingerprint(p_campaign))
 returning * into saved;
 new_job:=saved.id;
 insert into public.campaign_deletion_characters(job_id,source_id,target_id,owner_id)
 select new_job,cc.id,gen_random_uuid(),cc.owner_id from public.campaign_characters cc
 where cc.campaign_id=p_campaign and cc.kind='player_character' and cc.link_state='legacy';
 insert into public.campaign_deletion_creations(job_id,source_instance_id,source_creation_id,target_id,owner_id)
 select new_job,i.id,i.source_creation_id,gen_random_uuid(),cc.owner_id
 from public.content_instances i join public.campaign_characters cc on cc.id=i.campaign_character_id
 join public.creations cr on cr.id=i.source_creation_id
 where cc.campaign_id=p_campaign and cc.kind='player_character' and cc.link_state='legacy' and cr.campaign_id=p_campaign;
 insert into public.campaign_deletion_instances(job_id,source_id,target_id,target_character_id,target_creation_id)
 select new_job,i.id,gen_random_uuid(),m.target_id,
  coalesce(cr.target_id,case when personal_source.campaign_id is null and personal_source.author_id=m.owner_id
   then personal_source.id end)
 from public.content_instances i join public.campaign_deletion_characters m
  on m.source_id=i.campaign_character_id and m.job_id=new_job
 left join public.campaign_deletion_creations cr on cr.job_id=new_job and cr.source_instance_id=i.id
 left join public.creations personal_source on personal_source.id=i.source_creation_id;
 -- Uma entrada de limpeza por objeto físico exclusivo, inclusive sem cópia.
 insert into public.campaign_deletion_files(job_id,source_asset_id,source_path,mime_type,slot,visibility,byte_size)
 select new_job,a.id,a.object_path,a.mime_type,a.slot,a.visibility,a.byte_size from public.media_assets a
 where a.campaign_id=p_campaign or a.campaign_character_id in
  (select id from public.campaign_characters where campaign_id=p_campaign)
  or a.creation_id in (select id from public.creations where campaign_id=p_campaign);
 -- Retratos e demais imagens ligadas diretamente às fichas dos jogadores.
 with planned as (
  select a.*,m.target_id,m.owner_id,gen_random_uuid() as dest_id
  from public.campaign_deletion_characters m join public.media_assets a on a.campaign_character_id=m.source_id
  where m.job_id=new_job
    -- Preservar assets visíveis aos jogadores e imagens privadas enviadas
    -- pelo próprio dono da ficha. Imagens privadas do mestre NÃO transitam.
    and (a.visibility='target' or (a.visibility='private' and a.uploaded_by=m.owner_id))
 )
 insert into public.campaign_deletion_files(job_id,source_asset_id,source_path,target_asset_id,target_path,target_kind,target_id,owner_id,mime_type,slot,visibility,byte_size)
 select new_job,id,object_path,dest_id,owner_id::text||'/'||dest_id::text||
  case mime_type when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.webp' end,
  'character',target_id,owner_id,mime_type,slot,visibility,byte_size from planned;
 -- O snapshot do item vira Criação pessoal. Copiar apenas imagem já visível
 -- na campanha; imagem privada do mestre não passa à biblioteca do jogador.
 with planned as (
  select a.*,m.target_id,m.owner_id,gen_random_uuid() as dest_id
  from public.campaign_deletion_creations m
  join public.creations cr on cr.id=m.source_creation_id
  join public.media_assets a on a.creation_id=cr.id
  where m.job_id=new_job and (
     (cr.visibility='campaign' and a.visibility='target')
     or (cr.author_id=m.owner_id and a.uploaded_by=m.owner_id)
   )
 )
 insert into public.campaign_deletion_files(job_id,source_asset_id,source_path,target_asset_id,target_path,target_kind,target_id,owner_id,mime_type,slot,visibility,byte_size)
 select new_job,id,object_path,dest_id,owner_id::text||'/'||dest_id::text||
  case mime_type when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.webp' end,
  'creation',target_id,owner_id,mime_type,slot,visibility,byte_size from planned;
 select count(*) into planned_count from public.campaign_deletion_characters where job_id=new_job;
 update public.campaign_deletion_jobs set preserved_count=planned_count,
  file_count=(select count(*) from public.campaign_deletion_files where job_id=new_job and target_asset_id is null)
 where id=new_job returning * into saved;
 return saved;
end $$;

commit;
