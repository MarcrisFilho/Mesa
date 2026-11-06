-- Etapa 07. Aplicar somente após revisar/aplicar a migration da Etapa 06.
begin;
create table public.game_actions (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references auth.users(id),
 command_id uuid not null, request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
 character_id uuid references public.characters(id) on delete set null,
 campaign_character_id uuid references public.campaign_characters(id) on delete set null,
 campaign_id uuid references public.campaigns(id) on delete set null,
 action_type text not null check(action_type='resource'), resource_key text not null,
 before_value numeric not null, delta numeric not null, after_value numeric not null,
 resulting_revision bigint not null, reason text not null default '' check(length(reason)<=240),
 created_at timestamptz not null default now(), unique(actor_id,command_id),
 check(num_nonnulls(character_id,campaign_character_id)=1)
);
create index game_actions_personal_idx on public.game_actions(character_id,created_at desc);
create index game_actions_campaign_idx on public.game_actions(campaign_id,created_at desc);
alter table public.game_actions enable row level security;
create policy game_actions_read on public.game_actions for select to authenticated using (
 private.account_ready() and ((character_id is not null and exists(select 1 from public.characters c where c.id=character_id and c.owner_id=auth.uid()))
 or (campaign_character_id is not null and (private.is_campaign_master(campaign_id)
  or exists(select 1 from public.campaign_characters cc where cc.id=campaign_character_id and cc.owner_id=auth.uid())))));
revoke all on public.game_actions from public,anon,authenticated;
grant select on public.game_actions to authenticated;
grant select,insert on public.game_actions to service_role;

create function public.record_resource_action(p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,p_key text,p_delta numeric,p_max numeric,p_reason text,p_revision bigint)
returns public.game_actions language plpgsql security invoker set search_path='' as $$
declare saved public.game_actions; old_row record; current_value numeric; next_value numeric; dest_campaign uuid;
begin
 select * into saved from public.game_actions where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if num_nonnulls(p_personal,p_campaign_character)<>1 or p_key not in ('pv','pe','sanidade')
 or p_delta=0 or abs(p_delta)>1000000 or p_max<0 or p_max>1000000000 or length(coalesce(p_reason,''))>240 then raise exception 'Invalid resource command'; end if;
 if p_personal is not null then
  select id,revision,sheet_data into old_row from public.characters where id=p_personal for update;
 else
  select id,revision,sheet_data,campaign_id into old_row from public.campaign_characters where id=p_campaign_character for update;
  dest_campaign:=old_row.campaign_id;
 end if;
 if not found then raise exception 'Sheet unavailable'; end if;
 select * into saved from public.game_actions where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if old_row.revision<>p_revision then raise exception 'Sheet revision changed'; end if;
 if jsonb_typeof(old_row.sheet_data #> array['resources',p_key,'current'])<>'number' then raise exception 'Current resource undefined'; end if;
 current_value:=(old_row.sheet_data #>> array['resources',p_key,'current'])::numeric;
 next_value:=least(p_max,greatest(0,current_value+p_delta));
 if p_personal is not null then
  update public.characters set sheet_data=jsonb_set(sheet_data,array['resources',p_key,'current'],to_jsonb(next_value)) where id=p_personal;
 else
  update public.campaign_characters set sheet_data=jsonb_set(sheet_data,array['resources',p_key,'current'],to_jsonb(next_value)) where id=p_campaign_character;
 end if;
 insert into public.game_actions(actor_id,command_id,request_hash,character_id,campaign_character_id,campaign_id,action_type,resource_key,before_value,delta,after_value,resulting_revision,reason)
 values(p_actor,p_command,p_hash,p_personal,p_campaign_character,dest_campaign,'resource',p_key,current_value,p_delta,next_value,old_row.revision+1,coalesce(p_reason,'')) returning * into saved;
 return saved;
end $$;
revoke all on function public.record_resource_action(uuid,uuid,text,uuid,uuid,text,numeric,numeric,text,bigint) from public,anon,authenticated;
grant execute on function public.record_resource_action(uuid,uuid,text,uuid,uuid,text,numeric,numeric,text,bigint) to service_role;
commit;
