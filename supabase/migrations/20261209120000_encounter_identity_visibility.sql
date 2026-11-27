begin;

-- O compartilhamento da identidade no combate usa a visibilidade já gravada
-- no participante. A projeção ainda respeita o token e o vínculo da ficha.
create function public.set_encounter_identity_visibility_v21(
 p_campaign uuid,p_participant uuid,p_visibility text
) returns void language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; participant public.encounter_participants;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign)
 then raise exception 'Acesso não autorizado' using errcode='42501'; end if;
 if p_visibility is null or p_visibility not in ('campaign','master')
 then raise exception 'Visibilidade inválida'; end if;
 select * into e from public.campaign_encounters where campaign_id=p_campaign and id=
  (select encounter_id from public.encounter_participants where id=p_participant) for share;
 if not found or not e.combat_v2 or e.status not in ('waiting','active')
  or not exists(select 1 from public.campaigns where id=p_campaign and status<>'archived')
 then raise exception 'Combate indisponível'; end if;
 select * into participant from public.encounter_participants
  where id=p_participant and campaign_character_id is not null for no key update;
 if not found then raise exception 'Participante indisponível'; end if;
 if participant.visibility is distinct from p_visibility then
  -- O gatilho do combate avisa os clientes para reconciliar equipes e cartões.
  update public.encounter_participants set visibility=p_visibility where id=participant.id;
 end if;
end $$;

revoke all on function public.set_encounter_identity_visibility_v21(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_encounter_identity_visibility_v21(uuid,uuid,text) to authenticated;

commit;
