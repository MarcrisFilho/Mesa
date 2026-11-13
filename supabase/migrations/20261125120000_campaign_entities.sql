-- Copia uma ficha pessoal do próprio mestre para um NPC independente da campanha.
-- A ficha e suas instâncias são criadas na mesma transação; reenvios usam o mesmo ID.
begin;

-- Contrato próprio da ameaça. Campos mecânicos ainda não preenchidos usam null;
-- o módulo inteiro pode faltar em criaturas antigas.
create function private.valid_creature_damage(p_expression text)
 returns boolean language plpgsql immutable set search_path='' as $$
declare token text[]; part text; pieces text[]; dice_count integer:=0; terms integer:=0;
begin
 if p_expression='' then return true; end if;
 if p_expression is null or length(p_expression)>120 then return false; end if;
 p_expression:=pg_catalog.regexp_replace(p_expression,'[[:space:]]','','g');
 if p_expression !~ '^[+-]?([0-9]{1,3}d[0-9]{1,4}|[0-9]{1,7})([+-]([0-9]{1,3}d[0-9]{1,4}|[0-9]{1,7}))*$' then return false; end if;
 for token in select pg_catalog.regexp_matches(p_expression,'[+-]?[^+-]+','g') loop
  part:=token[1];terms:=terms+1;
  if terms>20 then return false; end if;
  if part ~ 'd' then
   if part like '-%' then return false; end if;
   pieces:=pg_catalog.string_to_array(pg_catalog.ltrim(part,'+'),'d');
   if pieces[1]::integer not between 1 and 100 or pieces[2]::integer not between 2 and 1000 then return false; end if;
   dice_count:=dice_count+pieces[1]::integer;
   if dice_count>200 then return false; end if;
  elsif abs(part::bigint)>1000000 then return false;
  end if;
 end loop;
 return terms>0;
exception when others then return false;
end $$;

create function private.valid_creature_test(p_test jsonb,p_kind text)
 returns boolean language plpgsql immutable set search_path='' as $$
declare field text;
begin
 if p_kind not in ('base','skill','attack') or not private.matches_schema(
  $schema${"type":"object","required":["dice","sides","bonus","modifier","attribute"],
   "properties":{
    "name":{"type":"string","minLength":1,"maxLength":90,"pattern":"[^[:space:]]"},
    "dice":{"type":["integer","null"],"minimum":1,"maximum":100},
    "sides":{"type":"integer","minimum":2,"maximum":1000},
    "bonus":{"type":"integer","minimum":-1000000,"maximum":1000000},
    "modifier":{"type":"integer","minimum":-1000000,"maximum":1000000},
    "attribute":{"type":"string","enum":["","agi","for","int","pre","vig"]},
    "extraDice":{"type":"integer","minimum":0,"maximum":100},
    "id":{"type":"string","pattern":"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"},
    "type":{"type":"string","maxLength":90},
    "range":{"type":"string","maxLength":90},
    "damage":{"type":"string","maxLength":120},
    "critical":{"type":"string","maxLength":90}
   },"additionalProperties":false}$schema$::jsonb,p_test) then return false; end if;
 if p_kind<>'base' and not p_test ? 'name' then return false; end if;
 if p_kind='base' and p_test ?| array['id','name','type','range','damage','critical'] then return false; end if;
 if p_kind='skill' and p_test ?| array['id','type','range','damage','critical'] then return false; end if;
 if p_kind='attack' and (not p_test ? 'type' or not p_test ? 'range'
  or not p_test ? 'damage' or not p_test ? 'critical') then return false; end if;
 if p_kind<>'base' and p_test->>'attribute'='' and p_test->'dice'='null'::jsonb then return false; end if;
 if p_kind='attack' and not private.valid_creature_damage(p_test->>'damage') then return false; end if;
 if abs((p_test->>'bonus')::bigint+(p_test->>'modifier')::bigint)>1000000 then return false; end if;
 return true;
exception when others then return false;
end $$;

create function private.valid_creature_document(p_doc jsonb)
 returns boolean language plpgsql immutable set search_path='' as $$
declare entry jsonb; key text;
 skill_names text[]:=array['percepção','iniciativa','fortitude','reflexos','vontade'];
begin
 if not private.matches_schema($schema${"type":"object",
  "required":["name","hp","attributes","tests","extraSkills","alternativeMovement","resistances","immunities","vulnerabilities","attacks","abilities"],
  "properties":{
   "name":{"type":"string","minLength":1,"maxLength":90,"pattern":"[^[:space:]]"},
   "type":{"type":"string","maxLength":90},"size":{"type":"string","maxLength":90},
   "vd":{"type":["integer","null"],"minimum":0,"maximum":1000000},
   "elements":{"type":"string","maxLength":500},
   "hp":{"type":"object","required":["current","max"],"properties":{
    "current":{"type":["integer","null"],"minimum":0,"maximum":1000000},
    "max":{"type":["integer","null"],"minimum":0,"maximum":1000000}},"additionalProperties":false},
   "attributes":{"type":"object","required":["agi","for","int","pre","vig"],"properties":{
    "agi":{"type":["integer","null"],"minimum":0,"maximum":100},
    "for":{"type":["integer","null"],"minimum":0,"maximum":100},
    "int":{"type":["integer","null"],"minimum":0,"maximum":100},
    "pre":{"type":["integer","null"],"minimum":0,"maximum":100},
    "vig":{"type":["integer","null"],"minimum":0,"maximum":100}},"additionalProperties":false},
   "defense":{"type":["integer","null"],"minimum":0,"maximum":1000000},
   "movement":{"type":["integer","null"],"minimum":0,"maximum":1000000},
   "alternativeMovement":{"type":"array","maxItems":30,"items":{"type":"object",
    "required":["type","meters"],"properties":{
     "type":{"type":"string","maxLength":90},
     "meters":{"type":["integer","null"],"minimum":0,"maximum":1000000}},"additionalProperties":false}},
   "senses":{"type":"string","maxLength":2000},
   "tests":{"type":"object","required":["Percepção","Iniciativa","Fortitude","Reflexos","Vontade"],"maxProperties":5},
   "extraSkills":{"type":"array","maxItems":60},
   "resistances":{"type":"object","maxProperties":15},
   "immunities":{"type":"string","maxLength":2000},
   "vulnerabilities":{"type":"string","maxLength":2000},
   "attacks":{"type":"array","maxItems":60},
   "abilities":{"type":"array","maxItems":60,"items":{"type":"object",
    "required":["name","description"],"properties":{
     "name":{"type":"string","minLength":1,"maxLength":90,"pattern":"[^[:space:]]"},
     "description":{"type":"string","maxLength":10000}},"additionalProperties":false}},
   "appearance":{"type":"string","maxLength":10000},
   "behavior":{"type":"string","maxLength":10000},
   "history":{"type":"string","maxLength":10000},
   "portraitId":{"type":["string","null"],"pattern":"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"},
   "tokenId":{"type":["string","null"],"pattern":"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"}
  },"additionalProperties":false}$schema$::jsonb,p_doc) then return false; end if;
 -- Vida atual nao pode exceder o maximo quando ambos estiverem definidos.
 if (p_doc #>> '{hp,current}') is not null and (p_doc #>> '{hp,max}') is not null
  and (p_doc #>> '{hp,current}')::integer > (p_doc #>> '{hp,max}')::integer then
  return false;
 end if;
 foreach key in array array['Percepção','Iniciativa','Fortitude','Reflexos','Vontade'] loop
  if not private.valid_creature_test(p_doc->'tests'->key,'base') then return false; end if;
  entry:=p_doc->'tests'->key;
  if entry->>'attribute'<>'' and (p_doc->'attributes'->>(entry->>'attribute') is null
   or (p_doc->'attributes'->>(entry->>'attribute'))::integer+coalesce((entry->>'extraDice')::integer,0) not between 1 and 100) then return false; end if;
 end loop;
 for entry in select value from pg_catalog.jsonb_array_elements(p_doc->'extraSkills') loop
  if not private.valid_creature_test(entry,'skill') then return false; end if;
  if pg_catalog.lower(pg_catalog.btrim(entry->>'name'))=any(skill_names) then return false; end if;
  skill_names:=pg_catalog.array_append(skill_names,pg_catalog.lower(pg_catalog.btrim(entry->>'name')));
  if entry->>'attribute'<>'' and (p_doc->'attributes'->>(entry->>'attribute') is null
   or (p_doc->'attributes'->>(entry->>'attribute'))::integer+coalesce((entry->>'extraDice')::integer,0) not between 1 and 100) then return false; end if;
 end loop;
 for entry in select value from pg_catalog.jsonb_array_elements(p_doc->'attacks') loop
  if not private.valid_creature_test(entry,'attack') then return false; end if;
  if entry->>'attribute'<>'' and (p_doc->'attributes'->>(entry->>'attribute') is null
   or (p_doc->'attributes'->>(entry->>'attribute'))::integer+coalesce((entry->>'extraDice')::integer,0) not between 1 and 100) then return false; end if;
 end loop;
 for key,entry in select * from pg_catalog.jsonb_each(p_doc->'resistances') loop
  if key not in ('dano','balístico','corte','eletricidade','fogo','frio','impacto','mental',
   'conhecimento','energia','medo','morte','sangue','perfuração','químico')
   or not private.matches_schema('{"type":["integer","null"],"minimum":0,"maximum":1000000}'::jsonb,entry)
  then return false; end if;
 end loop;
 return true;
exception when others then return false;
end $$;

revoke all on function private.valid_creature_damage(text),
 private.valid_creature_test(jsonb,text),private.valid_creature_document(jsonb)
 from public,anon;
grant execute on function private.valid_creature_damage(text),
 private.valid_creature_test(jsonb,text),private.valid_creature_document(jsonb)
 to authenticated;

-- O contrato v1 de ficha permite módulos de valores simples. A ameaça mantém
-- seus dados próprios em creature_v1 sem invalidar os demais módulos legados.
create or replace function private.validate_sheet_update() returns trigger
 language plpgsql set search_path='' as $$
declare checked_sheet jsonb; is_creature boolean:=false;
begin
 if tg_op='UPDATE' then
  new.revision:=old.revision+1;
  if new.sheet_data is not distinct from old.sheet_data then return new; end if;
  if old.sheet_data->>'schema_version'='1' and not new.sheet_data ? 'schema_version' then
   raise exception 'Schema downgrade forbidden';
  end if;
 end if;
 if tg_table_name='campaign_characters' then is_creature:=new.kind='creature'; end if;
 if is_creature then
  if pg_catalog.octet_length(new.sheet_data::text)>262144 or
   ((new.sheet_data #> '{modules,creature_v1}') is not null and
    not private.valid_creature_document(new.sheet_data #> '{modules,creature_v1}')) then
   raise exception 'Invalid creature sheet';
  end if;
  checked_sheet:=new.sheet_data;
  if checked_sheet #> '{modules,creature_v1}' is not null then
   checked_sheet:=pg_catalog.jsonb_set(checked_sheet,'{modules}',
    (checked_sheet->'modules')-'creature_v1',false);
  end if;
  if checked_sheet ? 'schema_version' and not private.valid_document('sheet',checked_sheet) then
   raise exception 'Invalid sheet contract';
  end if;
 elsif new.sheet_data ? 'schema_version' and not private.valid_document('sheet',new.sheet_data) then
  raise exception 'Invalid sheet contract';
 end if;
 return new;
end $$;

create unique index campaign_npc_copy_request_idx on public.campaign_characters
 (campaign_id, ((sheet_data #>> '{modules,npc_copy_v1,request_id}')))
 where kind='npc' and sheet_data #>> '{modules,npc_copy_v1,request_id}' is not null;

create function public.copy_personal_character_as_npc(
 p_campaign_id uuid, p_character_id uuid, p_command_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 original public.characters%rowtype;
 target_id uuid;
 copied_sheet jsonb;
begin
 if actor is null or p_campaign_id is null or p_character_id is null or p_command_id is null
  or not private.account_ready() or not private.is_campaign_master(p_campaign_id) then
  raise exception 'Operação não autorizada';
 end if;

 select id into target_id from public.campaign_characters
  where campaign_id=p_campaign_id and kind='npc'
   and sheet_data #>> '{modules,npc_copy_v1,request_id}'=p_command_id::text;
 if target_id is not null then
  if not exists (
   select 1 from public.campaign_characters
    where id=target_id and source_character_id=p_character_id
  ) then raise exception 'Comando já utilizado para outra ficha'; end if;
  return target_id;
 end if;

 select * into original from public.characters
  where id=p_character_id and owner_id=actor for share;
 if not found then raise exception 'Ficha pessoal indisponível'; end if;

 -- IDs de arquivos privados da ficha pessoal não pertencem à nova instância.
 -- O mestre pode enviar retrato e token próprios depois da cópia.
 copied_sheet := original.sheet_data
  #- '{modules,mesa_editor_v1,portrait_asset_id}'
  #- '{modules,token_state_v1,normal_asset_id}'
  #- '{modules,token_state_v1,armed_asset_id}'
  #- '{modules,token_state_v1,down_asset_id}';
 copied_sheet := pg_catalog.jsonb_set(copied_sheet,'{modules}',
  coalesce(copied_sheet->'modules','{}'::jsonb)
   || pg_catalog.jsonb_build_object('npc_copy_v1',
    pg_catalog.jsonb_build_object('request_id',p_command_id::text)),true);

 insert into public.campaign_characters
  (campaign_id,source_character_id,kind,name,notes,sheet_data)
 values (p_campaign_id,p_character_id,'npc',original.name,'',copied_sheet)
 on conflict do nothing returning id into target_id;

 if target_id is null then
  select id into target_id from public.campaign_characters
   where campaign_id=p_campaign_id and kind='npc'
    and source_character_id=p_character_id
    and sheet_data #>> '{modules,npc_copy_v1,request_id}'=p_command_id::text;
  if target_id is null then raise exception 'Não foi possível concluir a cópia'; end if;
  return target_id;
 end if;

 insert into public.content_instances(campaign_character_id,source_instance_id,data)
  select target_id,i.id,i.data from public.content_instances i
   where i.character_id=p_character_id;
 return target_id;
end $$;

revoke all on function public.copy_personal_character_as_npc(uuid,uuid,uuid) from public,anon;
grant execute on function public.copy_personal_character_as_npc(uuid,uuid,uuid) to authenticated;

commit;
