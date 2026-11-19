-- Reconhece Sobrevivente na validação de criação, preservando as três classes existentes.
begin;

do $$begin
 if to_regprocedure('private.validate_initial_training_insert()') is null
    or not exists (select 1 from pg_trigger
       where tgrelid='public.characters'::regclass
         and tgname='validate_initial_training_insert' and not tgisinternal) then
  raise exception 'Initial training trigger prerequisite missing';
 end if;
end$$;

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
    or doc #>> '{identity,nex}' is distinct from '5'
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

create or replace function private.validate_survivor_sheet() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.sheet_data->>'schema_version'='1'
    and new.sheet_data #>> '{identity,class,id}'='sobrevivente' then
  if coalesce(new.sheet_data #>> '{modules,survivor_specialization_v1,id}','') not in ('durao','esperto','esoterico') then
   raise exception 'Invalid survivor specialization';
  end if;
  if jsonb_typeof(new.sheet_data #> '{combat,proficiencies}') is distinct from 'array'
     or not (new.sheet_data #> '{combat,proficiencies}') ? 'Armas simples' then
   raise exception 'Missing survivor proficiency';
  end if;
 end if;
 return new;
end;
$$;

do $$begin
 if not exists (select 1 from pg_trigger where tgrelid='public.characters'::regclass
    and tgname='validate_survivor_sheet' and not tgisinternal) then
  create trigger validate_survivor_sheet before insert or update of sheet_data on public.characters
   for each row execute function private.validate_survivor_sheet();
 end if;
 if to_regclass('public.campaign_characters') is not null then
  if not exists (select 1 from pg_trigger where tgrelid='public.campaign_characters'::regclass
    and tgname='validate_survivor_campaign_sheet' and not tgisinternal) then
   create trigger validate_survivor_campaign_sheet before insert or update of sheet_data on public.campaign_characters
    for each row execute function private.validate_survivor_sheet();
  end if;
 end if;
end$$;

commit;
