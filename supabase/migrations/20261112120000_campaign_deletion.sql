-- Exclusão definitiva de campanha. Aplicar uma vez, depois da Etapa 11.
-- Nunca executar este arquivo via db push indiscriminado em banco com histórico manual.
begin;

-- A campanha não registra o estado do original no ingresso. Nunca sobrescrever
-- uma ficha pessoal cujo desenvolvimento independente não pode ser descartado.
alter table public.characters add column preserved_from_campaign_character_id uuid;
alter table public.characters add column preserved_from_campaign_id uuid;
alter table public.characters add column preserved_campaign_notes text not null default '';
create unique index characters_preserved_source_idx on public.characters(preserved_from_campaign_character_id)
 where preserved_from_campaign_character_id is not null;

-- Reconciliação incremental da correção já informada pelo proprietário.
do $$ declare target_check record;compatible boolean:=false;seen boolean:=false;begin
 for target_check in select conname,pg_get_constraintdef(oid) as definition from pg_constraint
  where conrelid='public.game_actions'::regclass and contype='c'
   and pg_get_constraintdef(oid) like '%num_nonnulls%'
 loop
  seen:=true;
  if position('<=1' in regexp_replace(target_check.definition,'[()[:space:]]','','g'))>0 then compatible:=true;
  else execute format('alter table public.game_actions drop constraint %I',target_check.conname); end if;
 end loop;
 if not seen then raise exception 'game_actions target check not found'; end if;
 if not compatible then
  alter table public.game_actions add constraint game_actions_target_at_most_one
   check(num_nonnulls(character_id,campaign_character_id)<=1);
 end if;
end $$;

create table public.campaign_deletion_jobs (
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null unique,
 owner_id uuid not null references auth.users(id),command_id uuid not null,
 campaign_name text not null,source_fingerprint text not null check(source_fingerprint ~ '^[0-9a-f]{32}$'),
 status text not null default 'copying' check(status in ('copying','aborting','finalizing','cleanup','complete')),
 copy_lease_file uuid,copy_lease_token uuid,copy_lease_until timestamptz,
 preserved_count integer not null default 0 check(preserved_count>=0),
 file_count integer not null default 0 check(file_count>=0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),completed_at timestamptz,
 unique(owner_id,command_id),
 check((copy_lease_file is null and copy_lease_token is null and copy_lease_until is null)
  or (copy_lease_file is not null and copy_lease_token is not null and copy_lease_until is not null))
);
create index campaign_deletion_jobs_owner_idx on public.campaign_deletion_jobs(owner_id,status);
create table public.campaign_deletion_characters (
 job_id uuid not null references public.campaign_deletion_jobs(id) on delete cascade,
 source_id uuid not null,target_id uuid not null unique,owner_id uuid not null references auth.users(id),
 primary key(job_id,source_id)
);
create table public.campaign_deletion_creations (
 job_id uuid not null references public.campaign_deletion_jobs(id) on delete cascade,
 source_instance_id uuid not null,source_creation_id uuid not null,
 target_id uuid not null unique,owner_id uuid not null references auth.users(id),
 primary key(job_id,source_instance_id)
);
create table public.campaign_deletion_instances (
 job_id uuid not null references public.campaign_deletion_jobs(id) on delete cascade,
 source_id uuid not null,target_id uuid not null unique,target_character_id uuid not null,
 target_creation_id uuid,
 primary key(job_id,source_id)
);
create table public.campaign_deletion_files (
 id uuid primary key default gen_random_uuid(),job_id uuid not null references public.campaign_deletion_jobs(id) on delete cascade,
 source_asset_id uuid not null,source_path text not null,
 target_asset_id uuid unique,target_path text unique,target_kind text check(target_kind in ('character','creation')),
 target_id uuid,owner_id uuid references auth.users(id),
 mime_type text not null check(mime_type in ('image/png','image/jpeg','image/webp')),
 slot text not null check(slot in ('portrait','cover','image','token')),
 visibility text not null check(visibility in ('private','target')),
 byte_size integer not null check(byte_size between 1 and 5242880),
 copied_sha256 text check(copied_sha256 is null or copied_sha256 ~ '^[0-9a-f]{64}$'),
 copied_at timestamptz,deleted_at timestamptz,
 unique(job_id,source_asset_id,target_kind,target_id),
 check((target_asset_id is null and target_path is null and target_kind is null and target_id is null and owner_id is null)
    or (target_asset_id is not null and target_path is not null and target_kind is not null and target_id is not null and owner_id is not null)),
 check((copied_at is null and copied_sha256 is null) or (copied_at is not null and copied_sha256 is not null))
);
create index campaign_deletion_files_job_idx on public.campaign_deletion_files(job_id,copied_at,deleted_at);
create unique index campaign_deletion_cleanup_once_idx on public.campaign_deletion_files(job_id,source_asset_id)
 where target_asset_id is null;

alter table public.campaign_deletion_jobs enable row level security;
alter table public.campaign_deletion_characters enable row level security;
alter table public.campaign_deletion_creations enable row level security;
alter table public.campaign_deletion_instances enable row level security;
alter table public.campaign_deletion_files enable row level security;
revoke all on public.campaign_deletion_jobs,public.campaign_deletion_characters,public.campaign_deletion_creations,public.campaign_deletion_instances,public.campaign_deletion_files from public,anon,authenticated;
grant select,insert,update,delete on public.campaign_deletion_jobs,public.campaign_deletion_characters,public.campaign_deletion_creations,public.campaign_deletion_instances,public.campaign_deletion_files to service_role;

-- As fontes preservadas ficam imóveis durante a cópia física. Na transação
-- final, o estado finalizing libera somente a própria exclusão atômica.
create function private.guard_campaign_deletion_source() returns trigger
language plpgsql security definer set search_path='' as $$
declare old_campaign uuid;new_campaign uuid;
begin
 if tg_op<>'INSERT' then
  if tg_table_name='campaigns' then old_campaign:=old.id;
  elsif tg_table_name='campaign_characters' then old_campaign:=old.campaign_id;
  elsif tg_table_name='content_instances' then
   select campaign_id into old_campaign from public.campaign_characters where id=old.campaign_character_id;
  elsif tg_table_name='creations' then old_campaign:=old.campaign_id;
  elsif tg_table_name='media_assets' then
   old_campaign:=old.campaign_id;
   if old_campaign is null then select campaign_id into old_campaign from public.campaign_characters where id=old.campaign_character_id; end if;
   if old_campaign is null then select campaign_id into old_campaign from public.creations where id=old.creation_id; end if;
  end if;
 end if;
 if tg_op<>'DELETE' then
  if tg_table_name='campaigns' then new_campaign:=new.id;
  elsif tg_table_name='campaign_characters' then new_campaign:=new.campaign_id;
  elsif tg_table_name='content_instances' then
   select campaign_id into new_campaign from public.campaign_characters where id=new.campaign_character_id;
  elsif tg_table_name='creations' then new_campaign:=new.campaign_id;
  elsif tg_table_name='media_assets' then
   new_campaign:=new.campaign_id;
   if new_campaign is null then select campaign_id into new_campaign from public.campaign_characters where id=new.campaign_character_id; end if;
   if new_campaign is null then select campaign_id into new_campaign from public.creations where id=new.creation_id; end if;
  end if;
 end if;
 if exists(select 1 from public.campaign_deletion_jobs j
  where j.campaign_id in (old_campaign,new_campaign) and j.status in ('copying','aborting'))
 then raise exception 'Campaign deletion preparation is active'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function private.guard_campaign_deletion_source() from public,anon,authenticated;
create trigger guard_campaign_deletion_source before insert or update or delete on public.campaigns
 for each row execute function private.guard_campaign_deletion_source();
create trigger guard_campaign_deletion_source before insert or update or delete on public.campaign_characters
 for each row execute function private.guard_campaign_deletion_source();
create trigger guard_campaign_deletion_source before insert or update or delete on public.content_instances
 for each row execute function private.guard_campaign_deletion_source();
create trigger guard_campaign_deletion_source before insert or update or delete on public.creations
 for each row execute function private.guard_campaign_deletion_source();
create trigger guard_campaign_deletion_source before insert or update or delete on public.media_assets
 for each row execute function private.guard_campaign_deletion_source();


-- Durante a fase de cópias, impedir que sessões, rolagens, histórico e tabletop
-- continuem escrevendo na campanha. Sem esse congelamento, novos registros
-- podem surgir após o fingerprint e escapar do plano de limpeza.
-- Funções privadas, nunca endpoints RPC para o navegador.
create function private.campaign_deletion_activity_campaign(p_table text,p_row jsonb)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare campaign uuid; source_id uuid;
begin
 if p_row is null then return null; end if;
 if p_row ? 'campaign_id' then
  campaign:=nullif(p_row->>'campaign_id','')::uuid;
  if campaign is not null then return campaign; end if;
 end if;
 if p_row ? 'campaign_character_id' then
  source_id:=nullif(p_row->>'campaign_character_id','')::uuid;
  if source_id is not null then
   select c.campaign_id into campaign from public.campaign_characters c where c.id=source_id;
   if campaign is not null then return campaign; end if;
  end if;
 end if;
 if p_row ? 'scene_id' then
  source_id:=nullif(p_row->>'scene_id','')::uuid;
  if source_id is not null then
   select s.campaign_id into campaign from public.tabletop_scenes s where s.id=source_id;
   if campaign is not null then return campaign; end if;
  end if;
 end if;
 if p_table='tabletop_links' then
  source_id:=nullif(p_row->>'source_scene_id','')::uuid;
  if source_id is not null then
   select s.campaign_id into campaign from public.tabletop_scenes s where s.id=source_id;
   if campaign is not null then return campaign; end if;
  end if;
 end if;
 if p_table='encounter_participants' then
  source_id:=nullif(p_row->>'encounter_id','')::uuid;
  if source_id is not null then
   select e.campaign_id into campaign from public.campaign_encounters e where e.id=source_id;
   if campaign is not null then return campaign; end if;
  end if;
 end if;
 if p_table='entity_secrets' then
  source_id:=nullif(p_row->>'creation_id','')::uuid;
  if source_id is not null then
   select c.campaign_id into campaign from public.creations c where c.id=source_id;
   if campaign is not null then return campaign; end if;
  end if;
 end if;
 return null;
end $$;
revoke all on function private.campaign_deletion_activity_campaign(text,jsonb) from public,anon,authenticated;

create function private.guard_campaign_deletion_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare before_campaign uuid;after_campaign uuid;
begin
 if tg_op<>'INSERT' then
  before_campaign:=private.campaign_deletion_activity_campaign(tg_table_name,to_jsonb(old));
 end if;
 if tg_op<>'DELETE' then
  after_campaign:=private.campaign_deletion_activity_campaign(tg_table_name,to_jsonb(new));
 end if;
 if exists(select 1 from public.campaign_deletion_jobs j
   where j.status in ('copying','aborting')
    and (j.campaign_id=before_campaign or j.campaign_id=after_campaign))
 then raise exception 'Campaign deletion preparation is active'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function private.guard_campaign_deletion_activity() from public,anon,authenticated;

-- Evitar um segundo gatilho nas cinco tabelas protegidas pelo guard de fonte.
-- As operações de limpeza da própria finalização ocorrem apenas após o status
-- passar a 'finalizing', na MESMA transação de banco.
do $$ declare item text;begin
 foreach item in array array[
  'campaign_members','campaign_invites','campaign_sessions','campaign_encounters',
  'campaign_clues','clue_revelations','campaign_events','encounter_participants',
  'creation_shares','entity_secrets','dice_rolls','game_actions','progression_events',
  'tabletop_scenes','tabletop_scene_access','tabletop_tokens','tabletop_links',
  'tabletop_objects','tabletop_events','tabletop_attack_requests'
 ] loop
  execute format('create trigger guard_campaign_deletion_activity before insert or update or delete on public.%I for each row execute function private.guard_campaign_deletion_activity()',item);
 end loop;
end $$;

-- Bloqueios de leitura consistentes sem conceder UPDATE amplo ao service_role.
create function private.lock_campaign_deletion_sources(p_campaign uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.campaigns where id=p_campaign for update;
 perform 1 from public.campaign_characters where campaign_id=p_campaign order by id for update;
 perform 1 from public.content_instances i join public.campaign_characters cc on cc.id=i.campaign_character_id
  where cc.campaign_id=p_campaign order by i.id for update of i;
 perform 1 from public.creations where campaign_id=p_campaign order by id for update;
 perform 1 from public.media_assets a where a.campaign_id=p_campaign or a.campaign_character_id in
  (select id from public.campaign_characters where campaign_id=p_campaign)
  or a.creation_id in (select id from public.creations where campaign_id=p_campaign)
  order by a.id for update;
end $$;
revoke all on function private.lock_campaign_deletion_sources(uuid) from public,anon,authenticated;
grant execute on function private.lock_campaign_deletion_sources(uuid) to service_role;

-- SECURITY INVOKER: somente service_role, com autorização explícita do ator.
create function private.campaign_deletion_fingerprint(p_campaign uuid) returns text
language sql stable security invoker set search_path='' as $$
 select md5(jsonb_build_object(
  'campaign',(select to_jsonb(c) from public.campaigns c where c.id=p_campaign),
  'characters',(select coalesce(jsonb_agg(to_jsonb(cc) order by cc.id),'[]'::jsonb) from public.campaign_characters cc where cc.campaign_id=p_campaign),
  'instances',(select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from public.content_instances i
   join public.campaign_characters cc on cc.id=i.campaign_character_id where cc.campaign_id=p_campaign),
  'creations',(select coalesce(jsonb_agg(to_jsonb(cr) order by cr.id),'[]'::jsonb) from public.creations cr where cr.campaign_id=p_campaign),
  'assets',(select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) from public.media_assets a
   where a.campaign_id=p_campaign or a.campaign_character_id in
    (select id from public.campaign_characters where campaign_id=p_campaign)
    or a.creation_id in (select id from public.creations where campaign_id=p_campaign))
 )::text);
$$;
revoke all on function private.campaign_deletion_fingerprint(uuid) from public,anon,authenticated;
grant execute on function private.campaign_deletion_fingerprint(uuid) to service_role;

-- O serviço precisa de privilégios SQL além de BYPASSRLS para o RPC invocador.
grant select on public.campaigns,public.campaign_members,public.managed_accounts,public.campaign_characters,
 public.characters,public.content_instances,public.creations,public.creation_shares,public.media_assets,
 public.dice_rolls,public.game_actions,public.progression_events,public.campaign_sessions,
 public.campaign_encounters,public.encounter_participants,public.campaign_clues,public.clue_revelations,
 public.campaign_events,public.campaign_invites,public.entity_secrets,public.tabletop_scenes,
 public.tabletop_tokens,public.tabletop_links,public.tabletop_attack_requests,public.tabletop_events to service_role;
grant insert(id,owner_id,name,concept,ruleset,sheet_data,preserved_from_campaign_character_id,preserved_from_campaign_id,preserved_campaign_notes)
 on public.characters to service_role;
grant insert(id,author_id,campaign_id,visibility,document) on public.creations to service_role;
grant insert(id,character_id,source_creation_id,source_instance_id,source_revision,data) on public.content_instances to service_role;
grant update(source_creation_id,source_revision) on public.content_instances to service_role;
grant insert(id,uploaded_by,character_id,creation_id,slot,visibility,mime_type,byte_size) on public.media_assets to service_role;
grant delete on public.campaigns,public.clue_revelations,public.encounter_participants,
 public.tabletop_attack_requests,public.game_actions,public.dice_rolls,public.progression_events to service_role;
grant execute on function private.valid_document(text,jsonb) to service_role;

create function public.begin_campaign_deletion(p_actor uuid,p_campaign uuid,p_name text,p_revision bigint,p_command uuid)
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
 or exists(select 1 from public.dice_rolls roll where roll.campaign_id=p_campaign and roll.character_id is not null)
 or exists(select 1 from public.game_actions action where action.campaign_id=p_campaign and action.character_id is not null)
 or exists(select 1 from public.progression_events event where event.campaign_id=p_campaign and event.character_id is not null)
 then raise exception 'External references require manual review'; end if;
 insert into public.campaign_deletion_jobs(campaign_id,owner_id,command_id,campaign_name,source_fingerprint)
 values(p_campaign,p_actor,p_command,campaign_row.name,private.campaign_deletion_fingerprint(p_campaign))
 returning * into saved;
 new_job:=saved.id;
 insert into public.campaign_deletion_characters(job_id,source_id,target_id,owner_id)
 select new_job,cc.id,gen_random_uuid(),cc.owner_id from public.campaign_characters cc
 where cc.campaign_id=p_campaign and cc.kind='player_character';
 insert into public.campaign_deletion_creations(job_id,source_instance_id,source_creation_id,target_id,owner_id)
 select new_job,i.id,i.source_creation_id,gen_random_uuid(),cc.owner_id
 from public.content_instances i join public.campaign_characters cc on cc.id=i.campaign_character_id
 join public.creations cr on cr.id=i.source_creation_id
 where cc.campaign_id=p_campaign and cc.kind='player_character' and cr.campaign_id=p_campaign;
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
revoke all on function public.begin_campaign_deletion(uuid,uuid,text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.begin_campaign_deletion(uuid,uuid,text,bigint,uuid) to service_role;

create function public.claim_campaign_file_copy(p_actor uuid,p_job uuid,p_lease uuid)
returns public.campaign_deletion_files language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;file_row public.campaign_deletion_files%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor or job_row.status<>'copying' or p_lease is null
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 if job_row.copy_lease_until>now() then raise exception 'Image copy already in progress'; end if;
 select * into file_row from public.campaign_deletion_files
 where job_id=p_job and target_asset_id is not null and copied_at is null order by id limit 1;
 if not found then return null; end if;
 update public.campaign_deletion_jobs set copy_lease_file=file_row.id,copy_lease_token=p_lease,
  copy_lease_until=now()+interval '5 minutes',updated_at=now() where id=p_job;
 return file_row;
end $$;
revoke all on function public.claim_campaign_file_copy(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_campaign_file_copy(uuid,uuid,uuid) to service_role;

create function public.release_campaign_file_copy(p_actor uuid,p_job uuid,p_lease uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.campaign_deletion_jobs set copy_lease_file=null,copy_lease_token=null,copy_lease_until=null,updated_at=now()
 where id=p_job and owner_id=p_actor and status='copying' and copy_lease_token=p_lease;
 return found;
end $$;
revoke all on function public.release_campaign_file_copy(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.release_campaign_file_copy(uuid,uuid,uuid) to service_role;

create function public.mark_campaign_file_copied(p_actor uuid,p_job uuid,p_file uuid,p_lease uuid,p_sha256 text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;file_row public.campaign_deletion_files%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor or job_row.status<>'copying'
  or job_row.copy_lease_file is distinct from p_file or job_row.copy_lease_token is distinct from p_lease
  or job_row.copy_lease_until<=now()
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 select * into file_row from public.campaign_deletion_files where id=p_file and job_id=p_job for update;
 if not found or file_row.target_path is null or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
 then raise exception 'Copy unavailable'; end if;
 if file_row.copied_at is not null then
  if file_row.copied_sha256<>p_sha256 then raise exception 'Copy digest changed'; end if;
  return true;
 end if;
 update public.campaign_deletion_files set copied_sha256=p_sha256,copied_at=now() where id=p_file;
 update public.campaign_deletion_jobs set copy_lease_file=null,copy_lease_token=null,copy_lease_until=null,updated_at=now() where id=p_job;
 return true;
end $$;
revoke all on function public.mark_campaign_file_copied(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.mark_campaign_file_copied(uuid,uuid,uuid,uuid,text) to service_role;

-- Uma única transação de banco. Falha de qualquer INSERT/DELETE preserva a campanha.
create function public.finalize_campaign_deletion(p_actor uuid,p_job uuid)
returns public.campaign_deletion_jobs language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;campaign_row public.campaigns%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 if job_row.status in ('cleanup','complete') then return job_row; end if;
 if job_row.status<>'copying' then raise exception 'Deletion preparation is being cancelled'; end if;
 if job_row.copy_lease_until>now() then raise exception 'Image copy already in progress'; end if;
 perform private.lock_campaign_deletion_sources(job_row.campaign_id);
 select * into campaign_row from public.campaigns where id=job_row.campaign_id;
 if not found or campaign_row.owner_id<>p_actor then raise exception 'Campaign unavailable'; end if;
 -- O bloqueio aguarda alterações já em andamento; triggers impedem as novas.
 if private.campaign_deletion_fingerprint(job_row.campaign_id)<>job_row.source_fingerprint
 then raise exception 'Campaign changed during image copy; no data deleted'; end if;
 if exists(select 1 from public.campaign_deletion_files where job_id=p_job and target_asset_id is not null and copied_at is null)
 then raise exception 'Required image copy not confirmed'; end if;
 if (select count(*) from public.campaign_deletion_characters where job_id=p_job)<>job_row.preserved_count
 then raise exception 'Character plan changed'; end if;
 update public.campaign_deletion_jobs set status='finalizing',updated_at=now() where id=p_job;
 insert into public.characters(id,owner_id,name,concept,ruleset,sheet_data,
  preserved_from_campaign_character_id,preserved_from_campaign_id,preserved_campaign_notes)
 select m.target_id,m.owner_id,cc.name,left(cc.notes,1000),campaign_row.rule_pack,cc.sheet_data,
  cc.id,job_row.campaign_id,cc.notes
 from public.campaign_deletion_characters m join public.campaign_characters cc on cc.id=m.source_id
 where m.job_id=p_job;
 insert into public.creations(id,author_id,campaign_id,visibility,document)
 select m.target_id,m.owner_id,null,'private',i.data->'snapshot'
 from public.campaign_deletion_creations m join public.content_instances i on i.id=m.source_instance_id
 where m.job_id=p_job;
 -- Primeiro inserir sem fonte: prepare_instance não deve substituir o snapshot
 -- imutável por uma versão posterior do modelo.
 insert into public.content_instances(id,character_id,source_instance_id,source_revision,data)
 select m.target_id,m.target_character_id,null,
  case when copied.target_id is not null then 1 else i.source_revision end,i.data
 from public.campaign_deletion_instances m join public.content_instances i on i.id=m.source_id
 left join public.campaign_deletion_creations copied on copied.job_id=m.job_id and copied.source_instance_id=m.source_id
 where m.job_id=p_job;
 update public.content_instances i set source_creation_id=m.target_creation_id
 from public.campaign_deletion_instances m where m.job_id=p_job and m.target_creation_id is not null and i.id=m.target_id;
 insert into public.media_assets(id,uploaded_by,character_id,creation_id,slot,visibility,mime_type,byte_size)
 select f.target_asset_id,f.owner_id,
  case when f.target_kind='character' then f.target_id else null end,
  case when f.target_kind='creation' then f.target_id else null end,
  f.slot,f.visibility,f.mime_type,f.byte_size
 from public.campaign_deletion_files f where f.job_id=p_job and f.target_asset_id is not null;
 -- Restringir e limpar históricos antes que ON DELETE SET NULL apague o vínculo.
 delete from public.tabletop_attack_requests a using public.tabletop_scenes s
 where a.scene_id=s.id and s.campaign_id=job_row.campaign_id;
 delete from public.clue_revelations where campaign_id=job_row.campaign_id;
 delete from public.encounter_participants ep using public.campaign_encounters e
 where ep.encounter_id=e.id and e.campaign_id=job_row.campaign_id;
 delete from public.game_actions where campaign_id=job_row.campaign_id
  or campaign_character_id in (select id from public.campaign_characters where campaign_id=job_row.campaign_id);
 delete from public.dice_rolls where campaign_id=job_row.campaign_id
  or campaign_character_id in (select id from public.campaign_characters where campaign_id=job_row.campaign_id);
 delete from public.progression_events where campaign_id=job_row.campaign_id
  or campaign_character_id in (select id from public.campaign_characters where campaign_id=job_row.campaign_id);
 delete from public.campaigns where id=job_row.campaign_id;
 if found is false then raise exception 'Campaign deletion not confirmed'; end if;
 update public.campaign_deletion_jobs set status='cleanup',updated_at=now() where id=p_job returning * into job_row;
 return job_row;
end $$;
revoke all on function public.finalize_campaign_deletion(uuid,uuid) from public,anon,authenticated;
grant execute on function public.finalize_campaign_deletion(uuid,uuid) to service_role;

-- Preparação pode ser descartada sem apagar a campanha. O Edge Function deve
-- primeiro remover e verificar todos os destinos que possa ter enviado.
create function public.abort_campaign_deletion(p_actor uuid,p_job uuid)
returns public.campaign_deletion_jobs language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor or job_row.status not in ('copying','aborting')
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 if job_row.copy_lease_until>now() then raise exception 'Image copy already in progress'; end if;
 update public.campaign_deletion_jobs set status='aborting',copy_lease_file=null,copy_lease_token=null,
  copy_lease_until=null,updated_at=now() where id=p_job returning * into job_row;
 return job_row;
end $$;
revoke all on function public.abort_campaign_deletion(uuid,uuid) from public,anon,authenticated;
grant execute on function public.abort_campaign_deletion(uuid,uuid) to service_role;

create function public.mark_campaign_copy_removed(p_actor uuid,p_job uuid,p_file uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.campaign_deletion_jobs j where j.id=p_job and j.owner_id=p_actor and j.status='aborting')
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 update public.campaign_deletion_files set deleted_at=now()
 where id=p_file and job_id=p_job and target_asset_id is not null;
 if not found then raise exception 'File unavailable'; end if;
 return true;
end $$;
revoke all on function public.mark_campaign_copy_removed(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.mark_campaign_copy_removed(uuid,uuid,uuid) to service_role;

create function public.complete_campaign_deletion_abort(p_actor uuid,p_job uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor or job_row.status<>'aborting'
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 if exists(select 1 from public.campaign_deletion_files where job_id=p_job and target_asset_id is not null and deleted_at is null)
 then raise exception 'Copied Storage cleanup pending'; end if;
 delete from public.campaign_deletion_jobs where id=p_job;
 return true;
end $$;
revoke all on function public.complete_campaign_deletion_abort(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_campaign_deletion_abort(uuid,uuid) to service_role;

create function public.mark_campaign_file_removed(p_actor uuid,p_job uuid,p_file uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;file_row public.campaign_deletion_files%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor or job_row.status not in ('cleanup','complete')
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 select * into file_row from public.campaign_deletion_files where id=p_file and job_id=p_job and target_asset_id is null for update;
 if not found then raise exception 'File unavailable'; end if;
 if file_row.deleted_at is null then
  update public.campaign_deletion_files set deleted_at=now() where id=p_file;
  update public.campaign_deletion_jobs set updated_at=now() where id=p_job;
 end if;
 return true;
end $$;
revoke all on function public.mark_campaign_file_removed(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.mark_campaign_file_removed(uuid,uuid,uuid) to service_role;

create function public.complete_campaign_deletion(p_actor uuid,p_job uuid)
returns public.campaign_deletion_jobs language plpgsql security invoker set search_path='' as $$
declare job_row public.campaign_deletion_jobs%rowtype;
begin
 select * into job_row from public.campaign_deletion_jobs where id=p_job for update;
 if not found or job_row.owner_id<>p_actor or job_row.status not in ('cleanup','complete')
  or not exists(select 1 from public.managed_accounts where user_id=p_actor and role in ('admin','master') and active and not must_change_password)
 then raise exception 'Deletion unavailable'; end if;
 if job_row.status='complete' then return job_row; end if;
 if exists(select 1 from public.campaign_deletion_files where job_id=p_job and target_asset_id is null and deleted_at is null)
 then raise exception 'Storage cleanup pending'; end if;
 delete from public.campaign_deletion_files where job_id=p_job;
 delete from public.campaign_deletion_instances where job_id=p_job;
 delete from public.campaign_deletion_creations where job_id=p_job;
 delete from public.campaign_deletion_characters where job_id=p_job;
  -- Reter somente um tombstone operacional para idempotência. Nunca manter
  -- o nome da campanha apagada após a limpeza física estar confirmada.
  update public.campaign_deletion_jobs set status='complete',campaign_name='[excluída]',
   source_fingerprint=md5('exclusao-concluida'),completed_at=now(),updated_at=now()
  where id=p_job returning * into job_row;
 return job_row;
end $$;
revoke all on function public.complete_campaign_deletion(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_campaign_deletion(uuid,uuid) to service_role;

commit;

