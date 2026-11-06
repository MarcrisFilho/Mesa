-- Etapa 06: histórico de resultados gerados pela Edge Function. Não executar automaticamente.
begin;
create table public.dice_rolls (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null references auth.users(id),
 command_id uuid not null,
 request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
 character_id uuid references public.characters(id) on delete set null,
 campaign_character_id uuid references public.campaign_characters(id) on delete set null,
 campaign_id uuid references public.campaigns(id) on delete set null,
 visibility text not null check(visibility in ('personal','campaign','master')),
 action_type text not null check(action_type in ('manual','skill','attack','damage')),
 name text not null check(length(name) between 1 and 120),
 result jsonb not null check(jsonb_typeof(result)='object' and octet_length(result::text)<=65536),
 created_at timestamptz not null default now(),
 unique(actor_id,command_id),
 check(num_nonnulls(character_id,campaign_character_id)<=1),
 check((visibility='personal' and campaign_id is null) or (visibility in ('campaign','master') and campaign_id is not null))
);
create index dice_rolls_personal_idx on public.dice_rolls(actor_id,created_at desc) where visibility='personal';
create index dice_rolls_campaign_idx on public.dice_rolls(campaign_id,created_at desc) where visibility='campaign';
create index dice_rolls_master_idx on public.dice_rolls(campaign_id,created_at desc) where visibility='master';
alter table public.dice_rolls enable row level security;
create policy dice_rolls_read on public.dice_rolls for select to authenticated using (
 private.account_ready() and (
  (visibility='personal' and actor_id=auth.uid())
  or (visibility='campaign' and (private.is_campaign_master(campaign_id) or private.is_campaign_member(campaign_id)))
  or (visibility='master' and private.is_campaign_master(campaign_id))
 ));
revoke all on public.dice_rolls from public,anon,authenticated;
grant select on public.dice_rolls to authenticated;
grant select,insert on public.dice_rolls to service_role;

-- The Edge Function alone has EXECUTE. Idempotency and revision check happen
-- inside one transaction; no browser role may submit a result.
create function public.record_dice_roll(p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,p_campaign uuid,p_visibility text,p_type text,p_name text,p_result jsonb,p_revision bigint)
returns public.dice_rolls language plpgsql security invoker set search_path='' as $$
declare saved public.dice_rolls; actual bigint;
begin
 select * into saved from public.dice_rolls where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused with different request'; end if;
  return saved;
 end if;
 if p_personal is not null then select revision into actual from public.characters where id=p_personal;
 elsif p_campaign_character is not null then select revision into actual from public.campaign_characters where id=p_campaign_character; end if;
 if (p_personal is not null or p_campaign_character is not null) and actual is distinct from p_revision then raise exception 'Sheet revision changed'; end if;
 insert into public.dice_rolls(actor_id,command_id,request_hash,character_id,campaign_character_id,campaign_id,visibility,action_type,name,result)
 values(p_actor,p_command,p_hash,p_personal,p_campaign_character,p_campaign,p_visibility,p_type,p_name,p_result)
 on conflict(actor_id,command_id) do nothing returning * into saved;
 if not found then
  select * into saved from public.dice_rolls where actor_id=p_actor and command_id=p_command;
  if saved.request_hash<>p_hash then raise exception 'Command reused with different request'; end if;
 end if;
 return saved;
end $$;
revoke all on function public.record_dice_roll(uuid,uuid,text,uuid,uuid,uuid,text,text,text,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.record_dice_roll(uuid,uuid,text,uuid,uuid,uuid,text,text,text,jsonb,bigint) to service_role;
commit;
