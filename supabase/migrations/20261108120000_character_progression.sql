-- Etapa 08: aplicar depois de 001–007; não executar automaticamente.
begin;
create function private.guard_standard_nex() returns trigger language plpgsql set search_path='' as $$
declare mode text; value numeric;
begin
 -- Existing legacy rows remain untouched; new personal rows must use the v1 creator.
 if tg_op='INSERT' and tg_table_name='characters' and current_user<>'service_role'
    and (new.sheet_data->>'schema_version' is distinct from '1'
         or new.sheet_data #>> '{identity,nex}' is distinct from '5')
 then raise exception 'Standard characters start at NEX 5'; end if;
 -- A direct NEX edit stays forbidden even while switching to a manual/level profile.
 if tg_op='UPDATE' and current_user<>'service_role'
    and new.sheet_data #> '{identity,nex}' is distinct from old.sheet_data #> '{identity,nex}'
 then raise exception 'Use progression command'; end if;
 if new.sheet_data->>'schema_version' is distinct from '1' then return new; end if;
 mode:=coalesce(new.sheet_data #>> '{modules,mesa_editor_v1,progression_mode}','nex');
 if mode<>'nex' then return new; end if;
 if new.sheet_data #> '{identity,nex}' is null or new.sheet_data #> '{identity,nex}'='null'::jsonb then return new; end if;
 value:=(new.sheet_data #>> '{identity,nex}')::numeric;
 if value not in (5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99) then raise exception 'Invalid standard NEX'; end if;
 return new;
end $$;
create trigger guard_nex before insert or update of sheet_data on public.characters for each row execute function private.guard_standard_nex();
create trigger guard_nex before insert or update of sheet_data on public.campaign_characters for each row execute function private.guard_standard_nex();

create table public.progression_events (
 id uuid primary key default gen_random_uuid(),actor_id uuid not null references auth.users(id),command_id uuid not null,
 request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
 character_id uuid references public.characters(id) on delete set null,
 campaign_character_id uuid references public.campaign_characters(id) on delete set null,
 campaign_id uuid references public.campaigns(id) on delete set null,
 before_nex integer not null,after_nex integer not null,
 path integer[] not null, snapshot jsonb not null check(octet_length(snapshot::text)<=65536),
 resulting_revision bigint not null,created_at timestamptz not null default now(),
 unique(actor_id,command_id),check(num_nonnulls(character_id,campaign_character_id)<=1)
);
create index progression_events_personal_idx on public.progression_events(character_id,created_at desc);
create index progression_events_campaign_idx on public.progression_events(campaign_character_id,created_at desc);
alter table public.progression_events enable row level security;
create policy progression_events_read on public.progression_events for select to authenticated using (
 private.account_ready() and ((character_id is not null and exists(select 1 from public.characters c where c.id=character_id and c.owner_id=auth.uid()))
 or (campaign_character_id is not null and (private.is_campaign_master(campaign_id)
 or exists(select 1 from public.campaign_characters cc where cc.id=campaign_character_id and cc.owner_id=auth.uid())))));
revoke all on public.progression_events from public,anon,authenticated;
grant select on public.progression_events to authenticated;
grant select,insert on public.progression_events to service_role;

create function public.confirm_nex_progression(p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,p_revision bigint,p_before integer,p_after integer,p_path integer[],p_sheet jsonb,p_snapshot jsonb)
returns public.progression_events language plpgsql security invoker set search_path='' as $$
declare saved public.progression_events; old_row record; dest_campaign uuid; stages integer[]:=array[5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99]; expected integer[]:='{}'; ai integer; bi integer; n integer;
begin
 select * into saved from public.progression_events where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if num_nonnulls(p_personal,p_campaign_character)<>1 then raise exception 'Invalid target'; end if;
 if p_personal is not null then select id,revision,sheet_data into old_row from public.characters where id=p_personal for update;
 else select id,revision,sheet_data,campaign_id into old_row from public.campaign_characters where id=p_campaign_character for update;dest_campaign:=old_row.campaign_id;end if;
 if not found then raise exception 'Sheet unavailable'; end if;
 select * into saved from public.progression_events where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if old_row.revision<>p_revision or (old_row.sheet_data #>> '{identity,nex}')::integer<>p_before then raise exception 'Sheet revision changed'; end if;
 select array_position(stages,p_before),array_position(stages,p_after) into bi,ai;
 if bi is null or ai is null or bi=ai then raise exception 'Invalid NEX path'; end if;
 for n in 1..abs(ai-bi) loop expected:=array_append(expected,stages[bi+n*(case when ai>bi then 1 else -1 end)]); end loop;
 if p_path is distinct from expected then raise exception 'Invalid NEX path'; end if;
 if p_sheet #>> '{identity,nex}' is distinct from p_after::text or not private.valid_document('sheet',p_sheet) then raise exception 'Invalid progressed sheet'; end if;
 if p_personal is not null then update public.characters set sheet_data=p_sheet where id=p_personal;
 else update public.campaign_characters set sheet_data=p_sheet where id=p_campaign_character;end if;
 insert into public.progression_events(actor_id,command_id,request_hash,character_id,campaign_character_id,campaign_id,before_nex,after_nex,path,snapshot,resulting_revision)
 values(p_actor,p_command,p_hash,p_personal,p_campaign_character,dest_campaign,p_before,p_after,p_path,p_snapshot,old_row.revision+1) returning * into saved;
 return saved;
end $$;
revoke all on function public.confirm_nex_progression(uuid,uuid,text,uuid,uuid,bigint,integer,integer,integer[],jsonb,jsonb) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.contract_schema(text),private.matches_schema(jsonb,jsonb,integer),private.valid_document(text,jsonb) to service_role;
grant select,update(sheet_data) on public.characters,public.campaign_characters to service_role;
grant execute on function public.confirm_nex_progression(uuid,uuid,text,uuid,uuid,bigint,integer,integer,integer[],jsonb,jsonb) to service_role;
commit;
