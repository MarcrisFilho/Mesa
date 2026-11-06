-- Etapa 09. Aplicar somente após confirmar e aplicar as migrations locais 06–08.
-- Nenhuma alteração é executada remotamente por este arquivo.
begin;

alter table public.campaigns add column status text not null default 'preparing'
 check(status in ('preparing','active','archived'));
alter table public.campaigns add column revision bigint not null default 1 check(revision>0);
create function private.bump_campaign_revision() returns trigger language plpgsql set search_path='' as $$
begin new.revision:=old.revision+1; return new; end $$;
create trigger bump_campaign_revision before update on public.campaigns
 for each row execute function private.bump_campaign_revision();
revoke delete on public.campaigns from authenticated;
grant update(status) on public.campaigns to authenticated;

-- A Criação permanece modelo; a entidade recebe uma cópia de suas mecânicas.
alter table public.campaign_characters add column source_creation_id uuid references public.creations(id) on delete set null;
alter table public.campaign_characters add column source_creation_revision bigint;
grant insert(source_creation_id) on public.campaign_characters to authenticated;
create function private.prepare_campaign_entity() returns trigger language plpgsql set search_path='' as $$
declare source public.creations%rowtype;
begin
 if new.source_creation_id is null then return new; end if;
 if new.kind not in ('npc','creature') or new.source_character_id is not null then raise exception 'Invalid entity source'; end if;
 select * into source from public.creations where id=new.source_creation_id and campaign_id=new.campaign_id;
 if not found or source.document->>'type'<>new.kind then raise exception 'Invalid campaign creation'; end if;
 new.sheet_data:=(source.document->'mechanics') || jsonb_build_object('schema_version',1,'rules',source.document->'rules');
 new.source_creation_revision:=source.revision;
 return new;
end $$;
create trigger prepare_campaign_entity before insert on public.campaign_characters
 for each row execute function private.prepare_campaign_entity();

create table public.campaign_sessions (
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null references public.campaigns(id) on delete cascade,
 session_number integer not null check(session_number>0),title text not null check(length(trim(title)) between 1 and 120),
 scheduled_at timestamptz,
 shared_summary text not null default '' check(length(shared_summary)<=10000),shared boolean not null default false,
 status text not null default 'planned' check(status in ('planned','active','completed')),
 revision bigint not null default 1 check(revision>0),created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(campaign_id,session_number)
);
create index campaign_sessions_list_idx on public.campaign_sessions(campaign_id,session_number desc);
create trigger bump_session_revision before update on public.campaign_sessions
 for each row execute function private.bump_revision();
alter table public.campaign_sessions enable row level security;
create policy sessions_read on public.campaign_sessions for select to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id)
 or (shared and status='completed' and private.is_campaign_member(campaign_id))));
create policy sessions_insert on public.campaign_sessions for insert to authenticated with check(
 private.account_ready() and private.is_campaign_master(campaign_id) and created_by=auth.uid());
create policy sessions_update on public.campaign_sessions for update to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id))
 with check(private.account_ready() and private.is_campaign_master(campaign_id));
revoke all on public.campaign_sessions from public,anon,authenticated;
grant select on public.campaign_sessions to authenticated;
grant insert(campaign_id,session_number,title,scheduled_at,shared_summary,shared) on public.campaign_sessions to authenticated;
grant update(title,scheduled_at,shared_summary,shared) on public.campaign_sessions to authenticated;

create table public.campaign_clues (
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null references public.campaigns(id) on delete cascade,
 session_id uuid references public.campaign_sessions(id) on delete set null,
 title text not null check(length(trim(title)) between 1 and 120),
 description text not null default '' check(length(description)<=10000),
 source_note text not null default '' check(length(source_note)<=2000),
 status text not null default 'prepared' check(status in ('prepared','discovered','revealed','archived')),
 media_asset_id uuid references public.media_assets(id) on delete set null,
 revision bigint not null default 1 check(revision>0),created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index campaign_clues_list_idx on public.campaign_clues(campaign_id,created_at desc);
create trigger bump_clue_revision before update on public.campaign_clues for each row execute function private.bump_revision();
create function private.guard_clue_links() returns trigger language plpgsql set search_path='' as $$
begin
 if new.session_id is not null and not exists(select 1 from public.campaign_sessions s where s.id=new.session_id and s.campaign_id=new.campaign_id)
 then raise exception 'Session belongs to another campaign'; end if;
 if new.media_asset_id is not null and not exists(select 1 from public.media_assets a where a.id=new.media_asset_id and a.campaign_id=new.campaign_id and a.visibility='private')
 then raise exception 'Clue image must be private and belong to this campaign'; end if;
 return new;
end $$;
create trigger guard_clue_links before insert or update on public.campaign_clues for each row execute function private.guard_clue_links();
alter table public.campaign_clues enable row level security;
create policy clues_master on public.campaign_clues for all to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id))
 with check(private.account_ready() and private.is_campaign_master(campaign_id) and created_by=auth.uid());
revoke all on public.campaign_clues from public,anon,authenticated;
grant select,delete on public.campaign_clues to authenticated;
grant insert(campaign_id,session_id,title,description,source_note,media_asset_id) on public.campaign_clues to authenticated;
grant update(session_id,title,description,source_note,media_asset_id) on public.campaign_clues to authenticated;

-- A tabela privada existente comporta uma nota por campanha, sessão ou pista,
-- além das notas já vinculadas a Criações e entidades. Nenhum dado é copiado a campos públicos.
alter table public.entity_secrets add column campaign_id uuid unique references public.campaigns(id) on delete cascade;
alter table public.entity_secrets add column session_id uuid unique references public.campaign_sessions(id) on delete cascade;
alter table public.entity_secrets add column clue_id uuid unique references public.campaign_clues(id) on delete cascade;
do $$ declare constraint_name text; begin
 select conname into constraint_name from pg_constraint
 where conrelid='public.entity_secrets'::regclass and contype='c' and pg_get_constraintdef(oid) like '%num_nonnulls%';
 if constraint_name is null then raise exception 'Existing secret target constraint not found'; end if;
 execute format('alter table public.entity_secrets drop constraint %I',constraint_name);
end $$;
alter table public.entity_secrets add constraint entity_secrets_one_target
 check(num_nonnulls(creation_id,campaign_character_id,campaign_id,session_id,clue_id)=1);
create policy secrets_master_center on public.entity_secrets for all to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id)
 or exists(select 1 from public.campaign_sessions s where s.id=session_id and private.is_campaign_master(s.campaign_id))
 or exists(select 1 from public.campaign_clues c where c.id=clue_id and private.is_campaign_master(c.campaign_id))))
 with check(private.account_ready() and (private.is_campaign_master(campaign_id)
 or exists(select 1 from public.campaign_sessions s where s.id=session_id and private.is_campaign_master(s.campaign_id))
 or exists(select 1 from public.campaign_clues c where c.id=clue_id and private.is_campaign_master(c.campaign_id))));
grant insert(campaign_id,session_id,clue_id,notes) on public.entity_secrets to authenticated;

create function public.create_campaign_session(p_campaign uuid,p_title text,p_scheduled timestamptz,p_summary text,p_shared boolean,p_private_notes text,p_command uuid)
returns public.campaign_sessions language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved public.campaign_sessions;prior record;next_number integer;request_hash text;
begin
 if actor is null or p_command is null or not private.account_ready() or not private.is_campaign_master(p_campaign)
 or length(trim(coalesce(p_title,''))) not between 1 and 120 or length(coalesce(p_summary,''))>10000
 or length(coalesce(p_private_notes,''))>20000 then raise exception 'Sessão inválida ou sem permissão'; end if;
 perform 1 from public.campaigns where id=p_campaign and status<>'archived' for update;
 if not found then raise exception 'Campanha arquivada'; end if;
 request_hash:=md5(jsonb_build_object('title',trim(p_title),'scheduled',p_scheduled,'summary',coalesce(p_summary,''),
  'shared',coalesce(p_shared,false),'private_notes',coalesce(p_private_notes,''))::text);
 select * into prior from public.campaign_events where actor_id=actor and command_id=p_command;
 if found then
  if prior.campaign_id<>p_campaign or prior.event_type<>'session_created' or prior.payload->>'request_hash'<>request_hash
  then raise exception 'Command reused'; end if;
  select * into saved from public.campaign_sessions where id=prior.entity_id;
  if not found then raise exception 'Session unavailable'; end if;
  return saved;
 end if;
 select coalesce(max(session_number),0)+1 into next_number from public.campaign_sessions where campaign_id=p_campaign;
 insert into public.campaign_sessions(campaign_id,session_number,title,scheduled_at,shared_summary,shared,created_by)
 values(p_campaign,next_number,trim(p_title),p_scheduled,coalesce(p_summary,''),coalesce(p_shared,false),actor) returning * into saved;
 if coalesce(p_private_notes,'')<>'' then
  insert into public.entity_secrets(session_id,notes) values(saved.id,p_private_notes);
 end if;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(p_campaign,actor,p_command,'session_created','session',saved.id,
  jsonb_build_object('number',next_number,'title',saved.title,'request_hash',request_hash),'master');
 return saved;
end $$;
revoke all on function public.create_campaign_session(uuid,text,timestamptz,text,boolean,text,uuid) from public,anon,authenticated;
grant execute on function public.create_campaign_session(uuid,text,timestamptz,text,boolean,text,uuid) to authenticated;

create table public.clue_revelations (
 id uuid primary key default gen_random_uuid(),clue_id uuid not null references public.campaign_clues(id) on delete restrict,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 actor_id uuid not null references auth.users(id),command_id uuid not null,
 -- UUID sem FK: excluir uma conta não transforma uma revelação privada em pública
 -- nem apaga o snapshot narrativo. A função valida o membro no momento da revelação.
 recipient_id uuid,
 title text not null,description text not null,media_asset_id uuid references public.media_assets(id) on delete restrict,
 created_at timestamptz not null default now(),unique(actor_id,command_id)
);
create index clue_revelations_list_idx on public.clue_revelations(campaign_id,created_at desc);
alter table public.clue_revelations enable row level security;
create policy revelations_read on public.clue_revelations for select to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id)
 or (private.is_campaign_member(campaign_id) and (recipient_id is null or recipient_id=auth.uid()))));
revoke all on public.clue_revelations from public,anon,authenticated;
grant select on public.clue_revelations to authenticated;

-- A autorização por revelação permite URL assinada apenas ao destinatário atual.
create or replace function private.can_read_asset(p public.media_assets) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id)))
 or exists(select 1 from public.clue_revelations r where r.media_asset_id=p.id
  and r.campaign_id=p.campaign_id and private.is_campaign_member(r.campaign_id)
  and (r.recipient_id is null or r.recipient_id=auth.uid())));
$$;

create table public.campaign_encounters (
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null references public.campaigns(id) on delete cascade,
 session_id uuid references public.campaign_sessions(id) on delete set null,
 title text not null check(length(trim(title)) between 1 and 120),description text not null default '' check(length(description)<=5000),
 status text not null default 'prepared' check(status in ('prepared','active','completed')),
 visibility text not null default 'master' check(visibility in ('master','campaign')),
 round_number integer not null default 0 check(round_number>=0),turn_index integer not null default 0 check(turn_index>=0),
 revision bigint not null default 1 check(revision>0),created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index campaign_encounters_list_idx on public.campaign_encounters(campaign_id,created_at desc);
create trigger bump_encounter_revision before update on public.campaign_encounters for each row execute function private.bump_revision();
create function private.guard_encounter_session() returns trigger language plpgsql set search_path='' as $$
begin
 if new.session_id is not null and not exists(select 1 from public.campaign_sessions s where s.id=new.session_id and s.campaign_id=new.campaign_id)
 then raise exception 'Encounter session belongs to another campaign'; end if;
 return new;
end $$;
create trigger guard_encounter_session before insert or update on public.campaign_encounters
 for each row execute function private.guard_encounter_session();
alter table public.campaign_encounters enable row level security;
create policy encounters_read on public.campaign_encounters for select to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id)
 or (visibility='campaign' and private.is_campaign_member(campaign_id))));
create policy encounters_insert on public.campaign_encounters for insert to authenticated with check(
 private.account_ready() and private.is_campaign_master(campaign_id) and created_by=auth.uid());
create policy encounters_update on public.campaign_encounters for update to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id))
 with check(private.account_ready() and private.is_campaign_master(campaign_id));
create policy encounters_delete_prepared on public.campaign_encounters for delete to authenticated using(
 private.account_ready() and status='prepared' and private.is_campaign_master(campaign_id));
revoke all on public.campaign_encounters from public,anon,authenticated;
grant select,delete on public.campaign_encounters to authenticated;
grant insert(campaign_id,session_id,title,description,visibility) on public.campaign_encounters to authenticated;
grant update(session_id,title,description,visibility) on public.campaign_encounters to authenticated;

create table public.encounter_participants (
 id uuid primary key default gen_random_uuid(),encounter_id uuid not null references public.campaign_encounters(id) on delete cascade,
 campaign_character_id uuid references public.campaign_characters(id) on delete restrict,
 display_name text not null check(length(trim(display_name)) between 1 and 120),
 kind text not null check(kind in ('player_character','npc','creature','temporary')),
 visibility text not null default 'master' check(visibility in ('master','campaign')),
 initiative_total numeric,initiative_source text check(initiative_source in ('roll','manual')),
 initiative_roll_id uuid references public.dice_rolls(id) on delete set null,
 turn_order integer check(turn_order>=0),revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index encounter_participants_order_idx on public.encounter_participants(encounter_id,turn_order);
create trigger bump_participant_revision before update on public.encounter_participants for each row execute function private.bump_revision();
create function private.guard_encounter_participant() returns trigger language plpgsql set search_path='' as $$
declare destination uuid;
begin
 select campaign_id into destination from public.campaign_encounters where id=new.encounter_id;
 if destination is null then raise exception 'Encounter unavailable'; end if;
 if new.campaign_character_id is not null and not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.campaign_id=destination)
 then raise exception 'Combatant belongs to another campaign'; end if;
 if (new.campaign_character_id is null) is distinct from (new.kind='temporary') then raise exception 'Invalid combatant kind'; end if;
 if new.campaign_character_id is not null and not exists(select 1 from public.campaign_characters c where c.id=new.campaign_character_id and c.kind=new.kind)
 then raise exception 'Combatant kind mismatch'; end if;
 return new;
end $$;
create trigger guard_encounter_participant before insert or update on public.encounter_participants
 for each row execute function private.guard_encounter_participant();
alter table public.encounter_participants enable row level security;
create policy participants_read on public.encounter_participants for select to authenticated using(
 private.account_ready() and exists(select 1 from public.campaign_encounters e where e.id=encounter_id
 and (private.is_campaign_master(e.campaign_id) or (e.visibility='campaign' and public.encounter_participants.visibility='campaign' and private.is_campaign_member(e.campaign_id)))));
create policy participants_insert on public.encounter_participants for insert to authenticated with check(
 private.account_ready() and exists(select 1 from public.campaign_encounters e where e.id=encounter_id and e.status='prepared' and private.is_campaign_master(e.campaign_id)));
create policy participants_update on public.encounter_participants for update to authenticated
 using(private.account_ready() and exists(select 1 from public.campaign_encounters e where e.id=encounter_id and private.is_campaign_master(e.campaign_id)))
 with check(private.account_ready() and exists(select 1 from public.campaign_encounters e where e.id=encounter_id and private.is_campaign_master(e.campaign_id)));
create policy participants_delete on public.encounter_participants for delete to authenticated using(
 private.account_ready() and exists(select 1 from public.campaign_encounters e where e.id=encounter_id and e.status='prepared' and private.is_campaign_master(e.campaign_id)));
revoke all on public.encounter_participants from public,anon,authenticated;
grant select,delete on public.encounter_participants to authenticated;
grant insert(encounter_id,campaign_character_id,display_name,kind,visibility) on public.encounter_participants to authenticated;
grant update(display_name,visibility) on public.encounter_participants to authenticated;

create table public.campaign_events (
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null references public.campaigns(id) on delete cascade,
 actor_id uuid not null references auth.users(id),command_id uuid not null,
 event_type text not null check(length(event_type) between 1 and 60),entity_type text not null check(length(entity_type) between 1 and 60),
 entity_id uuid,payload jsonb not null default '{}',
 visibility text not null check(visibility in ('master','campaign','recipient')),
 recipient_id uuid references auth.users(id) on delete set null,created_at timestamptz not null default now(),
 unique(actor_id,command_id),check(octet_length(payload::text)<=32768)
);
create index campaign_events_list_idx on public.campaign_events(campaign_id,created_at desc);
alter table public.campaign_events enable row level security;
create policy campaign_events_read on public.campaign_events for select to authenticated using(
 private.account_ready() and (private.is_campaign_master(campaign_id)
 or (private.is_campaign_member(campaign_id) and (visibility='campaign' or (visibility='recipient' and recipient_id=auth.uid())))));
revoke all on public.campaign_events from public,anon,authenticated;
grant select on public.campaign_events to authenticated;

alter table public.campaign_invites add column recipient_id uuid references auth.users(id) on delete cascade;
grant insert(recipient_id) on public.campaign_invites to authenticated;
create function private.guard_invite_recipient() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.recipient_id is not null and not exists(select 1 from public.managed_accounts a
  where a.user_id=new.recipient_id and a.active and not a.must_change_password and a.role='player')
 then raise exception 'Recipient account unavailable'; end if;
 return new;
end $$;
create trigger guard_invite_recipient before insert or update on public.campaign_invites
 for each row execute function private.guard_invite_recipient();

create or replace function public.preview_campaign_invite(p_code uuid)
returns table(campaign_id uuid,name text,description text,rule_pack text)
language sql stable security definer set search_path='' as $$
 select c.id,c.name,c.description,c.rule_pack from public.campaign_invites i
 join public.campaigns c on c.id=i.campaign_id
 where private.account_ready() and i.invite_code=p_code and i.is_active and i.expires_at>now() and i.uses<i.max_uses
 and (i.recipient_id is null or i.recipient_id=auth.uid()) and c.status<>'archived';
$$;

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
 insert into public.campaign_characters(campaign_id,owner_id,source_character_id,kind,name,notes,sheet_data)
 values(campaign_row.id,actor,personal.id,'player_character',personal.name,personal.concept,personal.sheet_data);
 update public.campaign_invites set uses=uses+1 where id=invite_row.id;
 return campaign_row.id;
end $$;

create function public.search_invitable_accounts(p_campaign uuid,p_prefix text)
returns table(user_id uuid,username text,display_name text)
language sql stable security definer set search_path='' as $$
 select a.user_id,a.username,a.display_name from public.managed_accounts a
 where private.account_ready() and private.is_campaign_master(p_campaign)
 and length(trim(p_prefix))>=2 and length(p_prefix)<=60 and a.role='player' and a.active and not a.must_change_password
 and (left(lower(a.username),length(trim(p_prefix)))=lower(trim(p_prefix))
  or left(lower(a.display_name),length(trim(p_prefix)))=lower(trim(p_prefix)))
 and not exists(select 1 from public.campaign_members m where m.campaign_id=p_campaign and m.user_id=a.user_id)
 order by a.username limit 20;
$$;
revoke all on function public.search_invitable_accounts(uuid,text) from public,anon,authenticated;
grant execute on function public.search_invitable_accounts(uuid,text) to authenticated;

create function public.list_campaign_participants(p_campaign uuid)
returns table(user_id uuid,display_name text,joined_at timestamptz)
language sql stable security definer set search_path='' as $$
 select m.user_id,a.display_name,m.joined_at from public.campaign_members m
 join public.managed_accounts a on a.user_id=m.user_id
 where m.campaign_id=p_campaign and private.account_ready()
 and (private.is_campaign_master(p_campaign) or private.is_campaign_member(p_campaign))
 order by m.joined_at;
$$;
revoke all on function public.list_campaign_participants(uuid) from public,anon,authenticated;
grant execute on function public.list_campaign_participants(uuid) to authenticated;

create function public.remove_campaign_member(p_campaign uuid,p_member uuid,p_command uuid)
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
 update public.campaign_characters set owner_id=null where campaign_id=p_campaign and owner_id=p_member;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(p_campaign,actor,p_command,'member_removed','account',p_member,'{}','master') returning * into saved;
 return saved;
end $$;
revoke all on function public.remove_campaign_member(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.remove_campaign_member(uuid,uuid,uuid) to authenticated;

create function public.set_campaign_session_status(p_session uuid,p_status text,p_revision bigint,p_command uuid)
returns public.campaign_events language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved public.campaign_events;session_row public.campaign_sessions%rowtype;
begin
 if actor is null or not private.account_ready() or p_status not in ('active','completed') then raise exception 'Comando inválido'; end if;
 select * into saved from public.campaign_events where actor_id=actor and command_id=p_command;
 if found then
  if not private.is_campaign_master(saved.campaign_id) or saved.entity_id<>p_session or saved.event_type<>('session_'||p_status)
  then raise exception 'Command reused or access revoked'; end if;
  return saved;
 end if;
 select * into session_row from public.campaign_sessions where id=p_session for update;
 if not found or not private.is_campaign_master(session_row.campaign_id) then raise exception 'Sessão indisponível'; end if;
 if session_row.revision<>p_revision or (p_status='active' and session_row.status<>'planned')
  or (p_status='completed' and session_row.status<>'active') then raise exception 'Estado ou revisão alterados'; end if;
 update public.campaign_sessions set status=p_status where id=p_session;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(session_row.campaign_id,actor,p_command,'session_'||p_status,'session',p_session,
  jsonb_build_object('number',session_row.session_number,'title',session_row.title),
  case when p_status='completed' and session_row.shared then 'campaign' else 'master' end) returning * into saved;
 return saved;
end $$;
revoke all on function public.set_campaign_session_status(uuid,text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.set_campaign_session_status(uuid,text,bigint,uuid) to authenticated;

create function public.reveal_campaign_clue(p_clue uuid,p_recipient uuid,p_command uuid)
returns public.clue_revelations language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();clue_row public.campaign_clues%rowtype;saved public.clue_revelations;
begin
 if actor is null or not private.account_ready() then raise exception 'Sem permissão'; end if;
 select * into saved from public.clue_revelations where actor_id=actor and command_id=p_command;
 if found then
  if not private.is_campaign_master(saved.campaign_id) or saved.clue_id<>p_clue or saved.recipient_id is distinct from p_recipient
  then raise exception 'Command reused or access revoked'; end if;
  return saved;
 end if;
 select * into clue_row from public.campaign_clues where id=p_clue for update;
 if not found or not private.is_campaign_master(clue_row.campaign_id) or clue_row.status='archived' then raise exception 'Pista indisponível'; end if;
 if p_recipient is not null and not exists(select 1 from public.campaign_members where campaign_id=clue_row.campaign_id and user_id=p_recipient)
 then raise exception 'Destinatário não participa da campanha'; end if;
 insert into public.clue_revelations(clue_id,campaign_id,actor_id,command_id,recipient_id,title,description,media_asset_id)
 values(p_clue,clue_row.campaign_id,actor,p_command,p_recipient,clue_row.title,clue_row.description,clue_row.media_asset_id)
 returning * into saved;
 update public.campaign_clues set status='revealed' where id=p_clue;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility,recipient_id)
 values(clue_row.campaign_id,actor,p_command,'clue_revealed','clue',p_clue,
  jsonb_build_object('title',clue_row.title),case when p_recipient is null then 'campaign' else 'recipient' end,p_recipient);
 return saved;
end $$;
revoke all on function public.reveal_campaign_clue(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.reveal_campaign_clue(uuid,uuid,uuid) to authenticated;

create function public.delete_empty_campaign(p_campaign uuid,p_revision bigint,p_name text)
returns boolean language plpgsql security definer set search_path='' as $$
declare campaign_row public.campaigns%rowtype;
begin
 if not private.account_ready() then raise exception 'Sem permissão'; end if;
 select * into campaign_row from public.campaigns where id=p_campaign for update;
 if not found or not private.is_campaign_master(p_campaign) or campaign_row.revision<>p_revision or campaign_row.name<>p_name
 then raise exception 'Campanha ou revisão indisponível'; end if;
 if exists(select 1 from public.campaign_members where campaign_id=p_campaign)
 or exists(select 1 from public.campaign_invites where campaign_id=p_campaign)
 or exists(select 1 from public.campaign_characters where campaign_id=p_campaign)
 or exists(select 1 from public.creations where campaign_id=p_campaign)
 or exists(select 1 from public.media_assets where campaign_id=p_campaign)
 or exists(select 1 from public.campaign_sessions where campaign_id=p_campaign)
 or exists(select 1 from public.campaign_clues where campaign_id=p_campaign)
 or exists(select 1 from public.campaign_encounters where campaign_id=p_campaign)
 or exists(select 1 from public.campaign_events where campaign_id=p_campaign)
 or exists(select 1 from public.entity_secrets where campaign_id=p_campaign)
 then raise exception 'Campanha contém registros; arquive em vez de excluir'; end if;
 delete from public.campaigns where id=p_campaign;
 return true;
end $$;
revoke all on function public.delete_empty_campaign(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.delete_empty_campaign(uuid,bigint,text) to authenticated;

create function public.set_encounter_initiative(p_participant uuid,p_roll uuid,p_manual numeric,p_revision bigint,p_command uuid)
returns public.campaign_events language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved public.campaign_events;participant public.encounter_participants%rowtype;
 encounter public.campaign_encounters%rowtype;roll public.dice_rolls%rowtype;result_value numeric;source_name text;target_encounter uuid;
begin
 if actor is null or not private.account_ready() or num_nonnulls(p_roll,p_manual)<>1
 or (p_manual is not null and (p_manual < -10000 or p_manual > 10000)) then raise exception 'Iniciativa inválida'; end if;
 select * into saved from public.campaign_events where actor_id=actor and command_id=p_command;
 if found then
  if not private.is_campaign_master(saved.campaign_id) or saved.entity_id<>p_participant or saved.event_type<>'initiative_set'
   or saved.payload->>'roll_id' is distinct from p_roll::text
   or (p_manual is not null and (saved.payload->>'value')::numeric is distinct from p_manual)
   or (p_manual is null and saved.payload->>'source'<>'roll')
  then raise exception 'Command reused or access revoked'; end if;
  return saved;
 end if;
 select encounter_id into target_encounter from public.encounter_participants where id=p_participant;
 select * into encounter from public.campaign_encounters where id=target_encounter for update;
 if not found or not private.is_campaign_master(encounter.campaign_id) or encounter.status='completed' then raise exception 'Encontro indisponível'; end if;
 select * into participant from public.encounter_participants where id=p_participant for update;
 if not found or participant.revision<>p_revision then raise exception 'Participante ou revisão alterados'; end if;
 if p_roll is not null then
  select * into roll from public.dice_rolls where id=p_roll and campaign_id=encounter.campaign_id
   and campaign_character_id=participant.campaign_character_id and action_type='skill'
   and result #>> '{details,skill}'='iniciativa';
  if not found or jsonb_typeof(roll.result->'total')<>'number' then raise exception 'Rolagem de iniciativa indisponível'; end if;
  result_value:=(roll.result->>'total')::numeric;source_name:='roll';
 else result_value:=p_manual;source_name:='manual';end if;
 update public.encounter_participants set initiative_total=result_value,initiative_source=source_name,initiative_roll_id=p_roll
 where id=p_participant;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(encounter.campaign_id,actor,p_command,'initiative_set','participant',p_participant,
  jsonb_build_object('value',result_value,'source',source_name,'roll_id',p_roll),
  case when encounter.visibility='campaign' and participant.visibility='campaign' then 'campaign' else 'master' end)
 returning * into saved;
 return saved;
end $$;
revoke all on function public.set_encounter_initiative(uuid,uuid,numeric,bigint,uuid) from public,anon,authenticated;
grant execute on function public.set_encounter_initiative(uuid,uuid,numeric,bigint,uuid) to authenticated;

create function public.set_encounter_order(p_encounter uuid,p_order uuid[],p_revision bigint,p_command uuid)
returns public.campaign_events language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved public.campaign_events;encounter public.campaign_encounters%rowtype;
 total integer;matched integer;position integer;item uuid;
begin
 if actor is null or not private.account_ready() then raise exception 'Sem permissão'; end if;
 select * into saved from public.campaign_events where actor_id=actor and command_id=p_command;
 if found then
  if not private.is_campaign_master(saved.campaign_id) or saved.entity_id<>p_encounter or saved.event_type<>'encounter_ordered'
   or saved.payload->'order' is distinct from to_jsonb(p_order)
  then raise exception 'Command reused or access revoked'; end if;
  return saved;
 end if;
 select * into encounter from public.campaign_encounters where id=p_encounter for update;
 if not found or not private.is_campaign_master(encounter.campaign_id) or encounter.status<>'prepared' or encounter.revision<>p_revision
 then raise exception 'Encontro ou revisão indisponível'; end if;
 select count(*),count(*) filter(where id=any(p_order)) into total,matched
 from public.encounter_participants where encounter_id=p_encounter;
 if total=0 or cardinality(p_order)<>total or matched<>total or
  (select count(distinct x) from unnest(p_order) x)<>total then raise exception 'Ordem incompleta ou duplicada'; end if;
 position:=0;
 foreach item in array p_order loop
  update public.encounter_participants set turn_order=position where id=item and encounter_id=p_encounter;
  position:=position+1;
 end loop;
 update public.campaign_encounters set updated_at=now() where id=p_encounter;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(encounter.campaign_id,actor,p_command,'encounter_ordered','encounter',p_encounter,
  jsonb_build_object('count',total,'order',p_order),'master') returning * into saved;
 return saved;
end $$;
revoke all on function public.set_encounter_order(uuid,uuid[],bigint,uuid) from public,anon,authenticated;
grant execute on function public.set_encounter_order(uuid,uuid[],bigint,uuid) to authenticated;

create function public.command_encounter(p_encounter uuid,p_action text,p_revision bigint,p_command uuid)
returns public.campaign_events language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved public.campaign_events;encounter public.campaign_encounters%rowtype;
 total integer;ordered integer;next_round integer;next_turn integer;next_status text;
begin
 if actor is null or not private.account_ready() or p_action not in ('start','next','end') then raise exception 'Comando inválido'; end if;
 select * into saved from public.campaign_events where actor_id=actor and command_id=p_command;
 if found then
  if not private.is_campaign_master(saved.campaign_id) or saved.entity_id<>p_encounter or saved.event_type<>('encounter_'||p_action)
  then raise exception 'Command reused or access revoked'; end if;
  return saved;
 end if;
 select * into encounter from public.campaign_encounters where id=p_encounter for update;
 if not found or not private.is_campaign_master(encounter.campaign_id) or encounter.revision<>p_revision
 then raise exception 'Encontro ou revisão alterados'; end if;
 select count(*),count(turn_order) into total,ordered from public.encounter_participants where encounter_id=p_encounter;
 next_round:=encounter.round_number;next_turn:=encounter.turn_index;next_status:=encounter.status;
 if p_action='start' then
  if encounter.status<>'prepared' or total=0 or ordered<>total then raise exception 'Ordem incompleta'; end if;
  next_status:='active';next_round:=1;next_turn:=0;
 elsif p_action='next' then
  if encounter.status<>'active' or total=0 then raise exception 'Encontro não está ativo'; end if;
  if next_turn+1>=total then next_turn:=0;next_round:=next_round+1;
  else next_turn:=next_turn+1;end if;
 else
  if encounter.status<>'active' then raise exception 'Encontro não está ativo'; end if;
  next_status:='completed';
 end if;
 update public.campaign_encounters set status=next_status,round_number=next_round,turn_index=next_turn where id=p_encounter;
 insert into public.campaign_events(campaign_id,actor_id,command_id,event_type,entity_type,entity_id,payload,visibility)
 values(encounter.campaign_id,actor,p_command,'encounter_'||p_action,'encounter',p_encounter,
  jsonb_build_object('status',next_status,'round',next_round,'turn',next_turn),encounter.visibility) returning * into saved;
 return saved;
end $$;
revoke all on function public.command_encounter(uuid,text,bigint,uuid) from public,anon,authenticated;
grant execute on function public.command_encounter(uuid,text,bigint,uuid) to authenticated;

-- Realtime só publica tabelas cuja leitura é protegida por RLS. O cliente refaz
-- SELECT após cada aviso; WAL não substitui a consulta autorizada.
do $$ declare item text; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach item in array array['campaign_characters','campaign_sessions','clue_revelations','campaign_encounters','campaign_events'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=item) then
    execute format('alter publication supabase_realtime add table public.%I',item);
   end if;
  end loop;
 end if;
end $$;

commit;
