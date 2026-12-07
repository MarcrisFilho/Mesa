begin;

create or replace function private.guard_standard_nex() returns trigger language plpgsql set search_path='' as $$
declare mode text; value numeric;
 class_id text:=new.sheet_data #>> '{identity,class,id}';
begin
 if tg_table_name='campaign_characters' then
  if new.link_state='live' then return new; end if;
 end if;
 -- Existing legacy rows remain untouched; new personal rows must use the v1 creator.
 if tg_op='INSERT' and tg_table_name='characters' and current_user<>'service_role'
    and (new.sheet_data->>'schema_version' is distinct from '1'
         or (new.sheet_data #>> '{identity,nex}' is distinct from '5'
             and (class_id is distinct from 'sobrevivente' or new.sheet_data #>> '{identity,nex}' is distinct from '0')))
 then raise exception 'Standard characters start at NEX 5'; end if;
 -- A direct NEX edit stays forbidden even while switching to a manual/level profile.
 if tg_op='UPDATE' and current_user<>'service_role'
    and new.sheet_data #> '{identity,nex}' is distinct from old.sheet_data #> '{identity,nex}' then
  if tg_table_name<>'characters' or not private.may_reconcile_personal(new.id)
  then raise exception 'Use progression command'; end if;
 end if;
 if tg_op='UPDATE' and current_user<>'service_role' and (
    ((old.sheet_data #>> '{identity,class,id}'='sobrevivente' or old.sheet_data #> '{modules,survivor_transition_v1}' is not null)
      and class_id is distinct from old.sheet_data #>> '{identity,class,id}')
    or (class_id='sobrevivente' and old.sheet_data #>> '{identity,class,id}' is distinct from 'sobrevivente')
    or new.sheet_data #> '{modules,survivor_transition_v1}' is distinct from old.sheet_data #> '{modules,survivor_transition_v1}'
 ) then
  if tg_table_name<>'characters' or not private.may_reconcile_personal(new.id)
  then raise exception 'Use progression command'; end if;
 end if;
 if tg_op='INSERT' and current_user in ('authenticated','anon') and new.sheet_data #> '{modules,survivor_transition_v1}' is not null
 then raise exception 'Use progression command'; end if;
 if new.sheet_data->>'schema_version' is distinct from '1' then return new; end if;
 mode:=coalesce(new.sheet_data #>> '{modules,mesa_editor_v1,progression_mode}','nex');
 if mode<>'nex' then return new; end if;
 if new.sheet_data #> '{identity,nex}' is null or new.sheet_data #> '{identity,nex}'='null'::jsonb then return new; end if;
 value:=(new.sheet_data #>> '{identity,nex}')::numeric;
 if value=0 and class_id='sobrevivente' then return new; end if;
 if value not in (5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99) then raise exception 'Invalid standard NEX'; end if;
 return new;
end $$;

create or replace function private.validate_initial_training_insert() returns trigger
language plpgsql set search_path='' as $$
declare
 doc jsonb := new.sheet_data;
 origin_ids text[];
 fixed_ids text[] := array[]::text[];
 free_ids text[];
 allowed_ids text[] := array['acrobacia','adestramento','artes','atletismo','atualidades','ciencias','crime','diplomacia','enganacao','fortitude','furtividade','iniciativa','intimidacao','intuicao','investigacao','luta','medicina','ocultismo','percepcao','pilotagem','pontaria','profissao','reflexos','religiao','sobrevivencia','tatica','tecnologia','vontade'];
 free_json jsonb;
 skill_id text;
 class_id text := doc #>> '{identity,class,id}';
 intellect integer;
 required_free integer;
begin
 if auth.uid() is null or doc->>'schema_version' is distinct from '1'
    or (doc #>> '{identity,nex}' is distinct from '5'
        and not (class_id='sobrevivente' and doc #>> '{identity,nex}'='0'))
    or class_id not in ('combatente','especialista','ocultista','sobrevivente') then return new; end if;
 if doc #>> '{modules,creation_v1,profile}' is distinct from 'mesa-base-4-v2' then
  raise exception 'Initial training profile required';
 end if;
 begin
  intellect := (doc #>> '{attributes,intellect,base}')::integer;
  free_json := (doc #>> '{modules,initial_training_v1,free_skills}')::jsonb;
 exception when others then raise exception 'Invalid initial training choices'; end;
 if intellect is null or intellect not between 0 and 3 or jsonb_typeof(free_json) is distinct from 'array'
    or exists(select 1 from jsonb_array_elements(free_json) entry where jsonb_typeof(entry.value)<>'string') then
  raise exception 'Invalid initial training choices';
 end if;
 origin_ids := array[doc #>> '{modules,origin_v1,skill_1}',doc #>> '{modules,origin_v1,skill_2}'];
 if origin_ids[1] is null or origin_ids[2] is null or origin_ids[1]=origin_ids[2]
    or not origin_ids <@ allowed_ids then raise exception 'Invalid origin training'; end if;
 if class_id='combatente' then
  fixed_ids := array[doc #>> '{modules,initial_training_v1,combat_style}',doc #>> '{modules,initial_training_v1,combat_resistance}'];
  if fixed_ids[1] is null or fixed_ids[2] is null
     or fixed_ids[1] not in ('luta','pontaria') or fixed_ids[2] not in ('fortitude','reflexos') then raise exception 'Invalid combatant training'; end if;
  required_free := 1+intellect;
 elsif class_id='especialista' then required_free := 7+intellect;
 elsif class_id='ocultista' then fixed_ids := array['ocultismo','vontade']; required_free := 3+intellect;
 else
  required_free := 1+intellect;
  if coalesce(doc #>> '{modules,survivor_specialization_v1,id}','') not in ('durao','esperto','esoterico') then
   raise exception 'Invalid survivor specialization';
  end if;
  if jsonb_typeof(doc #> '{combat,proficiencies}') is distinct from 'array'
     or not (doc #> '{combat,proficiencies}') ? 'Armas simples' then
   raise exception 'Missing survivor proficiency';
  end if;
 end if;
 if class_id <> 'combatente' and (coalesce(doc #>> '{modules,initial_training_v1,combat_style}','') <> ''
   or coalesce(doc #>> '{modules,initial_training_v1,combat_resistance}','') <> '') then raise exception 'Unexpected class training'; end if;
 required_free := required_free + (select count(*) from unnest(fixed_ids) as fixed(skill_id) where fixed.skill_id=any(origin_ids));
 select coalesce(array_agg(entry.skill_id),array[]::text[]) into free_ids from jsonb_array_elements_text(free_json) as entry(skill_id);
 if cardinality(free_ids) <> required_free or (select count(distinct picked.skill_id) from unnest(free_ids) as picked(skill_id)) <> required_free
    or not free_ids <@ allowed_ids or free_ids && origin_ids or free_ids && fixed_ids then
  raise exception 'Invalid free training choices';
 end if;
 foreach skill_id in array origin_ids || fixed_ids || free_ids loop
  if not exists(select 1 from jsonb_array_elements(doc->'skills') skill where skill->>'id'=skill_id) then
   raise exception 'Selected skill missing from sheet';
  end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(doc->'skills') skill
   where (skill->>'id')=any(fixed_ids || free_ids) and skill->>'training' is distinct from 'trained')
   or exists(select 1 from jsonb_array_elements(doc->'skills') skill
   where skill->>'training' is distinct from 'untrained' and not (skill->>'id')=any(origin_ids || fixed_ids || free_ids)) then
  raise exception 'Initial skill training does not match choices';
 end if;
 return new;
end;
$$;


create or replace function public.confirm_nex_progression_v2(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,
 p_revision bigint,p_before integer,p_after integer,p_path integer[],p_sheet jsonb,
 p_snapshot jsonb,p_rituals jsonb)
returns public.progression_events language plpgsql security invoker set search_path='' as $$
declare
 saved public.progression_events;
 old_row record;
 dest_campaign uuid;
 transition boolean:=p_before=0;
 starting_rituals integer:=0;
 account_role text;
 stages integer[]:=array[5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99];
 bi integer; ai integer; v_circle integer; v_limit integer; v_count integer;
 ritual jsonb; catalog public.official_rituals%rowtype;
 v_element text; v_instance jsonb; v_snapshot jsonb; v_id uuid;
begin
 select * into saved from public.progression_events where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if pg_catalog.num_nonnulls(p_personal,p_campaign_character)<>1 then raise exception 'Invalid target'; end if;
 if p_personal is not null then
  select id,owner_id,null::text as link_state,revision,sheet_data into old_row from public.characters where id=p_personal for update;
 else
  select id,owner_id,link_state,revision,sheet_data,campaign_id into old_row from public.campaign_characters where id=p_campaign_character for update;
  dest_campaign:=old_row.campaign_id;
 end if;
 if not found then raise exception 'Sheet unavailable'; end if;
 select * into saved from public.progression_events where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if old_row.revision<>p_revision then raise exception 'Sheet revision changed'; end if;
 bi:=pg_catalog.array_position(stages,p_before); ai:=pg_catalog.array_position(stages,p_after);
 if transition then
  if old_row.sheet_data #>> '{identity,class,id}' is distinct from 'sobrevivente'
     or old_row.sheet_data #> '{modules,survivor_transition_v1}' is not null
     or coalesce(old_row.sheet_data #>> '{identity,nex}','') not in ('0','5')
     or p_after<>5 or p_path is distinct from array[5]
     or coalesce(p_sheet #>> '{identity,class,id}','') not in ('combatente','especialista','ocultista')
  then raise exception 'Invalid survivor transition'; end if;
  select a.role into account_role from public.managed_accounts a
   where a.user_id=p_actor and a.active and not a.must_change_password;
  if account_role is null or not (
   (p_personal is not null and (old_row.owner_id=p_actor or (
    account_role in ('admin','master') and exists(select 1 from public.campaign_characters cc
    join public.campaigns c on c.id=cc.campaign_id
    where c.owner_id=p_actor and cc.link_state='live' and cc.source_character_id=p_personal and cc.owner_id=old_row.owner_id))))
   or (p_campaign_character is not null and (
    (account_role in ('admin','master') and exists(select 1 from public.campaigns c where c.id=dest_campaign and c.owner_id=p_actor))
    or (old_row.link_state='legacy' and old_row.owner_id=p_actor and exists(select 1 from public.campaign_members cm
      where cm.campaign_id=dest_campaign and cm.user_id=p_actor))))
  ) then raise exception 'Sheet unavailable' using errcode='42501'; end if;
 else
  if (old_row.sheet_data #>> '{identity,nex}')::integer is distinct from p_before then raise exception 'Sheet revision changed'; end if;
  if bi is null or ai is null or ai<>bi+1 or p_path is distinct from array[p_after] then raise exception 'Invalid NEX path'; end if;
 end if;
 if p_sheet #>> '{identity,nex}' is distinct from p_after::text or not private.valid_document('sheet',p_sheet) then raise exception 'Invalid progressed sheet'; end if;
 if pg_catalog.jsonb_typeof(p_rituals) is distinct from 'array' or p_snapshot->'rituals' is distinct from p_rituals then raise exception 'Invalid ritual choices'; end if;
 if not transition and p_sheet #>> '{identity,class,id}' is distinct from old_row.sheet_data #>> '{identity,class,id}' then raise exception 'Class changed'; end if;
 -- O Ocultista aprende um novo ritual em TODO avanço; uma lista vazia
 -- não pode confirmar uma evolução que deixaria a escolha pendente.
 if p_sheet #>> '{identity,class,id}'='ocultista' then
  if transition and pg_catalog.jsonb_array_length(p_rituals)<>3 then
   raise exception 'Occultist must learn three initial rituals';
  end if;
  if pg_catalog.jsonb_array_length(p_rituals)=0 then
   raise exception 'Occultist must learn a ritual at each NEX advance';
  end if;
  -- Em 99%, além do ritual habitual, a habilidade fixa da trilha
  -- concede um ritual específico de Medo. Ambos devem ser registrados.
  if p_after=99 then
   if pg_catalog.jsonb_array_length(p_rituals)<2
      or not exists (
       select 1 from pg_catalog.jsonb_array_elements(p_rituals) as e(value)
       where e.value->>'kind'='fixed' and e.value->>'element'='Medo'
        and e.value->>'id'=case p_sheet #>> '{identity,path,label}'
         when 'Conduíte' then 'canalizar_o_medo'
         when 'Flagelador' then 'medo_tangivel'
         when 'Graduado' then 'conhecendo_o_medo'
         when 'Intuitivo' then 'presenca_do_medo'
         when 'Lâmina Paranormal' then 'lamina_do_medo'
         else null end
      ) then raise exception 'Missing fixed fear ritual at NEX 99'; end if;
  end if;
 elsif pg_catalog.jsonb_array_length(p_rituals)>0 then
  raise exception 'Only Occultists may acquire class rituals in this command';
 end if;
 v_circle:=case when p_after>=85 then 4 when p_after>=55 then 3 when p_after>=25 then 2 else 1 end;
 v_limit:=ai+2;
 if p_sheet #>> '{identity,path,label}'='Graduado' then
  v_limit:=v_limit+case when p_after>=10 then 1 else 0 end
   +case when p_after>=25 then 1 else 0 end+case when p_after>=55 then 1 else 0 end
   +case when p_after>=85 then 1 else 0 end;
 end if;
 if p_sheet #>> '{identity,path,label}'='Lâmina Paranormal' then v_limit:=v_limit+1; end if;
 if p_sheet #>> '{modules,official_ability_choices_v1,versatility_50}'='ocultista_trilha_saber_ampliado' then
  v_limit:=v_limit+case when p_after>=50 then 1 else 0 end
   +case when p_after>=55 then 1 else 0 end+case when p_after>=85 then 1 else 0 end;
 end if;
 if p_sheet #>> '{modules,official_ability_choices_v1,versatility_50}'='ocultista_trilha_lamina_maldita' then v_limit:=v_limit+1; end if;
 if p_after=99 and p_sheet #>> '{identity,class,id}'='ocultista' then v_limit:=v_limit+1; end if;
 select count(*) into v_count from public.content_instances i
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
  and i.data #>> '{snapshot,type}'='ritual';
 if transition and p_sheet #>> '{identity,class,id}'='ocultista' then
  starting_rituals:=v_count;
  p_sheet:=jsonb_set(p_sheet,'{modules,survivor_transition_v1,prior_rituals}',to_jsonb(starting_rituals));
 elsif p_sheet #>> '{identity,class,id}'='ocultista' then
  starting_rituals:=coalesce((old_row.sheet_data #>> '{modules,survivor_transition_v1,prior_rituals}')::integer,0);
 end if;
 v_limit:=v_limit+starting_rituals;
 if p_personal is not null then update public.characters set sheet_data=p_sheet where id=p_personal;
 else update public.campaign_characters set sheet_data=p_sheet where id=p_campaign_character; end if;

 for ritual in select value from pg_catalog.jsonb_array_elements(p_rituals) loop
  if pg_catalog.jsonb_typeof(ritual) is distinct from 'object'
   or ritual->>'id' is null or ritual->>'element' is null or ritual->>'kind' is null
   or p_sheet #>> '{identity,class,id}' is distinct from 'ocultista' then raise exception 'Invalid ritual choice'; end if;
  select * into catalog from public.official_rituals where id=ritual->>'id';
  if not found or catalog.circle>v_circle then raise exception 'Ritual unavailable at this NEX'; end if;
  v_element:=ritual->>'element';
  if catalog.element='Varia' then
   if not (catalog.data->'elementos' ? v_element) then raise exception 'Invalid ritual element'; end if;
  elsif v_element is distinct from catalog.element then raise exception 'Invalid ritual element'; end if;
  if catalog.element='Medo' and not (p_after=99 and ritual->>'kind'='fixed'
   and catalog.id=case p_sheet #>> '{identity,path,label}'
    when 'Conduíte' then 'canalizar_o_medo' when 'Flagelador' then 'medo_tangivel'
    when 'Graduado' then 'conhecendo_o_medo' when 'Intuitivo' then 'presenca_do_medo'
    when 'Lâmina Paranormal' then 'lamina_do_medo' else null end) then raise exception 'Fear ritual unavailable'; end if;
  if exists(select 1 from public.content_instances i
   where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
    and i.data #>> '{snapshot,origin,id}'='official-ritual:'||catalog.id
    and i.data #>> '{state,selected_element}'=v_element) then raise exception 'Ritual already known'; end if;
  if v_count>=v_limit then raise exception 'Ritual limit exceeded'; end if;
  if pg_catalog.jsonb_typeof(p_sheet->'rules') is distinct from 'object' then raise exception 'Sheet rules unavailable'; end if;
  v_snapshot:=pg_catalog.jsonb_build_object('schema_version',1,'name',catalog.name,'type','ritual',
   'description',catalog.data->>'descricao','element',pg_catalog.lower(v_element),
   'secondary_elements','[]'::jsonb,'rules',p_sheet->'rules',
   'origin',pg_catalog.jsonb_build_object('id','official-ritual:'||catalog.id,'version','1','label',catalog.name,'source','official_rituals'),
   'mechanics',pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('circle',catalog.circle,
    'execution',catalog.data->>'execucao','range',catalog.data->>'alcance','target',catalog.data->>'alvo_ou_area',
    'duration',catalog.data->>'duracao','resistance',catalog.data->>'resistencia',
    'properties',pg_catalog.jsonb_build_object('catalog_id',catalog.id),
    'extensions',pg_catalog.jsonb_build_object('catalog_json',catalog.data::text))),
   'effects','[]'::jsonb);
  v_instance:=pg_catalog.jsonb_build_object('schema_version',1,'snapshot',v_snapshot,'quantity',1,'equipped',false,
   'state',pg_catalog.jsonb_build_object('selected_element',v_element),'modifications','[]'::jsonb,
   'curses','[]'::jsonb,'adjustments','[]'::jsonb,'notes','');
  if not private.valid_document('instance',v_instance) then raise exception 'Invalid ritual instance'; end if;
  insert into public.content_instances(character_id,campaign_character_id,data)
   values(p_personal,p_campaign_character,v_instance) returning id into v_id;
  insert into public.official_ritual_claims(character_id,campaign_character_id,ritual_id,instance_id,selected_element)
   values(p_personal,p_campaign_character,catalog.id,v_id,v_element);
  v_count:=v_count+1;
 end loop;
 insert into public.progression_events(actor_id,command_id,request_hash,character_id,campaign_character_id,campaign_id,
  before_nex,after_nex,path,snapshot,resulting_revision)
 values(p_actor,p_command,p_hash,p_personal,p_campaign_character,dest_campaign,p_before,p_after,p_path,p_snapshot,old_row.revision+1)
 returning * into saved;
 return saved;
end$$;

commit;
