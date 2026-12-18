-- Importação de campanha por JSON numa transação só: ou entra tudo, ou nada.
-- Aplicar após 20261220120000 e antes de publicar o frontend que a chama.
begin;

create function public.import_campaign_entities(p_campaign uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_entry jsonb; v_row jsonb; v_list text; v_limit integer;
 v_character public.campaign_characters%rowtype;
 v_item public.official_items%rowtype;
 v_new uuid; v_portrait uuid; v_token uuid; v_config jsonb; v_text text; v_official text;
 v_swaps jsonb; v_swap record; v_position bigint;
 n_npcs integer:=0; n_creatures integer:=0; n_narratives integer:=0; n_creations integer:=0; n_images integer:=0;
begin
 -- A função ignora RLS; por isso a autorização vem primeiro e vale para tudo abaixo.
 if v_actor is null or not private.account_ready() or not coalesce(private.is_campaign_master(p_campaign),false)
 then raise exception 'Só o mestre da campanha pode importar' using errcode='42501'; end if;
 if pg_catalog.jsonb_typeof(p_payload) is distinct from 'object' or pg_catalog.octet_length(p_payload::text)>16777216
 then raise exception 'Importação inválida ou grande demais'; end if;
 for v_list,v_limit in select * from (values('creations',100),('characters',60),('narratives',60)) limits(a,b) loop
  if pg_catalog.jsonb_typeof(coalesce(p_payload->v_list,'[]'::jsonb))<>'array'
   or pg_catalog.jsonb_array_length(coalesce(p_payload->v_list,'[]'::jsonb))>v_limit
  then raise exception 'Lista de importação inválida: %',v_list; end if;
 end loop;

 -- 1. Novas criações homebrew. Nunca altera uma existente: id repetido cancela tudo.
 for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_payload->'creations','[]'::jsonb)) loop
  if coalesce(v_entry #>> '{document,type}','') in ('npc','creature','') then raise exception 'Criação inválida'; end if;
  insert into public.creations(id,author_id,campaign_id,visibility,document)
  values((v_entry->>'id')::uuid,v_actor,p_campaign,'private',v_entry->'document');
  n_creations:=n_creations+1;
 end loop;

 -- 2. NPCs com ficha e criaturas, com inventário, segredos e histórico.
 for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_payload->'characters','[]'::jsonb)) loop
  if coalesce(v_entry->>'kind','') not in ('npc','creature') then raise exception 'Tipo de ficha inválido'; end if;
  if v_entry #> '{sheet_data,modules,survivor_transition_v1}' is not null then raise exception 'Use o comando de evolução'; end if;
  if pg_catalog.jsonb_typeof(coalesce(v_entry->'instances','[]'::jsonb))<>'array'
   or pg_catalog.jsonb_array_length(coalesce(v_entry->'instances','[]'::jsonb))>400
   or pg_catalog.jsonb_typeof(coalesce(v_entry->'events','[]'::jsonb))<>'array'
   or pg_catalog.jsonb_array_length(coalesce(v_entry->'events','[]'::jsonb))>20
  then raise exception 'Conteúdo da ficha fora dos limites'; end if;
  insert into public.campaign_characters(campaign_id,kind,name,notes,sheet_data)
  values(p_campaign,v_entry->>'kind',v_entry->>'name',coalesce(v_entry->>'notes',''),v_entry->'sheet_data')
  returning * into v_character;
  if v_character.kind='npc' then n_npcs:=n_npcs+1; else n_creatures:=n_creatures+1; end if;
  if coalesce(v_entry->>'secrets','')<>'' then
   insert into public.entity_secrets(campaign_character_id,notes) values(v_character.id,v_entry->>'secrets');
  end if;

  v_swaps:='{}'::jsonb;
  for v_row in select value from pg_catalog.jsonb_array_elements(coalesce(v_entry->'instances','[]'::jsonb)) loop
   if v_row->'ritual' is not null then
    -- Mesmo caminho da ficha: o banco monta o ritual a partir do catálogo e registra a concessão.
    v_new:=public.claim_official_ritual(null,v_character.id,v_row #>> '{ritual,id}',v_row #>> '{ritual,element}');
    v_swaps:=v_swaps||pg_catalog.jsonb_build_object((v_row->>'id')::uuid::text,v_new::text);
    continue;
   end if;
   if v_row #>> '{data,snapshot,origin,id}' like 'official-ritual:%' then raise exception 'Ritual oficial sem referência ao catálogo'; end if;
   -- A trava de equipamento não roda para o dono da função; as mesmas regras são conferidas aqui.
   v_official:=substring(v_row #>> '{data,snapshot,origin,id}' from '^official-item:(.+)$');
   if v_official is not null then
    select * into v_item from public.official_items where id=v_official;
    if not found or (v_row #>> '{data,snapshot,mechanics,extensions,catalog_json}')::jsonb is distinct from v_item.data
     or v_row #>> '{data,snapshot,mechanics,properties,catalog_id}' is distinct from v_official
     or v_row #>> '{data,snapshot,type}' is distinct from (case when v_item.section='Armas' then 'weapon'
      when v_item.section in ('Proteções','Geral') then 'equipment' else 'item' end)
    then raise exception 'Item oficial diferente do catálogo: %',v_official; end if;
   end if;
   if v_row #> '{data,state,equipment_ritual_v1}' is not null then raise exception 'Use o serviço de personalização'; end if;
   v_text:=v_row #>> '{data,state,equipment_customization_v1}';
   if v_text is not null then
    v_config:=v_text::jsonb;
    if pg_catalog.length(v_text)>2000 or pg_catalog.jsonb_typeof(v_config->'upgrades') is distinct from 'array'
     or pg_catalog.length(coalesce(v_row #>> '{data,state,equipment_resources_v1}','{}'))>1000
     or pg_catalog.jsonb_typeof(coalesce(v_row #>> '{data,state,equipment_resources_v1}','{}')::jsonb)<>'object'
     or coalesce(v_row #>> '{data,state,equipment_active_v1}','{}')<>'{}'
    then raise exception 'Melhorias de equipamento inválidas'; end if;
   elsif v_row #> '{data,state,equipment_resources_v1}' is not null or v_row #> '{data,state,equipment_active_v1}' is not null
   then raise exception 'Use o serviço de personalização'; end if;
   insert into public.content_instances(id,campaign_character_id,source_creation_id,data)
   values((v_row->>'id')::uuid,v_character.id,(v_row->>'creation_id')::uuid,v_row->'data');
  end loop;

  -- A concessão de ritual gera o próprio id; troca as citações ao id provisório.
  v_text:=v_character.sheet_data::text;
  for v_swap in select key,value from pg_catalog.jsonb_each_text(v_swaps) loop
   v_text:=pg_catalog.replace(v_text,v_swap.key,v_swap.value);
  end loop;
  if v_text<>v_character.sheet_data::text then
   update public.campaign_characters set sheet_data=v_text::jsonb where id=v_character.id returning * into v_character;
  end if;

  for v_row,v_position in select value,ordinality
   from pg_catalog.jsonb_array_elements(coalesce(v_entry->'events','[]'::jsonb)) with ordinality loop
   if v_character.kind<>'npc' or pg_catalog.jsonb_typeof(v_row->'snapshot') is distinct from 'object'
   then raise exception 'Histórico de evolução inválido'; end if;
   v_text:=(v_row->'snapshot')::text;
   for v_swap in select key,value from pg_catalog.jsonb_each_text(v_swaps) loop
    v_text:=pg_catalog.replace(v_text,v_swap.key,v_swap.value);
   end loop;
   insert into public.progression_events(actor_id,command_id,request_hash,campaign_character_id,campaign_id,
    before_nex,after_nex,path,snapshot,resulting_revision,created_at)
   values(v_actor,pg_catalog.gen_random_uuid(),
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_text,'UTF8')),'hex'),v_character.id,p_campaign,
    (v_row->>'before_nex')::integer,(v_row->>'after_nex')::integer,
    array(select value::integer from pg_catalog.jsonb_array_elements_text(v_row->'path')),
    v_text::jsonb,v_character.revision,pg_catalog.now()+v_position*interval '1 millisecond');
  end loop;
 end loop;

 -- 3. NPCs sem ficha. Imagem que não é desta campanha é ignorada, sem travar o resto.
 for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_payload->'narratives','[]'::jsonb)) loop
  select a.id into v_portrait from public.media_assets a where a.id=(v_entry->>'portrait')::uuid
   and a.campaign_id=p_campaign and a.slot='portrait' and a.visibility='private';
  select a.id into v_token from public.media_assets a where a.id=(v_entry->>'token')::uuid
   and a.campaign_id=p_campaign and a.slot in ('token','portrait') and a.visibility='private';
  n_images:=n_images+(case when v_entry->>'portrait' is not null and v_portrait is null then 1 else 0 end)
   +(case when v_entry->>'token' is not null and v_token is null then 1 else 0 end);
  insert into public.narrative_npcs(campaign_id,name,portrait_asset_id,token_asset_id)
  values(p_campaign,v_entry->>'name',v_portrait,v_token) returning id into v_new;
  if coalesce(v_entry->>'description','')<>'' or coalesce(v_entry->>'notes','')<>'' then
   insert into public.narrative_npc_notes(npc_id,campaign_id,description,notes)
   values(v_new,p_campaign,coalesce(v_entry->>'description',''),coalesce(v_entry->>'notes',''));
  end if;
  n_narratives:=n_narratives+1;
 end loop;

 return pg_catalog.jsonb_build_object('sheets',n_npcs,'creatures',n_creatures,'narratives',n_narratives,
  'creations',n_creations,'imagesIgnored',n_images);
end $$;

revoke all on function public.import_campaign_entities(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.import_campaign_entities(uuid,jsonb) to authenticated;
commit;
