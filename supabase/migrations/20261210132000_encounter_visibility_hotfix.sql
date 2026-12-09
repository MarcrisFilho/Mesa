begin;

-- A autorização do cartão pertence ao encontro. A posição e as permissões
-- do token continuam sendo avaliadas apenas pelos fluxos do mapa.
create or replace function private.encounter_participant_shared(p public.encounter_participants) returns boolean
language sql stable set search_path='' as $$
 select p.campaign_character_id is not null and (
  (p.visibility='campaign' and (p.kind<>'player_character' or exists(
   select 1 from public.tabletop_team_status t where t.link_id=p.campaign_character_id)))
  or (p.kind='player_character' and exists(
   select 1 from public.campaign_characters c where c.id=p.campaign_character_id and c.owner_id=auth.uid()))
 );
$$;

drop trigger encounter_token_crossing on public.tabletop_tokens;

drop trigger encounter_token_placement on public.tabletop_tokens;

drop trigger encounter_token_visibility on public.tabletop_tokens;

drop trigger encounter_token_removed on public.tabletop_tokens;

drop trigger encounter_scene_access on public.tabletop_scenes;

create or replace function private.signal_tabletop_fog_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform private.bump_tabletop_token_signal(new.scene_id,false,true);
 return null;
end;
$$;

-- As abas em uso reconsultam a projeção pela assinatura já existente.
update public.encounter_live_state live set revision=live.revision+1
from public.campaign_encounters e
where e.id=live.encounter_id and e.campaign_id=live.campaign_id
 and e.combat_v2 and e.status in ('waiting','active');

commit;