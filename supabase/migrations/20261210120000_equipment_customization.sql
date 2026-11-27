begin;

-- Existing snapshots and RLS are preserved. Only the validated backend can
-- add official upgrade references; ordinary updates can carry them forward.
create function private.guard_equipment_customization() returns trigger
language plpgsql set search_path='' as $$
declare before_legacy jsonb; after_legacy jsonb; registered public.official_items; official_id text; upgrades jsonb;
begin
 if current_user in ('postgres','service_role') then return new; end if;
 select coalesce(jsonb_agg(item order by item->'origin'->>'id'), '[]'::jsonb)
 into after_legacy from jsonb_array_elements(coalesce(new.data->'modifications','[]'::jsonb)) item
 where item->'origin'->>'id' like 'official-modification:%';
 if tg_op='INSERT' then
  official_id:=substring(new.data #>> '{snapshot,origin,id}' from '^official-item:(.+)$');
  if official_id is not null then
   select * into registered from public.official_items where id=official_id;
   if not found or (new.data #>> '{snapshot,mechanics,extensions,catalog_json}')::jsonb is distinct from registered.data
    or new.data #>> '{snapshot,mechanics,properties,catalog_id}' is distinct from official_id
    or new.data #>> '{snapshot,type}' is distinct from (case
     when registered.section='Armas' then 'weapon' when registered.section in ('Proteções','Geral') then 'equipment' else 'item' end)
   then raise exception 'Snapshot oficial de equipamento inválido'; end if;
  end if;
  if new.data->'state' ?| array['equipment_customization_v1','equipment_ritual_v1','equipment_active_v1','equipment_resources_v1']
    or after_legacy <> '[]'::jsonb then raise exception 'Use o serviço de personalização'; end if;
 else
  select coalesce(jsonb_agg(item order by item->'origin'->>'id'), '[]'::jsonb)
  into before_legacy from jsonb_array_elements(coalesce(old.data->'modifications','[]'::jsonb)) item
  where item->'origin'->>'id' like 'official-modification:%';
  if new.data #> '{state,equipment_customization_v1}' is distinct from old.data #> '{state,equipment_customization_v1}'
   or new.data #> '{state,equipment_ritual_v1}' is distinct from old.data #> '{state,equipment_ritual_v1}'
   or new.data #> '{state,equipment_active_v1}' is distinct from old.data #> '{state,equipment_active_v1}'
   or new.data #> '{state,equipment_resources_v1}' is distinct from old.data #> '{state,equipment_resources_v1}'
   or before_legacy is distinct from after_legacy then raise exception 'Use o serviço de personalização'; end if;
  upgrades:=(old.data #>> '{state,equipment_customization_v1}')::jsonb->'upgrades';
  if coalesce(jsonb_array_length(upgrades),0)>0 or before_legacy<>'[]'::jsonb then
   if (new.data->>'quantity')::integer>(old.data->>'quantity')::integer
   then raise exception 'Adicione outra instância para aumentar a quantidade de equipamento personalizado'; end if;
   if new.data #> '{state,choice_pericia}' is distinct from old.data #> '{state,choice_pericia}'
    and (upgrades @> '[{"id":"modification-accessory-aprimorado"}]'
     or upgrades @> '[{"id":"modification-accessory-funcao-adicional"}]')
   then raise exception 'Remova as melhorias vinculadas antes de trocar a perícia base'; end if;
  end if;
 end if;
 return new;
end $$;

create trigger zz_guard_equipment_customization before insert or update of data on public.content_instances
 for each row execute function private.guard_equipment_customization();

create function public.equipment_edit_context(p_actor uuid,p_personal uuid,p_campaign_character uuid,p_campaign uuid,p_load_instances boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account_role text; document jsonb; is_master boolean;
begin
 if num_nonnulls(p_personal,p_campaign_character)<>1 then return null; end if;
 select role into account_role from public.managed_accounts
 where user_id=p_actor and active and not must_change_password;
 if not found then return null; end if;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 if not private.can_edit_sheet(p_personal,p_campaign_character) then return null; end if;
 if p_personal is not null then
  select jsonb_build_object('sheet',c.sheet_data,'revision',c.revision)
  into document from public.characters c where c.id=p_personal
   and (p_campaign is null and c.owner_id=p_actor or p_campaign is not null and exists(
    select 1 from public.campaign_characters link where link.campaign_id=p_campaign
    and link.link_state='live' and link.source_character_id=c.id and link.owner_id=c.owner_id
    and (c.owner_id=p_actor or private.is_campaign_master(p_campaign))));
 else
  select jsonb_build_object('sheet',c.sheet_data,'revision',c.revision) into document
  from public.campaign_characters c where c.id=p_campaign_character and c.campaign_id=p_campaign and c.kind<>'creature';
 end if;
 if document is null then return null; end if;
 is_master:=account_role in ('admin','master') and (p_campaign is null or private.is_campaign_master(p_campaign));
 document:=document||jsonb_build_object('master',is_master);
 if not p_load_instances then return document; end if;
 return document || jsonb_build_object('instances',(
  select coalesce(jsonb_agg(to_jsonb(i)),'[]'::jsonb) from (
   select id,data,revision from public.content_instances
   where character_id=p_personal or campaign_character_id=p_campaign_character
   order by id limit 501
  ) i));
end $$;

create function public.save_equipment_customization(
 p_actor uuid,p_personal uuid,p_campaign_character uuid,p_campaign uuid,
 p_instance uuid,p_instance_revision bigint,p_sheet_revision bigint,p_configuration text,p_resource_projection jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare saved public.content_instances; rev bigint; context jsonb; previous text; retained jsonb;
begin
 if p_configuration is null or length(p_configuration)>2000
   or jsonb_typeof(p_configuration::jsonb->'upgrades') is distinct from 'array'
   or jsonb_typeof(p_resource_projection) is distinct from 'object' or length(p_resource_projection::text)>1000 then raise exception 'Configuração inválida'; end if;
 -- Match the regular inventory lock order: instance first, then its parent.
 select * into saved from public.content_instances where id=p_instance
 and (character_id=p_personal or campaign_character_id=p_campaign_character) for update;
 if not found then raise exception 'Item indisponível'; end if;
 context:=public.equipment_edit_context(p_actor,p_personal,p_campaign_character,p_campaign,false);
 if context is null then raise exception 'Acesso indisponível'; end if;
 if p_personal is not null then
  select revision into rev from public.characters where id=p_personal for update;
 else
  select revision into rev from public.campaign_characters where id=p_campaign_character for update;
 end if;
 if rev is null then raise exception 'Ficha indisponível'; end if;
 previous:=saved.data #>> '{state,equipment_customization_v1}';
 if previous=p_configuration then return jsonb_build_object('instance',to_jsonb(saved),'revision',rev); end if;
 if rev is distinct from p_sheet_revision or saved.revision is distinct from p_instance_revision
 then raise exception 'A ficha ou inventário mudou'; end if;
 select jsonb_object_agg(key,value) into retained
 from jsonb_each(coalesce((saved.data #>> '{state,equipment_active_v1}')::jsonb,'{}')) active
 where p_configuration::jsonb->'upgrades' @> jsonb_build_array(jsonb_build_object('id',split_part(active.key,':',1)));
 update public.content_instances set data=jsonb_set(jsonb_set(case
  when p_configuration::jsonb->'upgrades' @> '[{"id":"curse-weapon-ritualistica"}]'::jsonb
  then jsonb_set(data,'{state,equipment_customization_v1}',to_jsonb(p_configuration))
  else jsonb_set(data #- '{state,equipment_ritual_v1}','{state,equipment_customization_v1}',to_jsonb(p_configuration))
 end,'{state,equipment_active_v1}',to_jsonb(coalesce(retained,'{}'::jsonb)::text)),
 '{state,equipment_resources_v1}',to_jsonb(p_resource_projection::text))
 where id=p_instance returning * into saved;
 if p_personal is not null then select revision into rev from public.characters where id=p_personal;
 else select revision into rev from public.campaign_characters where id=p_campaign_character;
 end if;
 return jsonb_build_object('instance',to_jsonb(saved),'revision',rev);
end $$;

-- Paid effects use the same authoritative resource ledger and revision checks.
-- The command lock makes retries return the original PE/PV transaction.
create function public.record_equipment_resources(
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

create function public.record_paid_equipment_attack(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,
 p_campaign uuid,p_visibility text,p_name text,p_result jsonb,p_revision bigint,p_pe integer,p_pe_max numeric,p_reason text
) returns public.dice_rolls language plpgsql security invoker set search_path='' as $$
declare saved public.dice_rolls; resources jsonb; actual bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended(
  'dice-critical:'||p_actor::text||':'||coalesce(p_personal::text,p_campaign_character::text)||':'||(p_result #>> '{details,attack}'),0));
 perform pg_advisory_xact_lock(hashtextextended('mesa.resource.command:'||p_actor::text||':'||p_command::text,0));
 select * into saved from public.dice_rolls where actor_id=p_actor and command_id=p_command;
 if found then
  if saved.request_hash is distinct from p_hash then raise exception 'Comando já usado'; end if;
  return saved;
 end if;
 if exists(select 1 from private.expired_dice_commands where actor_id=p_actor and command_id=p_command)
  or exists(select 1 from public.game_actions where actor_id=p_actor and command_id=p_command) then raise exception 'Comando já usado'; end if;
 if p_personal is not null then
  select revision into actual from public.characters where id=p_personal for update;
 else
  select revision into actual from public.campaign_characters where id=p_campaign_character for update;
 end if;
 if actual is null or actual is distinct from p_revision then raise exception 'Ficha alterada'; end if;
 resources:=public.record_equipment_resources(p_actor,p_command,p_hash,p_personal,p_campaign_character,
  p_revision,p_pe,p_pe_max,null,null,p_reason);
 return public.record_dice_roll_v2(p_actor,p_command,p_hash,p_personal,p_campaign_character,p_campaign,
  p_visibility,'attack',p_name,p_result,(resources #>> '{pe,resulting_revision}')::bigint,null);
end $$;

create function public.record_equipment_ritual(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,p_campaign uuid,
 p_instance uuid,p_revision bigint,p_ritual text,p_pe integer,p_pe_max numeric,p_reason text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare item public.content_instances; previous jsonb; result jsonb; resources jsonb; rev bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended('mesa.resource.command:'||p_actor::text||':'||p_command::text,0));
 select * into item from public.content_instances where id=p_instance
 and (character_id=p_personal or campaign_character_id=p_campaign_character) for update;
 if not found or public.equipment_edit_context(p_actor,p_personal,p_campaign_character,p_campaign,false) is null
 then raise exception 'Item indisponível'; end if;
 if p_personal is not null then select revision into rev from public.characters where id=p_personal for update;
 else select revision into rev from public.campaign_characters where id=p_campaign_character for update;
 end if;
 previous:=(item.data #>> '{state,equipment_ritual_v1}')::jsonb;
 if previous->>'command'=p_command::text then
  if previous->>'hash' is distinct from p_hash then raise exception 'Comando já usado'; end if;
  return jsonb_build_object('instance',to_jsonb(item),'revision',rev,'ritual',previous->>'ritual','released',previous->>'released','cost',coalesce(previous->'cost','0'));
 end if;
 if rev is distinct from p_revision then raise exception 'Ficha alterada'; end if;
 if p_ritual is not null and previous->>'ritual' is not null or p_ritual is null and previous->>'ritual' is null
 then raise exception 'Arma já contém um ritual ou não tem ritual para liberar'; end if;
 if p_pe>0 then
  if exists(select 1 from public.game_actions where actor_id=p_actor and command_id=p_command) then raise exception 'Comando já usado'; end if;
  resources:=public.record_equipment_resources(p_actor,p_command,p_hash,p_personal,p_campaign_character,rev,p_pe,p_pe_max,null,null,p_reason);
 end if;
 result:=jsonb_build_object('ritual',p_ritual,'released',case when p_ritual is null then previous->>'ritual' end,'command',p_command,'hash',p_hash,'cost',p_pe);
 update public.content_instances set data=jsonb_set(data,'{state,equipment_ritual_v1}',to_jsonb(result::text))
 where id=p_instance returning * into item;
 if p_personal is not null then select revision into rev from public.characters where id=p_personal;
 else select revision into rev from public.campaign_characters where id=p_campaign_character;
 end if;
 return coalesce(resources,'{}'::jsonb)||jsonb_build_object('instance',to_jsonb(item),'revision',rev,'ritual',p_ritual,'released',result->>'released','cost',p_pe);
end $$;

create function public.record_equipment_activation(
 p_actor uuid,p_command uuid,p_hash text,p_personal uuid,p_campaign_character uuid,p_campaign uuid,
 p_instance uuid,p_revision bigint,p_action text,p_transition text,p_pe integer,p_pe_max numeric,p_reason text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare item public.content_instances; states jsonb; previous jsonb; resources jsonb; rev bigint;
begin
 if p_transition not in ('activate','end','maintain') or p_action is null or length(p_action)>130
 then raise exception 'Ativação inválida'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mesa.resource.command:'||p_actor::text||':'||p_command::text,0));
 select * into item from public.content_instances where id=p_instance
 and (character_id=p_personal or campaign_character_id=p_campaign_character) for update;
 if not found or public.equipment_edit_context(p_actor,p_personal,p_campaign_character,p_campaign,false) is null
 then raise exception 'Item indisponível'; end if;
 if p_personal is not null then select revision into rev from public.characters where id=p_personal for update;
 else select revision into rev from public.campaign_characters where id=p_campaign_character for update;
 end if;
 states:=coalesce((item.data #>> '{state,equipment_active_v1}')::jsonb,'{}');
 previous:=states->p_action;
 if previous->>'command'=p_command::text then
  if previous->>'hash' is distinct from p_hash then raise exception 'Comando já usado'; end if;
  return jsonb_build_object('instance',to_jsonb(item),'revision',rev,'active',previous->'active','cost',previous->'cost');
 end if;
 if rev is distinct from p_revision then raise exception 'Ficha alterada'; end if;
 if (p_transition='activate') is not distinct from coalesce((previous->>'active')::boolean,false)
 then raise exception 'O efeito já está ativo ou foi encerrado'; end if;
 if p_pe>0 then
  if exists(select 1 from public.game_actions where actor_id=p_actor and command_id=p_command) then raise exception 'Comando já usado'; end if;
  resources:=public.record_equipment_resources(p_actor,p_command,p_hash,p_personal,p_campaign_character,rev,p_pe,p_pe_max,null,null,p_reason);
 end if;
 previous:=jsonb_build_object('command',p_command,'hash',p_hash,'active',p_transition<>'end','cost',p_pe);
 states:=jsonb_set(states,array[p_action],previous);
 update public.content_instances set data=jsonb_set(data,'{state,equipment_active_v1}',to_jsonb(states::text))
 where id=p_instance returning * into item;
 if p_personal is not null then select revision into rev from public.characters where id=p_personal;
 else select revision into rev from public.campaign_characters where id=p_campaign_character;
 end if;
 return coalesce(resources,'{}'::jsonb)||jsonb_build_object('instance',to_jsonb(item),'revision',rev,'active',previous->'active','cost',p_pe);
end $$;

grant update(data) on public.content_instances to service_role;
revoke all on function public.equipment_edit_context(uuid,uuid,uuid,uuid,boolean),
 public.save_equipment_customization(uuid,uuid,uuid,uuid,uuid,bigint,bigint,text,jsonb),
 public.record_equipment_resources(uuid,uuid,text,uuid,uuid,bigint,integer,numeric,integer,numeric,text),
 public.record_paid_equipment_attack(uuid,uuid,text,uuid,uuid,uuid,text,text,jsonb,bigint,integer,numeric,text),
 public.record_equipment_ritual(uuid,uuid,text,uuid,uuid,uuid,uuid,bigint,text,integer,numeric,text),
 public.record_equipment_activation(uuid,uuid,text,uuid,uuid,uuid,uuid,bigint,text,text,integer,numeric,text)
 from public,anon,authenticated;
grant execute on function public.equipment_edit_context(uuid,uuid,uuid,uuid,boolean),
 public.save_equipment_customization(uuid,uuid,uuid,uuid,uuid,bigint,bigint,text,jsonb),
 public.record_equipment_resources(uuid,uuid,text,uuid,uuid,bigint,integer,numeric,integer,numeric,text),
 public.record_paid_equipment_attack(uuid,uuid,text,uuid,uuid,uuid,text,text,jsonb,bigint,integer,numeric,text),
 public.record_equipment_ritual(uuid,uuid,text,uuid,uuid,uuid,uuid,bigint,text,integer,numeric,text),
 public.record_equipment_activation(uuid,uuid,text,uuid,uuid,uuid,uuid,bigint,text,text,integer,numeric,text)
 to service_role;

-- Only effective maximums reach the existing encounter projections. Upgrade
-- identities, elements, and activation state stay in the private inventory.
create function private.equipment_public_max(p_personal uuid,p_campaign_character uuid,p_sheet jsonb,p_key text)
returns numeric language plpgsql stable security definer set search_path='' as $$
declare base numeric; bonus numeric; attribute_bonus numeric; attribute_key text; config jsonb; options jsonb;
 coefficient numeric:=0; steps numeric; nex numeric; progression_mode text; class_id text;
begin
 base:=private.encounter_number(p_sheet #>> array['resources',p_key,'max']);
 if base is null then return null; end if;
 config:=p_sheet #> array['modules','resource_'||p_key];
 options:=p_sheet #> '{modules,mesa_editor_v1}';
 progression_mode:=coalesce(options->>'progression_mode','nex');
 class_id:=p_sheet #>> '{identity,class,id}';
 nex:=private.encounter_number(p_sheet #>> '{identity,nex}');
 steps:=case when progression_mode='level' then private.encounter_number(options->>'level')
  when progression_mode='manual' then private.encounter_number(options->>'steps')
  when nex=99 then 20 when nex between 5 and 95 and mod(nex,5)=0 then nex/5 end;
 if config->>'mode'='custom' and steps>=1 then
  attribute_key:=config->>'attribute';
  coefficient:=case when config->'attribute_per_step'='true' then steps else 1 end;
 elsif config->>'mode'='automatic' and progression_mode='nex' and options->>'resource_rules'='community-base-2026-11'
  and class_id in ('combatente','especialista','ocultista','sobrevivente') and p_key='pv' then
  attribute_key:='vigor';
  coefficient:=case when class_id='sobrevivente' then 1 when nex<>99 then coalesce(steps,0) else 0 end;
 end if;
 if attribute_key not in ('strength','agility','intellect','presence','vigor') then attribute_key:=null; end if;
 select max(private.encounter_number(effects->>p_key)),
  max(greatest(private.encounter_number(effects->>('attribute_'||attribute_key)),
   case when p_key<>'pe' then private.encounter_number(effects->>('attribute_'||attribute_key||'_except_pe')) end))
 into bonus,attribute_bonus
 from public.content_instances i
 cross join lateral (select (i.data #>> '{state,equipment_resources_v1}')::jsonb as effects) saved
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
  and i.data->>'equipped'='true' and (i.data->>'quantity')::integer>0
  and coalesce(i.data #>> '{state,equipment_resources_v1}','{}')<>'{}'
  and (i.data #>> '{snapshot,mechanics,properties,catalog_id}' is distinct from 'utensilio'
   or i.data #>> '{state,in_hand}'='true');
 return base+coalesce(bonus,0)+coalesce(attribute_bonus,0)*coefficient;
end $$;
revoke all on function private.equipment_public_max(uuid,uuid,jsonb,text) from public,anon,authenticated;

-- Updated below via the same team and encounter paths that publish normal
-- sheet resources. No additional player-facing table or subscription.

create or replace function private.sync_tabletop_team_status() returns trigger
 language plpgsql security definer set search_path='' as $$
declare source_id uuid; c public.characters%rowtype; link_row public.campaign_characters%rowtype;
begin
 if tg_table_name='characters' then
  source_id:=new.id;
 else
  if tg_op='DELETE' then delete from public.tabletop_team_status where link_id=old.id; return old; end if;
  if new.link_state<>'live' or new.kind<>'player_character' then
   delete from public.tabletop_team_status where link_id=new.id; return new;
  end if;
  source_id:=new.source_character_id;
 end if;
 select * into c from public.characters where id=source_id;
 if not found then return new; end if;
 for link_row in select * from public.campaign_characters
   where source_character_id=c.id and owner_id=c.owner_id and link_state='live' and kind='player_character'
 loop
  insert into public.tabletop_team_status(link_id,campaign_id,owner_id,name,portrait_asset_id,
   pv_current,pv_max,pe_current,pe_max,san_current,san_max,conditions,updated_at)
  values(link_row.id,link_row.campaign_id,c.owner_id,c.name,
   nullif(c.sheet_data #>> '{modules,mesa_editor_v1,portrait_asset_id}','')::uuid,
   nullif(c.sheet_data #>> '{resources,pv,current}','')::numeric,
   private.equipment_public_max(c.id,null,c.sheet_data,'pv'),
   nullif(c.sheet_data #>> '{resources,pe,current}','')::numeric,
   private.equipment_public_max(c.id,null,c.sheet_data,'pe'),
   nullif(c.sheet_data #>> '{resources,sanidade,current}','')::numeric,
   private.equipment_public_max(c.id,null,c.sheet_data,'sanidade'),
   private.tabletop_team_conditions(c.sheet_data),now())
  on conflict(link_id) do update set name=excluded.name,portrait_asset_id=excluded.portrait_asset_id,
   pv_current=excluded.pv_current,pv_max=excluded.pv_max,pe_current=excluded.pe_current,
   pe_max=excluded.pe_max,san_current=excluded.san_current,san_max=excluded.san_max,
   conditions=excluded.conditions,updated_at=now();
 end loop;
 return new;
end $$;

create or replace function private.encounter_card(p public.encounter_participants, p_prepared boolean) returns jsonb
 language sql stable set search_path='' as $$
 select jsonb_build_object(
  'name',case when p.kind='creature' then p.display_name else coalesce(t.name,c.name,p.display_name) end,
  'portrait_asset_id',a.id,
  'portrait_kind',a.slot,
  'statuses_visible',p.statuses_visible,
  'instance_revision',case when p.kind='creature' then p.instance_revision end,
  'pv_current',case when p.kind='creature' then
    case when p_prepared then private.encounter_number(c.sheet_data #>> '{modules,creature_v1,hp,current}') else p.instance_pv_current end
   else coalesce(t.pv_current,private.encounter_number(c.sheet_data #>> '{resources,pv,current}')) end,
  'pv_max',case when p.kind='creature' then
    case when p_prepared then private.encounter_number(c.sheet_data #>> '{modules,creature_v1,hp,max}') else p.instance_pv_max end
   else coalesce(t.pv_max,private.equipment_public_max(null,c.id,c.sheet_data,'pv')) end,
  'pe_current',coalesce(t.pe_current,case when p.kind='npc' then private.encounter_number(c.sheet_data #>> '{resources,pe,current}') end),
  'pe_max',coalesce(t.pe_max,case when p.kind='npc' then private.equipment_public_max(null,c.id,c.sheet_data,'pe') end),
  'san_current',coalesce(t.san_current,case when p.kind='npc' then private.encounter_number(c.sheet_data #>> '{resources,sanidade,current}') end),
  'san_max',coalesce(t.san_max,case when p.kind='npc' then private.equipment_public_max(null,c.id,c.sheet_data,'sanidade') end),
  'conditions',case when p.kind='creature' and not p_prepared then p.instance_conditions
   else coalesce(t.conditions,private.tabletop_team_conditions(case
    when jsonb_typeof(c.sheet_data->'conditions')='array' then c.sheet_data else '{}'::jsonb end)) end)
 from (select 1) seed
 left join public.campaign_characters c on c.id=p.campaign_character_id
 left join public.tabletop_team_status t on t.link_id=c.id
 left join lateral private.encounter_portrait(c,t.portrait_asset_id) a on true
$$;


create function private.sync_equipment_public_resources() returns trigger
language plpgsql security definer set search_path='' as $$
declare target_personal uuid; target_campaign uuid; participant public.encounter_participants;
 before_effects text; after_effects text;
begin
 if tg_op<>'INSERT' then before_effects:=old.data #>> '{state,equipment_resources_v1}'; end if;
 if tg_op<>'DELETE' then after_effects:=new.data #>> '{state,equipment_resources_v1}'; end if;
 if coalesce(before_effects,'{}')='{}' and coalesce(after_effects,'{}')='{}' then return null; end if;
 if tg_op='UPDATE' and before_effects is not distinct from after_effects
  and old.data->'equipped'=new.data->'equipped' and old.data->'quantity'=new.data->'quantity'
  and old.data #> '{state,in_hand}' is not distinct from new.data #> '{state,in_hand}'
  and old.character_id is not distinct from new.character_id and old.campaign_character_id is not distinct from new.campaign_character_id
 then return null; end if;
 if tg_op='DELETE' then target_personal:=old.character_id; target_campaign:=old.campaign_character_id;
 else target_personal:=new.character_id; target_campaign:=new.campaign_character_id;
 end if;
 if target_personal is not null then
  update public.tabletop_team_status t set
   pv_max=private.equipment_public_max(c.id,null,c.sheet_data,'pv'),
   pe_max=private.equipment_public_max(c.id,null,c.sheet_data,'pe'),
   san_max=private.equipment_public_max(c.id,null,c.sheet_data,'sanidade'),updated_at=now()
  from public.campaign_characters link join public.characters c on c.id=link.source_character_id and c.owner_id=link.owner_id
  where link.id=t.link_id and link.link_state='live' and c.id=target_personal;
 elsif target_campaign is not null then
  for participant in select p.* from public.encounter_participants p
   join public.campaign_encounters e on e.id=p.encounter_id
   where p.campaign_character_id=target_campaign and p.kind='npc' and e.combat_v2 and e.status in ('waiting','active')
  loop perform private.publish_encounter_card(participant); end loop;
 end if;
 return null;
end $$;
revoke all on function private.sync_equipment_public_resources() from public,anon,authenticated;
create trigger equipment_public_resources_sync after insert or update of data or delete on public.content_instances
 for each row execute function private.sync_equipment_public_resources();

commit;
