-- Confirma ficha, histórico e rituais oficiais em uma única transação.
-- Aplica depois da migration 21. Não altera fichas ou eventos existentes.
begin;

-- As duas habilidades fixas do Especialista estavam abreviadas no catálogo de marcos.
update public.official_nex_milestones set label='Engenhosidade (veterano), habilidade de trilha'
 where class_id='especialista' and nex=40 and label='Habilidade de trilha';
update public.official_nex_milestones set label='Engenhosidade (expert), poder de especialista'
 where class_id='especialista' and nex=75 and label='Poder de Especialista';

grant select,insert(character_id,campaign_character_id,data) on public.content_instances to service_role;
grant insert(character_id,campaign_character_id,ritual_id,instance_id,selected_element)
 on public.official_ritual_claims to service_role;

create function public.confirm_nex_progression_v2(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,
 p_revision bigint,p_before integer,p_after integer,p_path integer[],p_sheet jsonb,
 p_snapshot jsonb,p_rituals jsonb)
returns public.progression_events language plpgsql security invoker set search_path='' as $$
declare
 saved public.progression_events;
 old_row record;
 dest_campaign uuid;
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
  select id,revision,sheet_data into old_row from public.characters where id=p_personal for update;
 else
  select id,revision,sheet_data,campaign_id into old_row from public.campaign_characters where id=p_campaign_character for update;
  dest_campaign:=old_row.campaign_id;
 end if;
 if not found then raise exception 'Sheet unavailable'; end if;
 select * into saved from public.progression_events where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash<>p_hash then raise exception 'Command reused'; end if;
  return saved;
 end if;
 if old_row.revision<>p_revision or (old_row.sheet_data #>> '{identity,nex}')::integer<>p_before then raise exception 'Sheet revision changed'; end if;
 bi:=pg_catalog.array_position(stages,p_before); ai:=pg_catalog.array_position(stages,p_after);
 if bi is null or ai is null or ai<>bi+1 or p_path is distinct from array[p_after] then raise exception 'Invalid NEX path'; end if;
 if p_sheet #>> '{identity,nex}' is distinct from p_after::text or not private.valid_document('sheet',p_sheet) then raise exception 'Invalid progressed sheet'; end if;
 if pg_catalog.jsonb_typeof(p_rituals) is distinct from 'array' or p_snapshot->'rituals' is distinct from p_rituals then raise exception 'Invalid ritual choices'; end if;
 if p_sheet #>> '{identity,class,id}' is distinct from old_row.sheet_data #>> '{identity,class,id}' then raise exception 'Class changed'; end if;
 -- O Ocultista aprende um novo ritual em TODO avanço; uma lista vazia
 -- não pode confirmar uma evolução que deixaria a escolha pendente.
 if p_sheet #>> '{identity,class,id}'='ocultista' then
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
 if p_personal is not null then update public.characters set sheet_data=p_sheet where id=p_personal;
 else update public.campaign_characters set sheet_data=p_sheet where id=p_campaign_character; end if;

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
revoke all on function public.confirm_nex_progression_v2(uuid,uuid,text,uuid,uuid,bigint,integer,integer,integer[],jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.confirm_nex_progression_v2(uuid,uuid,text,uuid,uuid,bigint,integer,integer,integer[],jsonb,jsonb,jsonb) to service_role;
commit;
