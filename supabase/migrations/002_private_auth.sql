-- MESA: autenticação privada. Incremental, transacional e reexecutável.
-- Não altera usuários, senhas ou dados de jogo existentes. Contas sem vínculo ficam sem acesso.
begin;
-- A API de signup não pode definir app_metadata. Apenas criação administrativa.
create or replace function private.require_managed_creation()
returns trigger language plpgsql set search_path = '' as $$
begin
 if coalesce(new.raw_app_meta_data->>'mesa_username','') !~ '^[a-z][a-z0-9._-]{2,59}$' then
  raise exception 'Cadastro público desabilitado.';
 end if;
 return new;
end $$;
revoke all on function private.require_managed_creation() from public, anon, authenticated;
drop trigger if exists mesa_managed_creation on auth.users;
create trigger mesa_managed_creation before insert on auth.users for each row execute function private.require_managed_creation();
create table if not exists public.managed_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 username text not null unique check (username ~ '^[a-z][a-z0-9._-]{2,59}$'),
 display_name text not null check (char_length(display_name) between 1 and 70),
 role text not null check (role in ('admin','master','player')),
 active boolean not null default true,
 must_change_password boolean not null default true,
 updated_at timestamptz not null default now()
);
alter table public.managed_accounts enable row level security;
revoke all on public.managed_accounts from public, anon, authenticated;
grant select on public.managed_accounts to authenticated;
grant all on public.managed_accounts to service_role;
drop policy if exists managed_account_self on public.managed_accounts;
create policy managed_account_self on public.managed_accounts for select to authenticated
 using (user_id = (select auth.uid()));
-- username ASCII normalizado em minúsculas: UNIQUE também impede colisões de caixa.
create or replace function private.account_ready()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.managed_accounts where user_id=auth.uid() and active and not must_change_password);
$$;
create or replace function private.can_master()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.managed_accounts where user_id=auth.uid() and active and not must_change_password and role in ('admin','master'));
$$;
create or replace function private.is_campaign_master(p_campaign_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select private.can_master() and exists(select 1 from public.campaigns where id=p_campaign_id and owner_id=auth.uid());
$$;
-- Políticas restritivas compõem AND com as permissivas da 001, inclusive em sessões antigas.
do $$ declare t text; begin
 foreach t in array array['profiles','characters','campaigns','campaign_members','campaign_invites','campaign_characters'] loop
  execute format('drop policy if exists private_account_required on public.%I',t);
  execute format('create policy private_account_required on public.%I as restrictive for all to authenticated using (private.account_ready()) with check (private.account_ready())',t);
 end loop;
end $$;
drop policy if exists campaigns_insert_own on public.campaigns;
create policy campaigns_insert_own on public.campaigns for insert to authenticated
 with check (owner_id=auth.uid() and private.can_master());
drop policy if exists campaigns_update_own on public.campaigns;
create policy campaigns_update_own on public.campaigns for update to authenticated
 using (private.is_campaign_master(id)) with check (owner_id=auth.uid() and private.can_master());
drop policy if exists campaigns_delete_own on public.campaigns;
create policy campaigns_delete_own on public.campaigns for delete to authenticated using (private.is_campaign_master(id));
-- Retirar qualquer acesso pelo owner_id se não houver associação à campanha.
drop policy if exists campaign_characters_select_allowed on public.campaign_characters;
create policy campaign_characters_select_allowed on public.campaign_characters for select to authenticated
 using ((owner_id=auth.uid() and private.is_campaign_member(campaign_id)) or private.is_campaign_master(campaign_id));
-- A conclusão é atômica com a alteração REAL do hash pelo Supabase Auth.
-- Alterar user_metadata não libera o primeiro acesso.
create or replace function private.password_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.encrypted_password is distinct from old.encrypted_password and coalesce(old.encrypted_password,'') <> '' then
  update public.managed_accounts set must_change_password=false, updated_at=now() where user_id=new.id;
 end if;
 return new;
end $$;
drop trigger if exists mesa_password_changed on auth.users;
create trigger mesa_password_changed after update of encrypted_password on auth.users
 for each row execute function private.password_changed();
-- Ativar no Dashboard: Auth > Hooks > Custom Access Token.
-- Bloqueia emissão/refresh de tokens mesmo ao contornar a Edge Function.
create or replace function public.mesa_access_token_hook(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.managed_accounts where user_id=(event->>'user_id')::uuid and active) then
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Acesso não autorizado.'));
 end if;
 return jsonb_build_object('claims',event->'claims');
end $$;
revoke all on function public.mesa_access_token_hook(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.mesa_access_token_hook(jsonb) to supabase_auth_admin;
-- Diretório apenas para backend administrativo, nunca para a API pública.
create or replace function public.resolve_mesa_login(p_username text)
returns table(email text, active boolean) language sql stable security definer set search_path = '' as $$
 select u.email,a.active from public.managed_accounts a join auth.users u on u.id=a.user_id where a.username=p_username;
$$;
create table if not exists private.login_buckets (
 bucket text primary key, window_start timestamptz not null, attempts integer not null
);
revoke all on private.login_buckets from public, anon, authenticated;
-- Contador persistente/atômico, também para nomes inexistentes; falha fechada.
create or replace function public.consume_mesa_login(p_bucket text, p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer; begin
 if p_limit not between 1 and 1000 or length(p_bucket)>100 then return false; end if;
 delete from private.login_buckets where window_start < now()-interval '1 day';
 insert into private.login_buckets as b values(p_bucket,now(),1)
 on conflict(bucket) do update set
 attempts=case when b.window_start < now()-interval '15 minutes' then 1 else b.attempts+1 end,
 window_start=case when b.window_start < now()-interval '15 minutes' then now() else b.window_start end
 returning attempts into n;
 return n<=p_limit;
end $$;
revoke all on function public.resolve_mesa_login(text), public.consume_mesa_login(text,integer) from public, anon, authenticated;
grant execute on function public.resolve_mesa_login(text), public.consume_mesa_login(text,integer) to service_role;
-- Administração autenticada: não concede poder sobre campanhas de outros mestres.
create or replace function public.admin_set_mesa_account(p_user_id uuid, p_role text, p_active boolean, p_require_password boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if not private.account_ready() or not exists(select 1 from public.managed_accounts where user_id=auth.uid() and role='admin') then
  raise exception 'Acesso não autorizado.';
 end if;
 if p_user_id=auth.uid() then raise exception 'Não altere sua própria autorização.'; end if;
 if p_role is null or p_role not in ('admin','master','player') or p_active is null or p_require_password is null then raise exception 'Parâmetros inválidos.'; end if;
 update public.managed_accounts set role=p_role, active=p_active,
 must_change_password=must_change_password or p_require_password, updated_at=now() where user_id=p_user_id;
 if not found then raise exception 'Conta não encontrada.'; end if;
end $$;
revoke all on function public.admin_set_mesa_account(uuid,text,boolean,boolean) from public, anon;
grant execute on function public.admin_set_mesa_account(uuid,text,boolean,boolean) to authenticated;
revoke all on function private.account_ready(),private.can_master(),private.password_changed() from public,anon,authenticated;
grant execute on function private.account_ready(),private.can_master() to authenticated;
create or replace function public.join_campaign_by_code(p_code uuid, p_character_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_invite public.campaign_invites%rowtype;
  v_character public.characters%rowtype;
  v_campaign public.campaigns%rowtype;
begin
  if not private.account_ready() then raise exception 'Acesso não autorizado.'; end if;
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

revoke all on function public.preview_campaign_invite(uuid) from public,anon;
-- Acesso ao preview exige conta pronta, mesmo sendo SECURITY DEFINER.
create or replace function public.preview_campaign_invite(p_code uuid)
returns table (campaign_id uuid, name text, description text, rule_pack text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.description, c.rule_pack
  from public.campaign_invites i
  join public.campaigns c on c.id = i.campaign_id
  where private.account_ready() and i.invite_code = p_code and i.is_active = true
    and i.expires_at > now() and i.uses < i.max_uses;
$$;
revoke all on function public.preview_campaign_invite(uuid) from public, anon, authenticated;
grant execute on function public.preview_campaign_invite(uuid) to authenticated;

grant usage on schema public to supabase_auth_admin;commit;
