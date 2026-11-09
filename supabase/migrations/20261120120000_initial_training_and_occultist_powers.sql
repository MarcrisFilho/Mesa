-- Completa os poderes de Ocultista e valida as perícias de novas fichas pessoais.
-- Fichas existentes e cópias de campanha não são atualizadas.
begin;

insert into public.official_abilities(id,family,group_name,track,element,nex,name,data) values
('ocultista_poder_guiado_pelo_paranormal','ocultista','poder',null,null,null,'Guiado pelo Paranormal','{"id":"ocultista_poder_guiado_pelo_paranormal","classe":"ocultista","grupo":"poder","nome":"Guiado pelo Paranormal","efeito":"Uma vez por cena, pode gastar 2 PE para fazer uma ação de investigação adicional.","custo":"2 PE","limite":"uma vez por cena","automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_identificacao_paranormal','ocultista','poder',null,null,null,'Identificação Paranormal','{"id":"ocultista_poder_identificacao_paranormal","classe":"ocultista","grupo":"poder","nome":"Identificação Paranormal","efeito":"Recebe +10 em testes de Ocultismo para identificar criaturas, objetos ou rituais.","automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_improvisar_componentes','ocultista','poder',null,null,null,'Improvisar Componentes','{"id":"ocultista_poder_improvisar_componentes","classe":"ocultista","grupo":"poder","nome":"Improvisar Componentes","efeito":"Uma vez por cena, pode gastar uma ação completa para fazer um teste de Investigação (DT 15). Se passar, encontra objetos que podem servir como componentes ritualísticos de um elemento à sua escolha. O mestre decide se é possível usar esse poder na cena atual.","limite":"uma vez por cena","teste":"Investigação DT 15","escolhas":["elemento na cena"],"automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_intuicao_paranormal','ocultista','poder',null,null,null,'Intuição Paranormal','{"id":"ocultista_poder_intuicao_paranormal","classe":"ocultista","grupo":"poder","nome":"Intuição Paranormal","efeito":"Sempre que usa a ação facilitar investigação, soma Intelecto ou Presença no teste, à sua escolha.","escolhas":["Intelecto ou Presença por uso"],"automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_mestre_em_elemento','ocultista','poder',null,null,null,'Mestre em Elemento','{"id":"ocultista_poder_mestre_em_elemento","classe":"ocultista","grupo":"poder","nome":"Mestre em Elemento","efeito":"Escolha um elemento. O custo para lançar rituais desse elemento diminui em 1 PE.","requisitos":"Especialista em Elemento; NEX 45%","escolhas":["elemento"],"automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_ritual_potente','ocultista','poder',null,null,null,'Ritual Potente','{"id":"ocultista_poder_ritual_potente","classe":"ocultista","grupo":"poder","nome":"Ritual Potente","efeito":"Soma Intelecto nas rolagens de dano ou nos efeitos de cura de seus rituais.","requisitos":"Intelecto 2","automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_ritual_predileto','ocultista','poder',null,null,null,'Ritual Predileto','{"id":"ocultista_poder_ritual_predileto","classe":"ocultista","grupo":"poder","nome":"Ritual Predileto","efeito":"Escolha um ritual que conhece. O custo desse ritual diminui em 1 PE. A redução se acumula com reduções fornecidas por outras fontes.","escolhas":["ritual conhecido"],"automacao":"manual_condicional"}'::jsonb),
('ocultista_poder_tatuagem_ritualistica','ocultista','poder',null,null,null,'Tatuagem Ritualística','{"id":"ocultista_poder_tatuagem_ritualistica","classe":"ocultista","grupo":"poder","nome":"Tatuagem Ritualística","efeito":"Símbolos na pele reduzem em 1 PE o custo de rituais de alcance pessoal que têm você como alvo.","automacao":"manual_condicional"}'::jsonb)
on conflict(id) do nothing;

create or replace function private.validate_initial_training_insert() returns trigger
language plpgsql set search_path = '' as $$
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
 -- Somente novas fichas pessoais criadas por usuário no perfil inicial padrão.
 if auth.uid() is null or doc->>'schema_version' is distinct from '1'
    or doc #>> '{identity,nex}' is distinct from '5'
    or class_id not in ('combatente','especialista','ocultista') then return new; end if;
 if doc #>> '{modules,creation_v1,profile}' is distinct from 'mesa-base-4-v2' then
  raise exception 'Initial training profile required';
 end if;
 begin
  intellect := (doc #>> '{attributes,intellect,base}')::integer;
  free_json := (doc #>> '{modules,initial_training_v1,free_skills}')::jsonb;
 exception when others then raise exception 'Invalid initial training choices'; end;
 if intellect is null or intellect not between 0 and 3 or jsonb_typeof(free_json) is distinct from 'array'
    or exists(select 1 from jsonb_array_elements(free_json) entry where jsonb_typeof(entry.value) <> 'string') then
  raise exception 'Invalid initial training choices';
 end if;
 origin_ids := array[doc #>> '{modules,origin_v1,skill_1}',doc #>> '{modules,origin_v1,skill_2}'];
 if origin_ids[1] is null or origin_ids[2] is null or origin_ids[1]=origin_ids[2]
    or not origin_ids <@ allowed_ids then raise exception 'Invalid origin training'; end if;
 if class_id='combatente' then
  fixed_ids := array[doc #>> '{modules,initial_training_v1,combat_style}',doc #>> '{modules,initial_training_v1,combat_resistance}'];
  if fixed_ids[1] is null or fixed_ids[2] is null
     or fixed_ids[1] not in ('luta','pontaria') or fixed_ids[2] not in ('fortitude','reflexos') then raise exception 'Invalid combatant training'; end if;
  required_free := 1 + intellect;
 elsif class_id='especialista' then required_free := 7 + intellect;
 else fixed_ids := array['ocultismo','vontade']; required_free := 3 + intellect; end if;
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
   where (skill->>'id')=any(origin_ids || fixed_ids || free_ids) and skill->>'training' is distinct from 'trained')
   or exists(select 1 from jsonb_array_elements(doc->'skills') skill
   where skill->>'training' is distinct from 'untrained' and not (skill->>'id')=any(origin_ids || fixed_ids || free_ids)) then
  raise exception 'Initial skill training does not match choices';
 end if;
 return new;
end;
$$;

do $$begin
 if not exists(select 1 from pg_trigger where tgrelid='public.characters'::regclass and tgname='validate_initial_training_insert') then
  create trigger validate_initial_training_insert before insert on public.characters
  for each row execute function private.validate_initial_training_insert();
 end if;
end$$;
commit;
