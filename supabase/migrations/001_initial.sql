-- MESA · migration 001 · fundação (auth, personagens, campanhas, convites)
-- Rode APENAS no SQL Editor do seu próprio projeto Supabase.
-- Regras completas, logs, tabletop, arquivos e realtime entram em migrações posteriores.

begin;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Reutilizável para manter updated_at atualizado.
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Aventureiro' check (char_length(display_name) between 1 and 70),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function private.on_auth_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1), 'Aventureiro'), 70))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger create_profile_after_signup
  after insert on auth.users
  for each row execute function private.on_auth_user_created();

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 90),
  concept text not null default '' check (char_length(concept) <= 1000),
  ruleset text not null default 'base' check (ruleset in ('base','base_survival')),
  sheet_data jsonb not null default '{}'::jsonb check (jsonb_typeof(sheet_data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index characters_owner_idx on public.characters(owner_id);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 90),
  description text not null default '' check (char_length(description) <= 1000),
  rule_pack text not null default 'base' check (rule_pack in ('base','base_survival')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index campaigns_owner_idx on public.campaigns(owner_id);

create table public.campaign_members (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
create index campaign_members_user_idx on public.campaign_members(user_id);

create table public.campaign_invites (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  invite_code uuid not null unique default gen_random_uuid(),
  is_active boolean not null default true,
  max_uses integer not null default 20 check (max_uses between 1 and 1000),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  constraint invite_uses_within_limit check (uses <= max_uses)
);
create index campaign_invites_campaign_idx on public.campaign_invites(campaign_id);

-- Instância da ficha dentro da campanha. Sem sincronização automática com original.
create table public.campaign_characters (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_id uuid references auth.users(id) on delete set null,
  source_character_id uuid references public.characters(id) on delete set null,
  kind text not null check (kind in ('player_character','npc','creature','other')),
  name text not null check (char_length(trim(name)) between 1 and 90),
  notes text not null default '',
  sheet_data jsonb not null default '{}'::jsonb check (jsonb_typeof(sheet_data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint campaign_character_owner_kind check (
    -- Após excluir a conta, preservar a instância sob controle do mestre.
    (kind = 'player_character')
    or (kind <> 'player_character' and owner_id is null)
  )
);
create index campaign_characters_campaign_idx on public.campaign_characters(campaign_id);
create index campaign_characters_owner_idx on public.campaign_characters(owner_id);
create unique index campaign_characters_one_per_player_idx
  on public.campaign_characters(campaign_id, owner_id) where kind = 'player_character';

create trigger touch_profiles before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger touch_characters before update on public.characters
  for each row execute function private.touch_updated_at();
create trigger touch_campaigns before update on public.campaigns
  for each row execute function private.touch_updated_at();
create trigger touch_campaign_characters before update on public.campaign_characters
  for each row execute function private.touch_updated_at();

-- SECURITY DEFINER em schema não exposto: verificam acesso sem recursão em policies.
create or replace function private.is_campaign_master(p_campaign_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.campaigns c
    where c.id = p_campaign_id and c.owner_id = (select auth.uid())
  );
$$;
create or replace function private.is_campaign_member(p_campaign_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.campaign_members m
    where m.campaign_id = p_campaign_id and m.user_id = (select auth.uid())
  );
$$;

alter table public.profiles enable row level security;
alter table public.characters enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_members enable row level security;
alter table public.campaign_invites enable row level security;
alter table public.campaign_characters enable row level security;

-- Regras explícitas por operação: nunca depender só de restrições do React.
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy characters_select_own on public.characters for select to authenticated
  using (owner_id = (select auth.uid()));
create policy characters_insert_own on public.characters for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy characters_update_own on public.characters for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy characters_delete_own on public.characters for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy campaigns_select_allowed on public.campaigns for select to authenticated
  using (owner_id = (select auth.uid()) or private.is_campaign_member(id));
create policy campaigns_insert_own on public.campaigns for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy campaigns_update_own on public.campaigns for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy campaigns_delete_own on public.campaigns for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy memberships_select_allowed on public.campaign_members for select to authenticated
  using (user_id = (select auth.uid()) or private.is_campaign_master(campaign_id));
-- Não há inserção/remoção direta de membros: ingresso via RPC validada.

create policy invites_select_master on public.campaign_invites for select to authenticated
  using (private.is_campaign_master(campaign_id));
create policy invites_insert_master on public.campaign_invites for insert to authenticated
  with check (private.is_campaign_master(campaign_id) and created_by = (select auth.uid()));
create policy invites_update_master on public.campaign_invites for update to authenticated
  using (private.is_campaign_master(campaign_id))
  with check (private.is_campaign_master(campaign_id) and created_by = (select auth.uid()));
create policy invites_delete_master on public.campaign_invites for delete to authenticated
  using (private.is_campaign_master(campaign_id));

create policy campaign_characters_select_allowed on public.campaign_characters for select to authenticated
  using ((owner_id = (select auth.uid()) and private.is_campaign_member(campaign_id))
    or private.is_campaign_master(campaign_id));
create policy campaign_characters_insert_master on public.campaign_characters for insert to authenticated
  with check (private.is_campaign_master(campaign_id)
    and kind in ('npc','creature','other') and owner_id is null and source_character_id is null);
create policy campaign_characters_update_master on public.campaign_characters for update to authenticated
  using (private.is_campaign_master(campaign_id))
  with check (private.is_campaign_master(campaign_id));
create policy campaign_characters_delete_master on public.campaign_characters for delete to authenticated
  using (private.is_campaign_master(campaign_id));

-- Preview expõe SOMENTE os metadados que o mestre compartilhou ao gerar o link.
-- UUID aleatório e validade curta evitam enumeração trivial de convites.
create or replace function public.preview_campaign_invite(p_code uuid)
returns table (campaign_id uuid, name text, description text, rule_pack text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.description, c.rule_pack
  from public.campaign_invites i
  join public.campaigns c on c.id = i.campaign_id
  where i.invite_code = p_code and i.is_active = true
    and i.expires_at > now() and i.uses < i.max_uses;
$$;
revoke all on function public.preview_campaign_invite(uuid) from public, anon, authenticated;
grant execute on function public.preview_campaign_invite(uuid) to anon, authenticated;

-- Join é transacional e serializado por bloqueio do convite.
-- Não permite forjar vínculo nem modificar original de outro usuário.
create or replace function public.join_campaign_by_code(p_code uuid, p_character_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_invite public.campaign_invites%rowtype;
  v_character public.characters%rowtype;
  v_campaign public.campaigns%rowtype;
begin
  if v_user is null then raise exception 'Faça login para aceitar o convite.'; end if;

  select * into v_invite from public.campaign_invites
  where invite_code = p_code and is_active and expires_at > now() and uses < max_uses
  for update;
  if not found then raise exception 'Convite inválido, expirado ou esgotado.'; end if;

  select * into v_campaign from public.campaigns where id = v_invite.campaign_id;
  if v_campaign.owner_id = v_user then raise exception 'O mestre já administra esta campanha.'; end if;

  select * into v_character from public.characters
  where id = p_character_id and owner_id = v_user;
  if not found then raise exception 'O personagem não pertence à sua conta.'; end if;

  if v_campaign.rule_pack = 'base' and v_character.ruleset = 'base_survival' then
    raise exception 'Esta campanha usa apenas o livro básico. Escolha um personagem compatível.';
  end if;

  if exists (select 1 from public.campaign_members
             where campaign_id = v_campaign.id and user_id = v_user) then
    raise exception 'Você já participa desta campanha.';
  end if;

  insert into public.campaign_members (campaign_id, user_id)
    values (v_campaign.id, v_user);

  insert into public.campaign_characters
    (campaign_id, owner_id, source_character_id, kind, name, notes, sheet_data)
  values (v_campaign.id, v_user, v_character.id, 'player_character',
          v_character.name, v_character.concept, v_character.sheet_data);

  update public.campaign_invites set uses = uses + 1 where id = v_invite.id;
  return v_campaign.id;
end;
$$;
revoke all on function public.join_campaign_by_code(uuid, uuid) from public, anon, authenticated;
grant execute on function public.join_campaign_by_code(uuid, uuid) to authenticated;

-- Remover grants herdadas do projeto, inclusive TRUNCATE (não protegido por RLS).
revoke all on public.profiles, public.characters, public.campaigns,
  public.campaign_members, public.campaign_invites, public.campaign_characters
  from public, anon, authenticated;
-- RLS escolhe as linhas; grants por coluna impedem reatribuir vínculos/IDs.
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, delete on public.characters to authenticated;
grant insert (owner_id, name, concept, ruleset, sheet_data) on public.characters to authenticated;
grant update (name, concept, ruleset, sheet_data) on public.characters to authenticated;
grant select, delete on public.campaigns to authenticated;
grant insert (owner_id, name, description, rule_pack) on public.campaigns to authenticated;
grant update (name, description, rule_pack) on public.campaigns to authenticated;
grant select on public.campaign_members to authenticated;
grant select, delete on public.campaign_invites to authenticated;
grant insert (campaign_id, created_by) on public.campaign_invites to authenticated;
grant update (is_active) on public.campaign_invites to authenticated;
grant select, delete on public.campaign_characters to authenticated;
grant insert (campaign_id, kind, name, notes, sheet_data) on public.campaign_characters to authenticated;
grant update (name, notes, sheet_data) on public.campaign_characters to authenticated;

revoke all on function private.touch_updated_at(), private.on_auth_user_created(),
  private.is_campaign_master(uuid), private.is_campaign_member(uuid) from public, anon, authenticated;
grant execute on function private.is_campaign_master(uuid), private.is_campaign_member(uuid) to authenticated;

commit;
