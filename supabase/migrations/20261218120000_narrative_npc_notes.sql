-- Descrição e notas dos NPCs sem ficha (narrative_npcs).
-- Ficam numa tabela à parte porque narrative_npcs é legível pelos jogadores
-- quando o token aparece no tabletop; aqui só o mestre da campanha lê e grava.
create table public.narrative_npc_notes (
 npc_id uuid primary key references public.narrative_npcs(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 description text not null default '' check(length(description)<=4000),
 notes text not null default '' check(length(notes)<=20000),
 revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index narrative_npc_notes_campaign_idx on public.narrative_npc_notes(campaign_id);
create trigger narrative_npc_notes_revision before update on public.narrative_npc_notes
 for each row execute function private.bump_revision();

create function private.guard_narrative_npc_notes() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.npc_id is distinct from old.npc_id or new.campaign_id is distinct from old.campaign_id)
 then raise exception 'NPC notes target is immutable'; end if;
 if not exists(select 1 from public.narrative_npcs n where n.id=new.npc_id and n.campaign_id=new.campaign_id)
 then raise exception 'NPC notes must belong to the NPC campaign'; end if;
 return new;
end $$;
create trigger narrative_npc_notes_guard before insert or update on public.narrative_npc_notes
 for each row execute function private.guard_narrative_npc_notes();
revoke all on function private.guard_narrative_npc_notes() from public,anon,authenticated;

alter table public.narrative_npc_notes enable row level security;
create policy narrative_npc_notes_master on public.narrative_npc_notes for all to authenticated
 using(private.account_ready() and private.is_campaign_master(campaign_id))
 with check(private.account_ready() and private.is_campaign_master(campaign_id));
revoke all on public.narrative_npc_notes from public,anon,authenticated;
grant select,delete on public.narrative_npc_notes to authenticated;
grant insert(npc_id,campaign_id,description,notes) on public.narrative_npc_notes to authenticated;
grant update(description,notes) on public.narrative_npc_notes to authenticated;
grant select on public.narrative_npc_notes to service_role;
create trigger guard_campaign_deletion_activity before insert or update or delete on public.narrative_npc_notes
 for each row execute function private.guard_campaign_deletion_activity();
