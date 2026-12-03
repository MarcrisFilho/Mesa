begin;

create or replace function public.save_encounter_v2(p_campaign uuid,p_encounter uuid,p_revision bigint,p_title text,p_teams jsonb)
 returns uuid language plpgsql security definer set search_path='' as $$
declare e public.campaign_encounters; team jsonb; entry jsonb; c public.campaign_characters;
 team_id uuid; part_id uuid; ordinal integer:=0; instance integer; linked_token uuid; previous_tokens jsonb;
 proposed_teams jsonb; saved_teams jsonb;
begin
 if not private.account_ready() or not private.is_campaign_master(p_campaign) then
  raise exception 'Acesso não autorizado' using errcode='42501';
 end if;
 if not exists(select 1 from public.campaigns where id=p_campaign and status<>'archived') then raise exception 'Campanha arquivada'; end if;
 if p_encounter is null or coalesce(length(btrim(p_title)),0) not between 1 and 120 or p_title !~ '[^[:space:]]' or
  jsonb_typeof(p_teams) is distinct from 'array' then raise exception 'Informe o título e as equipes'; end if;
 if jsonb_array_length(p_teams) not between 2 and 4 then raise exception 'Escolha de duas a quatro equipes'; end if;
 if p_revision is null then
  insert into public.campaign_encounters(id,campaign_id,title,combat_v2) values(p_encounter,p_campaign,btrim(p_title),true);
 else
  select * into e from public.campaign_encounters where id=p_encounter and campaign_id=p_campaign for update;
  if not found or not e.combat_v2 or e.status<>'prepared' or e.revision is distinct from p_revision
   then raise exception 'O combate foi alterado ou não está preparado'; end if;
  -- A ordem das equipes é persistida. Dentro de cada equipe, a identidade
  -- dos participantes é o conjunto por ID, independente da ordem do JSON.
  if exists(select 1 from jsonb_array_elements(p_teams) t
    where jsonb_typeof(t->'participants') is distinct from 'array') then
   raise exception 'Composição inválida';
  end if;
  select jsonb_agg(jsonb_build_array((t.value->>'id')::uuid,btrim(t.value->>'name'),t.value->>'color',
    coalesce((select jsonb_agg(jsonb_build_array((p->>'id')::uuid,(p->>'campaign_character_id')::uuid,
      case when p->>'visibility'='campaign' then 'campaign' else 'master' end,p->'instance_number')
      order by (p->>'id')::uuid)
     from jsonb_array_elements(t.value->'participants') p),'[]'::jsonb)) order by t.position)
   into proposed_teams from jsonb_array_elements(p_teams) with ordinality t(value,position);
  select jsonb_agg(jsonb_build_array(t.id,t.name,t.color,
    coalesce((select jsonb_agg(jsonb_build_array(p.id,p.campaign_character_id,p.visibility,p.instance_number) order by p.id)
     from public.encounter_participants p where p.encounter_id=t.encounter_id and p.team_id=t.id),'[]'::jsonb)) order by t.position)
   into saved_teams from public.encounter_teams t where t.encounter_id=p_encounter;
  if proposed_teams=saved_teams then
   if exists(select 1 from public.encounter_participants p where p.encounter_id=p_encounter
     and not exists(select 1 from public.campaign_characters sheet
       where sheet.id=p.campaign_character_id and sheet.campaign_id=p_campaign
        and private.encounter_sheet_allowed(sheet) for share)) then
    raise exception 'Ficha indisponível nesta campanha';
   end if;
   if e.title is distinct from btrim(p_title) then
    update public.campaign_encounters set title=btrim(p_title) where id=p_encounter;
   end if;
   return p_encounter;
  end if;
  select jsonb_object_agg(id::text,token_id) into previous_tokens from public.encounter_participants where encounter_id=p_encounter;
  delete from public.encounter_participants where encounter_id=p_encounter;
  delete from public.encounter_teams where encounter_id=p_encounter;
  update public.campaign_encounters set title=btrim(p_title) where id=p_encounter;
 end if;
 for team in select value from jsonb_array_elements(p_teams) loop
  ordinal:=ordinal+1; team_id:=(team->>'id')::uuid;
  if jsonb_typeof(team->'participants') is distinct from 'array' then raise exception 'Composição inválida'; end if;
  insert into public.encounter_teams(id,encounter_id,position,name,color)
   values(team_id,p_encounter,ordinal,btrim(team->>'name'),team->>'color');
  for entry in select value from jsonb_array_elements(team->'participants') loop
   part_id:=(entry->>'id')::uuid;
   select * into c from public.campaign_characters where id=(entry->>'campaign_character_id')::uuid
    and campaign_id=p_campaign and private.encounter_sheet_allowed(campaign_characters) for share;
   if not found then raise exception 'Ficha indisponível nesta campanha'; end if;
   instance:=null;
   if c.kind='creature' then
    instance:=(entry->>'instance_number')::integer;
    if instance is null or instance<1 then raise exception 'Identificação de criatura inválida'; end if;
   end if;
   -- Vincula um token existente à primeira ocorrência, sem criar ou mover tokens.
   -- Um vínculo já escolhido tem prioridade quando a composição é editada.
   linked_token:=null;
   if c.kind<>'creature' or instance=1 or previous_tokens->>part_id::text is not null then
    select t.id into linked_token from public.tabletop_tokens t join public.tabletop_scenes s on s.id=t.scene_id
     where s.campaign_id=p_campaign and t.campaign_character_id=c.id
      and not exists(select 1 from public.encounter_participants p where p.encounter_id=p_encounter and p.token_id=t.id)
     order by (t.id::text=previous_tokens->>part_id::text) desc nulls last,(s.status='active') desc,s.created_at,t.id limit 1;
   end if;
   insert into public.encounter_participants(id,encounter_id,team_id,campaign_character_id,token_id,kind,
    display_name,visibility,instance_number)
   values(part_id,p_encounter,team_id,c.id,linked_token,c.kind,
    case when instance is null then c.name else left(c.name,100)||' #'||instance end,
    case when entry->>'visibility'='campaign' then 'campaign' else 'master' end,instance);
  end loop;
 end loop;
 return p_encounter;
end $$;

commit;
