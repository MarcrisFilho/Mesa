-- Etapa 004 / Etapa de produto 02. Review before deployment. Never reapply 001-003.
begin;

-- BEGIN GENERATED CONTRACTS
create function private.contract_schema(kind text) returns jsonb language sql immutable set search_path='' as $$
 select case kind
 when 'sheet' then $contract${"$ref":"node_0"}$contract$::jsonb
 when 'creation' then $contract${"$ref":"node_56"}$contract$::jsonb
 when 'instance' then $contract${"$ref":"node_96"}$contract$::jsonb
 when 'effect' then $contract${"$ref":"node_17"}$contract$::jsonb
 when 'roll' then $contract${"$ref":"node_100"}$contract$::jsonb
 when 'rules' then $contract${"$ref":"node_2"}$contract$::jsonb
 when 'node_1' then $contract${"type":"integer","enum":[1]}$contract$::jsonb
 when 'node_3' then $contract${"type":"string","minLength":1,"maxLength":120}$contract$::jsonb
 when 'node_6' then $contract${"type":"string","maxLength":10000}$contract$::jsonb
 when 'node_7' then $contract${"type":"integer","minimum":0,"maximum":1000000000}$contract$::jsonb
 when 'node_5' then $contract${"type":"object","properties":{"id":{"$ref":"node_3"},"version":{"$ref":"node_3"},"label":{"$ref":"node_3"},"source":{"$ref":"node_6"},"page":{"$ref":"node_7"}},"required":["id","version"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_4' then $contract${"type":"array","items":{"$ref":"node_5"},"maxItems":30}$contract$::jsonb
 when 'node_9' then $contract${"type":["string","number","boolean","null"],"maxLength":2000,"minimum":-1000000000,"maximum":1000000000}$contract$::jsonb
 when 'node_8' then $contract${"type":"object","additionalProperties":{"$ref":"node_9"},"maxProperties":100}$contract$::jsonb
 when 'node_2' then $contract${"type":"object","properties":{"system":{"$ref":"node_3"},"version":{"$ref":"node_3"},"modules":{"$ref":"node_4"},"options":{"$ref":"node_8"}},"required":["system","version","modules","options"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_11' then $contract${"type":["integer","null"],"minimum":0,"maximum":1000000000}$contract$::jsonb
 when 'node_12' then $contract${"type":["number","null"],"minimum":-1000000000,"maximum":1000000000}$contract$::jsonb
 when 'node_13' then $contract${"type":"string","enum":["morte","sangue","conhecimento","energia","medo","realidade"]}$contract$::jsonb
 when 'node_10' then $contract${"type":"object","properties":{"history":{"$ref":"node_6"},"appearance":{"$ref":"node_6"},"age":{"$ref":"node_11"},"origin":{"$ref":"node_5"},"class":{"$ref":"node_5"},"path":{"$ref":"node_5"},"nex":{"$ref":"node_12"},"rank":{"$ref":"node_6"},"affinity":{"$ref":"node_13"},"notes":{"$ref":"node_6"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_18' then $contract${"type":"string","pattern":"^[a-z][a-z0-9_:-]{0,79}$"}$contract$::jsonb
 when 'node_20' then $contract${"type":"string","enum":["attribute","skill","defense","attack","damage","movement","resource_max","resistance"]}$contract$::jsonb
 when 'node_19' then $contract${"type":"object","properties":{"kind":{"$ref":"node_20"},"key":{"$ref":"node_18"}},"required":["kind","key"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_21' then $contract${"type":"string","enum":["add","subtract","multiply","replace","minimum","maximum","modify_dice"]}$contract$::jsonb
 when 'node_22' then $contract${"type":"number","minimum":-1000000000,"maximum":1000000000}$contract$::jsonb
 when 'node_24' then $contract${"type":"integer","minimum":1,"maximum":100}$contract$::jsonb
 when 'node_25' then $contract${"type":"integer","minimum":2,"maximum":1000}$contract$::jsonb
 when 'node_23' then $contract${"type":"object","properties":{"count":{"$ref":"node_24"},"sides":{"$ref":"node_25"},"modifier":{"$ref":"node_22"}},"required":["count","sides","modifier"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_27' then $contract${"type":"string","enum":["instant","round","turn","scene","session","second","until_removed"]}$contract$::jsonb
 when 'node_26' then $contract${"type":"object","properties":{"unit":{"$ref":"node_27"},"amount":{"$ref":"node_7"}},"required":["unit"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_30' then $contract${"type":"string","enum":["eq","ne","gt","gte","lt","lte"]}$contract$::jsonb
 when 'node_29' then $contract${"type":"object","properties":{"target":{"$ref":"node_19"},"comparison":{"$ref":"node_30"},"value":{"$ref":"node_22"}},"required":["target","comparison","value"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_28' then $contract${"type":"array","items":{"$ref":"node_29"},"maxItems":30}$contract$::jsonb
 when 'node_31' then $contract${"type":"integer","minimum":-1000,"maximum":1000}$contract$::jsonb
 when 'node_32' then $contract${"type":"string","enum":["stack","highest","lowest","replace"]}$contract$::jsonb
 when 'node_33' then $contract${"type":"boolean"}$contract$::jsonb
 when 'node_35' then $contract${"enum":["modify_dice"]}$contract$::jsonb
 when 'node_36' then $contract${"required":["value"]}$contract$::jsonb
 when 'node_34' then $contract${"properties":{"operation":{"$ref":"node_35"}},"required":["dice"],"not":{"$ref":"node_36"}}$contract$::jsonb
 when 'node_38' then $contract${"enum":["add","subtract","multiply","replace","minimum","maximum"]}$contract$::jsonb
 when 'node_39' then $contract${"required":["dice"]}$contract$::jsonb
 when 'node_37' then $contract${"properties":{"operation":{"$ref":"node_38"}},"required":["value"],"not":{"$ref":"node_39"}}$contract$::jsonb
 when 'node_17' then $contract${"type":"object","properties":{"schema_version":{"$ref":"node_1"},"id":{"$ref":"node_18"},"source":{"$ref":"node_5"},"target":{"$ref":"node_19"},"operation":{"$ref":"node_21"},"value":{"$ref":"node_22"},"dice":{"$ref":"node_23"},"bonus_type":{"$ref":"node_18"},"trigger":{"$ref":"node_18"},"duration":{"$ref":"node_26"},"conditions":{"$ref":"node_28"},"priority":{"$ref":"node_31"},"stacking":{"$ref":"node_32"},"active":{"$ref":"node_33"}},"required":["schema_version","id","source","target","operation","bonus_type","trigger","duration","conditions","priority","stacking","active"],"additionalProperties":false,"maxProperties":100,"oneOf":[{"$ref":"node_34"},{"$ref":"node_37"}]}$contract$::jsonb
 when 'node_16' then $contract${"type":"array","items":{"$ref":"node_17"},"maxItems":50}$contract$::jsonb
 when 'node_15' then $contract${"type":"object","properties":{"base":{"$ref":"node_12"},"modifiers":{"$ref":"node_16"}},"required":["base","modifiers"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_14' then $contract${"type":"object","properties":{"agility":{"$ref":"node_15"},"strength":{"$ref":"node_15"},"intellect":{"$ref":"node_15"},"presence":{"$ref":"node_15"},"vigor":{"$ref":"node_15"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_41' then $contract${"type":"object","properties":{"id":{"$ref":"node_18"},"name":{"$ref":"node_3"},"attribute":{"$ref":"node_18"},"training":{"$ref":"node_3"},"bonus":{"$ref":"node_22"},"penalty":{"$ref":"node_22"},"modifiers":{"$ref":"node_16"}},"required":["id","name","attribute","training","bonus","penalty","modifiers"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_40' then $contract${"type":"array","items":{"$ref":"node_41"},"maxItems":500}$contract$::jsonb
 when 'node_43' then $contract${"type":"object","properties":{"current":{"$ref":"node_12"},"max":{"$ref":"node_12"},"temporary":{"$ref":"node_12"},"enabled":{"$ref":"node_33"},"label":{"$ref":"node_3"}},"required":["current","max"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_42' then $contract${"type":"object","additionalProperties":{"$ref":"node_43"},"maxProperties":100}$contract$::jsonb
 when 'node_45' then $contract${"type":"object","additionalProperties":{"$ref":"node_22"},"maxProperties":100}$contract$::jsonb
 when 'node_46' then $contract${"type":"array","items":{"$ref":"node_6"},"maxItems":500}$contract$::jsonb
 when 'node_49' then $contract${"type":"array","items":{"$ref":"node_23"},"maxItems":10}$contract$::jsonb
 when 'node_50' then $contract${"type":"object","properties":{"threshold":{"$ref":"node_12"},"multiplier":{"$ref":"node_12"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_48' then $contract${"type":"object","properties":{"id":{"$ref":"node_18"},"name":{"$ref":"node_3"},"damage":{"$ref":"node_49"},"damage_type":{"$ref":"node_3"},"critical":{"$ref":"node_50"},"range":{"$ref":"node_6"},"effects":{"$ref":"node_16"}},"required":["id","name"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_47' then $contract${"type":"array","items":{"$ref":"node_48"},"maxItems":500}$contract$::jsonb
 when 'node_51' then $contract${"type":"array","items":{"$ref":"node_5"},"maxItems":500}$contract$::jsonb
 when 'node_44' then $contract${"type":"object","properties":{"defense":{"$ref":"node_12"},"block":{"$ref":"node_12"},"dodge":{"$ref":"node_12"},"movement":{"$ref":"node_12"},"resistances":{"$ref":"node_45"},"protections":{"$ref":"node_46"},"proficiencies":{"$ref":"node_46"},"attacks":{"$ref":"node_47"},"conditions":{"$ref":"node_51"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_53' then $contract${"type":"object","properties":{"id":{"$ref":"node_18"},"at":{"$ref":"node_3"},"kind":{"$ref":"node_18"},"choices":{"$ref":"node_51"},"resource_changes":{"$ref":"node_45"},"notes":{"$ref":"node_6"}},"required":["id","at","kind","choices","resource_changes"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_52' then $contract${"type":"array","items":{"$ref":"node_53"},"maxItems":500}$contract$::jsonb
 when 'node_54' then $contract${"type":"array","items":{"$ref":"node_17"},"maxItems":500}$contract$::jsonb
 when 'node_55' then $contract${"type":"object","additionalProperties":{"$ref":"node_8"},"maxProperties":100}$contract$::jsonb
 when 'node_0' then $contract${"type":"object","properties":{"schema_version":{"$ref":"node_1"},"rules":{"$ref":"node_2"},"identity":{"$ref":"node_10"},"attributes":{"$ref":"node_14"},"skills":{"$ref":"node_40"},"resources":{"$ref":"node_42"},"combat":{"$ref":"node_44"},"progression":{"$ref":"node_52"},"effects":{"$ref":"node_54"},"conditions":{"$ref":"node_51"},"annotations":{"$ref":"node_46"},"modules":{"$ref":"node_55"},"extensions":{"$ref":"node_8"}},"required":["schema_version","rules","identity","attributes","skills","resources","combat","progression","effects","conditions","annotations","modules","extensions"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_57' then $contract${"type":"array","items":{"$ref":"node_13"},"maxItems":5}$contract$::jsonb
 when 'node_58' then $contract${"type":"object"}$contract$::jsonb
 when 'node_60' then $contract${"enum":["weapon"]}$contract$::jsonb
 when 'node_62' then $contract${"type":"array","items":{"$ref":"node_23"},"maxItems":500}$contract$::jsonb
 when 'node_61' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"type":{"$ref":"node_6"},"category":{"$ref":"node_6"},"damage":{"$ref":"node_62"},"damage_type":{"$ref":"node_6"},"range":{"$ref":"node_6"},"critical":{"$ref":"node_50"},"modifications":{"$ref":"node_51"},"curses":{"$ref":"node_51"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_59' then $contract${"properties":{"type":{"$ref":"node_60"},"mechanics":{"$ref":"node_61"}}}$contract$::jsonb
 when 'node_64' then $contract${"enum":["equipment"]}$contract$::jsonb
 when 'node_65' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"category":{"$ref":"node_6"},"weight":{"$ref":"node_12"},"slots":{"$ref":"node_12"},"protections":{"$ref":"node_45"},"modifications":{"$ref":"node_51"},"curses":{"$ref":"node_51"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_63' then $contract${"properties":{"type":{"$ref":"node_64"},"mechanics":{"$ref":"node_65"}}}$contract$::jsonb
 when 'node_67' then $contract${"enum":["item"]}$contract$::jsonb
 when 'node_68' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"category":{"$ref":"node_6"},"weight":{"$ref":"node_12"},"uses":{"$ref":"node_12"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_66' then $contract${"properties":{"type":{"$ref":"node_67"},"mechanics":{"$ref":"node_68"}}}$contract$::jsonb
 when 'node_70' then $contract${"enum":["ritual"]}$contract$::jsonb
 when 'node_73' then $contract${"type":"object","properties":{"id":{"$ref":"node_18"},"description":{"$ref":"node_6"},"costs":{"$ref":"node_45"},"effects":{"$ref":"node_54"}},"required":["id","description","costs","effects"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_72' then $contract${"type":"array","items":{"$ref":"node_73"},"maxItems":500}$contract$::jsonb
 when 'node_71' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"circle":{"$ref":"node_7"},"execution":{"$ref":"node_6"},"range":{"$ref":"node_6"},"target":{"$ref":"node_6"},"duration":{"$ref":"node_6"},"resistance":{"$ref":"node_6"},"costs":{"$ref":"node_45"},"variants":{"$ref":"node_72"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_69' then $contract${"properties":{"type":{"$ref":"node_70"},"mechanics":{"$ref":"node_71"}}}$contract$::jsonb
 when 'node_75' then $contract${"enum":["power"]}$contract$::jsonb
 when 'node_77' then $contract${"type":"array","items":{"$ref":"node_29"},"maxItems":500}$contract$::jsonb
 when 'node_76' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"type":{"$ref":"node_6"},"prerequisites":{"$ref":"node_77"},"costs":{"$ref":"node_45"},"activation":{"$ref":"node_6"},"duration":{"$ref":"node_6"},"passive_effects":{"$ref":"node_54"},"active_effects":{"$ref":"node_54"},"limitations":{"$ref":"node_46"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_74' then $contract${"properties":{"type":{"$ref":"node_75"},"mechanics":{"$ref":"node_76"}}}$contract$::jsonb
 when 'node_79' then $contract${"enum":["ability"]}$contract$::jsonb
 when 'node_78' then $contract${"properties":{"type":{"$ref":"node_79"},"mechanics":{"$ref":"node_76"}}}$contract$::jsonb
 when 'node_81' then $contract${"enum":["curse"]}$contract$::jsonb
 when 'node_82' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"application":{"$ref":"node_6"},"benefits":{"$ref":"node_54"},"penalties":{"$ref":"node_54"},"conditions":{"$ref":"node_77"},"costs":{"$ref":"node_45"},"special_effects":{"$ref":"node_54"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_80' then $contract${"properties":{"type":{"$ref":"node_81"},"mechanics":{"$ref":"node_82"}}}$contract$::jsonb
 when 'node_84' then $contract${"enum":["modification"]}$contract$::jsonb
 when 'node_86' then $contract${"type":"array","items":{"$ref":"node_18"},"maxItems":500}$contract$::jsonb
 when 'node_85' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"compatible_equipment":{"$ref":"node_86"},"property_changes":{"$ref":"node_8"},"bonuses":{"$ref":"node_54"},"penalties":{"$ref":"node_54"},"requirements":{"$ref":"node_77"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_83' then $contract${"properties":{"type":{"$ref":"node_84"},"mechanics":{"$ref":"node_85"}}}$contract$::jsonb
 when 'node_88' then $contract${"enum":["npc"]}$contract$::jsonb
 when 'node_89' then $contract${"type":"object","properties":{"identity":{"$ref":"node_10"},"attributes":{"$ref":"node_14"},"skills":{"$ref":"node_40"},"resources":{"$ref":"node_42"},"combat":{"$ref":"node_44"},"progression":{"$ref":"node_52"},"effects":{"$ref":"node_54"},"conditions":{"$ref":"node_51"},"annotations":{"$ref":"node_46"},"modules":{"$ref":"node_55"},"extensions":{"$ref":"node_8"}},"required":["identity","attributes","skills","resources","combat","progression","effects","conditions","annotations","modules","extensions"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_87' then $contract${"properties":{"type":{"$ref":"node_88"},"mechanics":{"$ref":"node_89"}}}$contract$::jsonb
 when 'node_91' then $contract${"enum":["creature"]}$contract$::jsonb
 when 'node_90' then $contract${"properties":{"type":{"$ref":"node_91"},"mechanics":{"$ref":"node_89"}}}$contract$::jsonb
 when 'node_94' then $contract${"enum":["weapon","equipment","item","ritual","power","ability","curse","modification","npc","creature"]}$contract$::jsonb
 when 'node_93' then $contract${"not":{"$ref":"node_94"}}$contract$::jsonb
 when 'node_95' then $contract${"type":"object","properties":{"properties":{"$ref":"node_8"},"effects":{"$ref":"node_54"},"extensions":{"$ref":"node_8"},"fields":{"$ref":"node_8"}},"required":[],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_92' then $contract${"properties":{"type":{"$ref":"node_93"},"mechanics":{"$ref":"node_95"}}}$contract$::jsonb
 when 'node_56' then $contract${"type":"object","properties":{"schema_version":{"$ref":"node_1"},"name":{"$ref":"node_3"},"type":{"$ref":"node_18"},"description":{"$ref":"node_6"},"element":{"$ref":"node_13"},"secondary_elements":{"$ref":"node_57"},"rules":{"$ref":"node_2"},"origin":{"$ref":"node_5"},"mechanics":{"$ref":"node_58"},"effects":{"$ref":"node_54"}},"required":["schema_version","name","type","description","secondary_elements","rules","mechanics","effects"],"additionalProperties":false,"maxProperties":100,"oneOf":[{"$ref":"node_59"},{"$ref":"node_63"},{"$ref":"node_66"},{"$ref":"node_69"},{"$ref":"node_74"},{"$ref":"node_78"},{"$ref":"node_80"},{"$ref":"node_83"},{"$ref":"node_87"},{"$ref":"node_90"},{"$ref":"node_92"}]}$contract$::jsonb
 when 'node_97' then $contract${"type":"integer","minimum":0,"maximum":1000000}$contract$::jsonb
 when 'node_98' then $contract${"type":"array","items":{"$ref":"node_56"},"maxItems":50}$contract$::jsonb
 when 'node_99' then $contract${"type":"array","items":{"$ref":"node_17"},"maxItems":100}$contract$::jsonb
 when 'node_96' then $contract${"type":"object","properties":{"schema_version":{"$ref":"node_1"},"snapshot":{"$ref":"node_56"},"quantity":{"$ref":"node_97"},"equipped":{"$ref":"node_33"},"state":{"$ref":"node_8"},"modifications":{"$ref":"node_98"},"curses":{"$ref":"node_98"},"adjustments":{"$ref":"node_99"},"notes":{"$ref":"node_6"}},"required":["schema_version","snapshot","quantity","equipped","state","modifications","curses","adjustments","notes"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_101' then $contract${"type":"string","pattern":"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"}$contract$::jsonb
 when 'node_102' then $contract${"type":"array","items":{"$ref":"node_23"},"maxItems":20}$contract$::jsonb
 when 'node_104' then $contract${"type":"object","properties":{"sides":{"$ref":"node_7"},"result":{"$ref":"node_7"},"selected":{"$ref":"node_33"}},"required":["sides","result","selected"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_103' then $contract${"type":"array","items":{"$ref":"node_104"},"maxItems":500}$contract$::jsonb
 when 'node_106' then $contract${"type":"object","properties":{"source":{"$ref":"node_5"},"value":{"$ref":"node_22"},"effect_id":{"$ref":"node_18"}},"required":["source","value"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 when 'node_105' then $contract${"type":"array","items":{"$ref":"node_106"},"maxItems":500}$contract$::jsonb
 when 'node_107' then $contract${"type":"string","enum":["owner","master","campaign"]}$contract$::jsonb
 when 'node_100' then $contract${"type":"object","properties":{"schema_version":{"$ref":"node_1"},"id":{"$ref":"node_101"},"character_id":{"$ref":"node_101"},"campaign_id":{"$ref":"node_101"},"actor_id":{"$ref":"node_101"},"at":{"$ref":"node_3"},"type":{"$ref":"node_18"},"rules":{"$ref":"node_2"},"expression":{"$ref":"node_102"},"dice":{"$ref":"node_103"},"modifiers":{"$ref":"node_105"},"result":{"$ref":"node_22"},"character_revision":{"$ref":"node_7"},"command_id":{"$ref":"node_101"},"engine_version":{"$ref":"node_3"},"visibility":{"$ref":"node_107"}},"required":["schema_version","id","character_id","actor_id","at","type","rules","expression","dice","modifiers","result","character_revision","command_id","engine_version","visibility"],"additionalProperties":false,"maxProperties":100}$contract$::jsonb
 else null end;
$$;
-- END GENERATED CONTRACTS

-- JSON Schema subset shared with src/domain/contracts.js. Fail closed; no code evaluation.
create function private.matches_schema(s jsonb, v jsonb, depth integer default 0)
returns boolean language plpgsql immutable set search_path = '' as $$
declare t text := jsonb_typeof(v); k text; child jsonb; entry jsonb; n integer;
begin
 if depth > 40 or v is null then return false; end if;
 if s ? '$ref' then return private.matches_schema(private.contract_schema(s->>'$ref'),v,depth); end if;
 if s ? 'not' and private.matches_schema(s->'not',v,depth+1) then return false; end if;
 if s ? 'oneOf' then
  n:=0;
  for entry in select value from jsonb_array_elements(s->'oneOf') loop
   if private.matches_schema(entry,v,depth+1) then n:=n+1; end if;
  end loop;
  if n<>1 then return false; end if;
 end if;
 if s ? 'enum' and not exists(select 1 from jsonb_array_elements(s->'enum') e where e.value=v) then return false; end if;
 if s ? 'type' then
  if not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(s->'type')='array' then s->'type' else jsonb_build_array(s->'type') end) e
   where e.value=to_jsonb(t) or (e.value='"integer"'::jsonb and t='number' and (v#>>'{}')::numeric=trunc((v#>>'{}')::numeric))) then return false; end if;
 end if;
 if t='number' then
  if (s ? 'minimum' and (v#>>'{}')::numeric < (s->>'minimum')::numeric) or (s ? 'maximum' and (v#>>'{}')::numeric > (s->>'maximum')::numeric) then return false; end if;
 elsif t='string' then
  if (s ? 'minLength' and length(v#>>'{}') < (s->>'minLength')::int) or (s ? 'maxLength' and length(v#>>'{}') > (s->>'maxLength')::int) or (s ? 'pattern' and not (v#>>'{}') ~ (s->>'pattern')) then return false; end if;
 elsif t='array' then
  if s ? 'maxItems' and jsonb_array_length(v) > (s->>'maxItems')::int then return false; end if;
  if s ? 'items' then
   for entry in select value from jsonb_array_elements(v) loop
    if not private.matches_schema(s->'items',entry,depth+1) then return false; end if;
   end loop;
  end if;
 elsif t='object' then
  if s ? 'maxProperties' and (select count(*) from jsonb_object_keys(v)) > (s->>'maxProperties')::int then return false; end if;
  for k in select jsonb_array_elements_text(coalesce(s->'required','[]')) loop
   if not v ? k then return false; end if;
  end loop;
  for k,entry in select * from jsonb_each(v) loop
   if k in ('__proto__','constructor','prototype') then return false; end if;
   child := s->'properties'->k;
   if child is null then
    if s->'additionalProperties'='false'::jsonb then return false; end if;
    if jsonb_typeof(s->'additionalProperties')='object' then child:=s->'additionalProperties'; end if;
   end if;
   if child is not null and not private.matches_schema(child,entry,depth+1) then return false; end if;
  end loop;
 end if;
 return true;
exception when others then return false;
end $$;

create function private.valid_document(kind text, data jsonb)
returns boolean language sql immutable set search_path = '' as $$
 select coalesce(octet_length(data::text)<=262144 and private.contract_schema(kind) is not null
   and private.matches_schema(private.contract_schema(kind),data),false);
$$;

-- Legacy JSON stays byte-for-byte logically unchanged. Validation is opt-in by schema_version.
alter table public.characters add column revision bigint not null default 1;
alter table public.campaign_characters add column revision bigint not null default 1;
alter table public.campaigns add column rules_config jsonb
 check (rules_config is null or private.valid_document('rules',rules_config));
grant update (rules_config) on public.campaigns to authenticated;

create function private.validate_sheet_update() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then
  new.revision:=old.revision+1;
  if new.sheet_data is not distinct from old.sheet_data then return new; end if;
  if old.sheet_data->>'schema_version'='1' and not new.sheet_data ? 'schema_version' then raise exception 'Schema downgrade forbidden'; end if;
 end if;
 if new.sheet_data ? 'schema_version' and not private.valid_document('sheet',new.sheet_data) then raise exception 'Invalid sheet contract'; end if;
 return new;
end $$;
create trigger validate_sheet before insert or update on public.characters for each row execute function private.validate_sheet_update();
create trigger validate_sheet before insert or update on public.campaign_characters for each row execute function private.validate_sheet_update();

create table public.creations (
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null default auth.uid() references auth.users(id),
 campaign_id uuid references public.campaigns(id) on delete cascade,
 visibility text not null default 'private' check (visibility in ('private','campaign')),
 document jsonb not null check (private.valid_document('creation',document)),
 revision bigint not null default 1 check (revision>0),
 source_share_id uuid,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (campaign_id is not null or visibility='private')
);
create index creations_author_idx on public.creations(author_id) where campaign_id is null;
create index creations_campaign_idx on public.creations(campaign_id);
create index creations_type_idx on public.creations((document->>'type'));

-- Sharing delivers an immutable offer; approving does not transfer ownership.
create table public.creation_shares (
 id uuid primary key default gen_random_uuid(),
 creation_id uuid references public.creations(id) on delete set null,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 author_id uuid not null default auth.uid() references auth.users(id),
 source_revision bigint not null,
 snapshot jsonb not null check (private.valid_document('creation',snapshot)),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.creations add constraint creations_source_share_fk foreign key(source_share_id) references public.creation_shares(id) on delete set null;
create index shares_campaign_idx on public.creation_shares(campaign_id);
create index shares_creation_idx on public.creation_shares(creation_id);
create index shares_author_idx on public.creation_shares(author_id);
create index creations_source_share_idx on public.creations(source_share_id);

create table public.content_instances (
 id uuid primary key default gen_random_uuid(),
 character_id uuid references public.characters(id) on delete cascade,
 campaign_character_id uuid references public.campaign_characters(id) on delete cascade,
 source_creation_id uuid references public.creations(id) on delete set null,
 source_instance_id uuid references public.content_instances(id) on delete set null,
 source_revision bigint,
 data jsonb not null check(private.valid_document('instance',data)),
 revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(num_nonnulls(character_id,campaign_character_id)=1)
);
create index instances_character_idx on public.content_instances(character_id);
create index instances_campaign_character_idx on public.content_instances(campaign_character_id);
create index instances_source_idx on public.content_instances(source_creation_id);
create index instances_origin_idx on public.content_instances(source_instance_id);

-- Secrets are never fields hidden only by the UI or mixed into share snapshots.
create table public.entity_secrets (
 id uuid primary key default gen_random_uuid(),
 creation_id uuid unique references public.creations(id) on delete cascade,
 campaign_character_id uuid unique references public.campaign_characters(id) on delete cascade,
 notes text not null default '' check(length(notes)<=20000),
 revision bigint not null default 1,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(num_nonnulls(creation_id,campaign_character_id)=1)
);

-- One immutable file path per upload. Replacement creates a new asset, not an overwrite.
create table public.media_assets (
 id uuid primary key default gen_random_uuid(),
 uploaded_by uuid not null default auth.uid() references auth.users(id),
 character_id uuid references public.characters(id) on delete cascade,
 campaign_character_id uuid references public.campaign_characters(id) on delete cascade,
 campaign_id uuid references public.campaigns(id) on delete cascade,
 creation_id uuid references public.creations(id) on delete cascade,
 slot text not null default 'portrait' check(slot in ('portrait','cover','image','token')),
 visibility text not null default 'private' check(visibility in ('private','target')),
 bucket_id text not null default 'mesa-images' check(bucket_id='mesa-images'),
 mime_type text not null check(mime_type in ('image/png','image/jpeg','image/webp')),
 byte_size integer not null check(byte_size between 1 and 5242880),
 object_path text generated always as (uploaded_by::text || '/' || id::text || case mime_type when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.webp' end) stored unique,
 created_at timestamptz not null default now(),
 check(num_nonnulls(character_id,campaign_character_id,campaign_id,creation_id)=1)
);
create index assets_character_idx on public.media_assets(character_id);
create index assets_campaign_character_idx on public.media_assets(campaign_character_id);
create index assets_campaign_idx on public.media_assets(campaign_id);
create index assets_creation_idx on public.media_assets(creation_id);
create index assets_uploader_idx on public.media_assets(uploaded_by);

-- Invoker helpers: parent tables retain their own RLS, avoiding privileged object lookups.
create function private.can_edit_creation(p_id uuid) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and exists(select 1 from public.creations c where c.id=p_id
  and (case when c.campaign_id is null then c.author_id=auth.uid() else private.is_campaign_master(c.campaign_id) end));
$$;
create function private.can_edit_sheet(p_personal uuid,p_campaign uuid) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and (
  exists(select 1 from public.characters c where c.id=p_personal and c.owner_id=auth.uid())
  or exists(select 1 from public.campaign_characters c where c.id=p_campaign and private.is_campaign_master(c.campaign_id)));
$$;
create function private.can_read_sheet(p_personal uuid,p_campaign uuid) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and (exists(select 1 from public.characters where id=p_personal)
  or exists(select 1 from public.campaign_characters where id=p_campaign));
$$;

alter table public.creations enable row level security;
create policy creations_read on public.creations for select to authenticated using (
 (campaign_id is null and author_id=auth.uid()) or private.is_campaign_master(campaign_id)
 or (visibility='campaign' and private.is_campaign_member(campaign_id)));
create policy creations_insert on public.creations for insert to authenticated with check (
 author_id=auth.uid() and (campaign_id is null or private.is_campaign_master(campaign_id)));
create policy creations_update on public.creations for update to authenticated
 using ((campaign_id is null and author_id=auth.uid()) or private.is_campaign_master(campaign_id))
 with check ((campaign_id is null and author_id=auth.uid()) or private.is_campaign_master(campaign_id));
create policy creations_delete on public.creations for delete to authenticated
 using ((campaign_id is null and author_id=auth.uid()) or private.is_campaign_master(campaign_id));

alter table public.creation_shares enable row level security;
create policy shares_read on public.creation_shares for select to authenticated using (
 author_id=auth.uid() or private.is_campaign_master(campaign_id));
create policy shares_insert on public.creation_shares for insert to authenticated with check (
 author_id=auth.uid() and (private.is_campaign_member(campaign_id) or private.is_campaign_master(campaign_id))
 and exists(select 1 from public.creations c where c.id=creation_id and c.author_id=auth.uid() and c.campaign_id is null));
create policy shares_update on public.creation_shares for update to authenticated using(private.is_campaign_master(campaign_id)) with check(private.is_campaign_master(campaign_id));
create policy shares_delete on public.creation_shares for delete to authenticated using(author_id=auth.uid() or private.is_campaign_master(campaign_id));

alter table public.content_instances enable row level security;
create policy instances_read on public.content_instances for select to authenticated using(private.can_read_sheet(character_id,campaign_character_id));
create policy instances_insert on public.content_instances for insert to authenticated with check(private.can_edit_sheet(character_id,campaign_character_id));
create policy instances_update on public.content_instances for update to authenticated using(private.can_edit_sheet(character_id,campaign_character_id)) with check(private.can_edit_sheet(character_id,campaign_character_id));
create policy instances_delete on public.content_instances for delete to authenticated using(private.can_edit_sheet(character_id,campaign_character_id));

alter table public.entity_secrets enable row level security;
create policy secrets_access on public.entity_secrets for all to authenticated
 using(private.can_edit_creation(creation_id) or private.can_edit_sheet(null,campaign_character_id))
 with check(private.can_edit_creation(creation_id) or private.can_edit_sheet(null,campaign_character_id));

create function private.can_edit_asset(p public.media_assets) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_sheet(p.character_id,p.campaign_character_id)
 or private.can_edit_creation(p.creation_id) or private.is_campaign_master(p.campaign_id));
$$;
create function private.can_read_asset(p public.media_assets) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and (private.can_edit_asset(p) or (p.visibility='target' and (
 private.can_read_sheet(p.character_id,p.campaign_character_id)
 or exists(select 1 from public.creations where id=p.creation_id)
 or private.is_campaign_member(p.campaign_id))));
$$;
alter table public.media_assets enable row level security;
create policy assets_read on public.media_assets for select to authenticated using(private.can_read_asset(media_assets));
create policy assets_insert on public.media_assets for insert to authenticated with check(uploaded_by=auth.uid() and private.can_edit_asset(media_assets));
create policy assets_update on public.media_assets for update to authenticated using(private.can_edit_asset(media_assets)) with check(private.can_edit_asset(media_assets));
create policy assets_delete on public.media_assets for delete to authenticated using(private.can_edit_asset(media_assets));

-- Protect new tables even when policies are expanded later.
do $$ declare t text; begin
 foreach t in array array['creations','creation_shares','content_instances','entity_secrets','media_assets'] loop
  execute format('create policy ready_account on public.%I as restrictive for all to authenticated using(private.account_ready()) with check(private.account_ready())',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select,delete on public.%I to authenticated',t);
 end loop;
end $$;
grant insert(document,campaign_id,visibility,source_share_id) on public.creations to authenticated;
grant update(document,visibility) on public.creations to authenticated;
grant insert(creation_id,campaign_id) on public.creation_shares to authenticated;
grant update(status) on public.creation_shares to authenticated;
grant insert(character_id,campaign_character_id,source_creation_id,data) on public.content_instances to authenticated;
grant update(data) on public.content_instances to authenticated;
grant insert(creation_id,campaign_character_id,notes) on public.entity_secrets to authenticated;
grant update(notes) on public.entity_secrets to authenticated;
grant insert(character_id,campaign_character_id,campaign_id,creation_id,slot,mime_type,byte_size,visibility) on public.media_assets to authenticated;
grant update(visibility) on public.media_assets to authenticated;

create function private.prepare_share() returns trigger language plpgsql set search_path='' as $$
begin
 select c.document,c.revision into new.snapshot,new.source_revision from public.creations c
 where c.id=new.creation_id and c.author_id=auth.uid() and c.campaign_id is null;
 if not found then raise exception 'Invalid share source'; end if;
 return new;
end $$;
create trigger prepare_share before insert on public.creation_shares for each row execute function private.prepare_share();

create function private.prepare_creation() returns trigger language plpgsql set search_path='' as $$
begin
 if new.source_share_id is not null then
  select s.snapshot into new.document from public.creation_shares s
  where s.id=new.source_share_id and s.campaign_id=new.campaign_id and s.status='approved'
  and private.is_campaign_master(s.campaign_id);
  if not found then raise exception 'Invalid approved share'; end if;
 end if;
 return new;
end $$;
create trigger prepare_creation before insert on public.creations for each row execute function private.prepare_creation();

create function private.prepare_instance() returns trigger language plpgsql set search_path='' as $$
declare source public.creations%rowtype; destination uuid;
begin
 if tg_op='UPDATE' then
  if new.data->'snapshot' is distinct from old.data->'snapshot' then raise exception 'Immutable instance snapshot'; end if;
  return new;
 end if;
 if new.source_creation_id is not null then
  select * into source from public.creations where id=new.source_creation_id;
  if not found then raise exception 'Invalid instance source'; end if;
  if new.character_id is not null then
   if source.campaign_id is not null or source.author_id<>auth.uid() then raise exception 'Invalid personal source'; end if;
  else
   select campaign_id into destination from public.campaign_characters where id=new.campaign_character_id;
   if source.campaign_id is distinct from destination or destination is null then raise exception 'Invalid campaign source'; end if;
  end if;
  new.data:=jsonb_set(new.data,'{snapshot}',source.document);
  new.source_revision:=source.revision;
 end if;
 return new;
end $$;
create trigger prepare_instance before insert or update of data on public.content_instances for each row execute function private.prepare_instance();

-- Extend the existing join transaction without replacing its RPC or copying private originals later.
create function private.copy_inventory_on_join() returns trigger language plpgsql set search_path='' as $$
begin
 if new.kind='player_character' and new.source_character_id is not null
  and new.owner_id=auth.uid() and private.account_ready()
  and exists(select 1 from public.characters c where c.id=new.source_character_id and c.owner_id=auth.uid()) then
  insert into public.content_instances(campaign_character_id,source_instance_id,data)
  select new.id,i.id,i.data from public.content_instances i where i.character_id=new.source_character_id;
 end if;
 return new;
end $$;
create trigger copy_inventory_on_join after insert on public.campaign_characters for each row execute function private.copy_inventory_on_join();

create function private.bump_revision() returns trigger language plpgsql set search_path='' as $$
begin new.revision:=old.revision+1; new.updated_at:=now(); return new; end $$;
create trigger bump_revision before update on public.creations for each row execute function private.bump_revision();
create trigger bump_revision before update on public.content_instances for each row execute function private.bump_revision();
create trigger bump_revision before update on public.entity_secrets for each row execute function private.bump_revision();
create trigger touch_share before update on public.creation_shares for each row execute function private.touch_updated_at();

-- Supabase Storage metadata only. Never insert/delete storage.objects via SQL in production.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('mesa-images','mesa-images',false,5242880,array['image/png','image/jpeg','image/webp']);
-- Restrictive guard also defeats broad preexisting permissive policies for this bucket.
create function private.image_access(path text, writing boolean) returns boolean language sql stable set search_path='' as $$
 select private.account_ready() and exists(select 1 from public.media_assets a where a.object_path=path
 and case when writing then private.can_edit_asset(a) else private.can_read_asset(a) end);
$$;
create policy mesa_image_guard on storage.objects as restrictive for all to authenticated
 using(bucket_id<>'mesa-images' or private.image_access(name,false))
 with check(bucket_id<>'mesa-images' or private.image_access(name,true));
create policy mesa_image_read on storage.objects for select to authenticated using(bucket_id='mesa-images' and private.image_access(name,false));
create policy mesa_image_insert on storage.objects for insert to authenticated with check(bucket_id='mesa-images' and private.image_access(name,true));
create policy mesa_image_delete on storage.objects for delete to authenticated using(bucket_id='mesa-images' and private.image_access(name,true));
-- Deny overwrite/move even if another bucket has a broad UPDATE policy.
create policy mesa_image_no_update on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'mesa-images') with check(bucket_id<>'mesa-images');
create policy mesa_image_delete_guard on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'mesa-images' or private.image_access(name,true));
create policy mesa_image_no_anon on storage.objects as restrictive for all to anon
 using(bucket_id<>'mesa-images') with check(bucket_id<>'mesa-images');

-- Only pure authorization/validation helpers are callable. Triggers are not RPCs.
revoke all on function private.contract_schema(text), private.matches_schema(jsonb,jsonb,integer), private.valid_document(text,jsonb),
 private.validate_sheet_update(), private.can_edit_creation(uuid), private.can_edit_sheet(uuid,uuid), private.can_read_sheet(uuid,uuid),
 private.can_edit_asset(public.media_assets),private.can_read_asset(public.media_assets),private.image_access(text,boolean),
 private.prepare_share(),private.prepare_creation(),private.prepare_instance(),private.copy_inventory_on_join(),private.bump_revision() from public,anon,authenticated;
grant execute on function private.contract_schema(text), private.matches_schema(jsonb,jsonb,integer), private.valid_document(text,jsonb),
 private.can_edit_creation(uuid),private.can_edit_sheet(uuid,uuid),private.can_read_sheet(uuid,uuid),
 private.can_edit_asset(public.media_assets),private.can_read_asset(public.media_assets),private.image_access(text,boolean) to authenticated;
commit;
