-- Rollback de 20261214120000_free_sheet_editing.sql: restaura as versões
-- anteriores (20261126120000, 20261210125000 e 20261210120000) das três funções.
begin;

create or replace function public.claim_official_ritual(p_personal uuid,p_campaign_character uuid,p_ritual_id text,p_element text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_sheet jsonb;v_campaign uuid;v_nex integer;v_step integer;v_circle integer;v_count integer;v_id uuid;v_element text;r public.official_rituals%rowtype;v_snapshot jsonb;v_instance jsonb;
begin
 if pg_catalog.num_nonnulls(p_personal,p_campaign_character)<>1 or not private.account_ready() or auth.uid() is null then raise exception 'Acesso não autorizado'; end if;
 if p_personal is not null then
  select c.sheet_data into v_sheet from public.characters c where c.id=p_personal and (c.owner_id=auth.uid() or exists(
   select 1 from public.campaign_characters cc where cc.source_character_id=c.id
    and cc.owner_id=c.owner_id and cc.link_state='live'
    and private.is_campaign_master(cc.campaign_id))) for update;
 else
  select c.sheet_data,c.campaign_id into v_sheet,v_campaign from public.campaign_characters c where c.id=p_campaign_character for update;
  if not found or not (private.is_campaign_master(v_campaign) or exists(
   select 1 from public.campaign_characters cc where cc.id=p_campaign_character
    and cc.link_state='legacy' and cc.owner_id=auth.uid()
    and private.is_campaign_member(cc.campaign_id)))
  then raise exception 'Ficha indisponível'; end if;
 end if;
 if not found or v_sheet->>'schema_version' is distinct from '1' or v_sheet #>> '{identity,class,id}' is distinct from 'ocultista' then raise exception 'Seleção oficial indisponível para esta ficha'; end if;
 select * into r from public.official_rituals where id=p_ritual_id;
 if not found then raise exception 'Ritual inexistente'; end if;
 if r.element='Medo' then raise exception 'Pré-requisitos de Medo ainda não validados para seleção automática'; end if;
 if r.element='Varia' then
  if p_element is null or not (r.data->'elementos' ? p_element) then raise exception 'Escolha um elemento válido'; end if;
  v_element:=p_element;
 else
  if p_element is not null and p_element<>r.element then raise exception 'Elemento inválido'; end if;
  v_element:=r.element;
 end if;
 select i.id into v_id from public.content_instances i
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
  and i.data #>> '{snapshot,origin,id}'='official-ritual:'||r.id
  and i.data #>> '{state,selected_element}'=v_element
 limit 1;
 if found then return v_id; end if;
 if pg_catalog.jsonb_typeof(v_sheet->'rules') is distinct from 'object' then raise exception 'Regras da ficha indisponíveis'; end if;
 v_nex:=(v_sheet #>> '{identity,nex}')::integer;
 v_step:=pg_catalog.array_position(array[5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99],v_nex);
 if v_step is null then raise exception 'NEX padrão não confirmado'; end if;
 v_circle:=case when v_nex>=85 then 4 when v_nex>=55 then 3 when v_nex>=25 then 2 else 1 end;
 if r.circle>v_circle then raise exception 'Círculo ainda indisponível'; end if;
 -- Rituais personalizados já aprendidos também ocupam uma vaga do registro
 -- geral desta ficha. Instâncias de itens não são rituais conhecidos.
 select count(*) into v_count from public.content_instances i
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
   and i.data #>> '{snapshot,type}'='ritual';
 if v_count>=v_step+2 then raise exception 'Limite de rituais conhecidos atingido neste NEX'; end if;
 v_snapshot:=pg_catalog.jsonb_build_object(
  'schema_version',1,'name',r.name,'type','ritual','description',r.data->>'descricao','element',pg_catalog.lower(v_element),
  'secondary_elements','[]'::jsonb,'rules',v_sheet->'rules',
  'origin',pg_catalog.jsonb_build_object('id','official-ritual:'||r.id,'version','1','label',r.name,'source','official_rituals'),
  'mechanics',pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('circle',r.circle,'execution',r.data->>'execucao',
   'range',r.data->>'alcance','target',r.data->>'alvo_ou_area','duration',r.data->>'duracao','resistance',r.data->>'resistencia',
   'properties',pg_catalog.jsonb_build_object('catalog_id',r.id),
   'extensions',pg_catalog.jsonb_build_object('catalog_json',r.data::text))),
  'effects','[]'::jsonb);
 v_instance:=pg_catalog.jsonb_build_object('schema_version',1,'snapshot',v_snapshot,'quantity',1,'equipped',false,
  'state',pg_catalog.jsonb_build_object('selected_element',v_element),'modifications','[]'::jsonb,'curses','[]'::jsonb,
  'adjustments','[]'::jsonb,'notes','');
 if not private.valid_document('instance',v_instance) then raise exception 'Ritual incompatível com a ficha'; end if;
 insert into public.content_instances(character_id,campaign_character_id,data) values(p_personal,p_campaign_character,v_instance) returning id into v_id;
 insert into public.official_ritual_claims(character_id,campaign_character_id,ritual_id,instance_id,selected_element)
 values(p_personal,p_campaign_character,r.id,v_id,v_element);
 return v_id;
end$$;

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

create or replace function public.record_equipment_resources(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,
 p_revision bigint,p_pe integer,p_pe_max numeric,p_pv integer,p_pv_max numeric,p_reason text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare expenditure public.game_actions; healing public.game_actions; current_pe numeric;
 heal_command uuid:=md5('mesa:equipment:healing:'||p_command::text)::uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('mesa.resource.command:'||p_actor::text||':'||p_command::text,0));
 select * into expenditure from public.game_actions where actor_id=p_actor and command_id=p_command;
 if found then
  if expenditure.request_hash is distinct from p_hash or expenditure.resource_key<>'pe' then raise exception 'Comando já usado'; end if;
 else
  if p_pe is null or p_pe<=0 or num_nonnulls(p_personal,p_campaign_character)<>1 then raise exception 'Custo inválido'; end if;
  if p_personal is not null then
   select (sheet_data #>> '{resources,pe,current}')::numeric into current_pe
   from public.characters where id=p_personal and revision=p_revision for update;
  else
   select (sheet_data #>> '{resources,pe,current}')::numeric into current_pe
   from public.campaign_characters where id=p_campaign_character and revision=p_revision for update;
  end if;
  if current_pe is null or current_pe<p_pe then raise exception 'PE insuficientes ou ficha alterada'; end if;
  expenditure:=public.record_resource_action(p_actor,p_command,p_hash,p_personal,p_campaign_character,'pe',-p_pe,p_pe_max,p_reason,p_revision);
  if p_pv>0 then
   healing:=public.record_resource_action(p_actor,heal_command,p_hash,p_personal,p_campaign_character,'pv',p_pv,p_pv_max,p_reason,expenditure.resulting_revision);
  end if;
 end if;
 if p_pv>0 and healing.id is null then
  select * into healing from public.game_actions where actor_id=p_actor and command_id=heal_command;
 end if;
 return jsonb_build_object('pe',to_jsonb(expenditure),'pv',case when healing.id is not null then to_jsonb(healing) end);
end $$;

commit;
