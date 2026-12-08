import {readFile, writeFile} from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const source = new URL('MESA_rituais_catalogo/', root)
const read = async name => JSON.parse(await readFile(new URL(name, source), 'utf8'))
const [index, ...groups] = await Promise.all(
  ['indice.json', ...[1, 2, 3, 4].map(n => `rituais_circulo_${n}.json`)].map(read)
)
const rituals = groups.flat()
if (
  rituals.length !== index.total_rituais_unicos ||
  new Set(rituals.map(row => row.id)).size !== 82 ||
  groups.some((group, i) => group.length !== index.circulos[i + 1])
)
  throw new Error('Contagem dos rituais inconsistente.')
if (rituals.some(row => row.automatizacao !== 'manual_ate_validacao' || row.custo_pe_base !== null))
  throw new Error('Revisar automação e custos antes de gerar o SQL.')
const q = value => (value == null ? 'null' : `'${String(value).replaceAll("'", "''")}'`)
const rows = rituals
  .map(row => `(${q(row.id)},${q(row.nome)},${row.circulo},${q(row.elemento)},${q(JSON.stringify(row))}::jsonb)`)
  .join(',\n')
const sql = `-- 82 rituais dos JSONs fornecidos. Não modifica fichas nem rituais personalizados.
-- Base, Discente e Verdadeiro são versões do mesmo registro, preservadas em data.
begin;
create table if not exists public.official_rituals (
 id text primary key check (id ~ '^[a-z][a-z0-9_]{1,79}$'),
 name text not null check (length(trim(name)) between 1 and 120),
 circle integer not null check (circle between 1 and 4),
 element text not null check (element in ('Conhecimento','Energia','Morte','Sangue','Medo','Varia')),
 data jsonb not null check (jsonb_typeof(data)='object' and data->>'id'=id and data->>'nome'=name and (data->>'circulo')::integer=circle)
);
create index if not exists official_rituals_filter_idx on public.official_rituals(circle,element,name);
alter table public.official_rituals enable row level security;
do $$begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='official_rituals' and policyname='official_rituals_read') then
 create policy official_rituals_read on public.official_rituals for select to authenticated using(private.account_ready());
end if;end$$;
revoke all on public.official_rituals from public,anon,authenticated;
grant select on public.official_rituals to authenticated,service_role;

insert into public.official_rituals(id,name,circle,element,data) values
${rows}
on conflict(id) do nothing;

-- Provenance of authorized selections. Removing an instance removes its claim;
-- joining a campaign still copies the independent content snapshot as before.
create table if not exists public.official_ritual_claims (
 id uuid primary key default gen_random_uuid(),
 character_id uuid references public.characters(id) on delete cascade,
 campaign_character_id uuid references public.campaign_characters(id) on delete cascade,
 ritual_id text not null references public.official_rituals(id),
 instance_id uuid not null unique references public.content_instances(id) on delete cascade,
 selected_element text not null check (selected_element in ('Conhecimento','Energia','Morte','Sangue','Medo')),
 created_at timestamptz not null default now(),
 check (num_nonnulls(character_id,campaign_character_id)=1)
);
create unique index if not exists official_ritual_claims_personal_idx on public.official_ritual_claims(character_id,ritual_id) where character_id is not null;
create unique index if not exists official_ritual_claims_campaign_idx on public.official_ritual_claims(campaign_character_id,ritual_id) where campaign_character_id is not null;
alter table public.official_ritual_claims enable row level security;
do $$begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='official_ritual_claims' and policyname='official_ritual_claims_read') then
 create policy official_ritual_claims_read on public.official_ritual_claims for select to authenticated using(private.can_read_sheet(character_id,campaign_character_id));
end if;end$$;
revoke all on public.official_ritual_claims from public,anon,authenticated;
grant select on public.official_ritual_claims to authenticated,service_role;

create or replace function public.claim_official_ritual(p_personal uuid,p_campaign_character uuid,p_ritual_id text,p_element text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_sheet jsonb;v_campaign uuid;v_nex integer;v_step integer;v_circle integer;v_count integer;v_id uuid;v_existing_element text;v_element text;r public.official_rituals%rowtype;v_snapshot jsonb;v_instance jsonb;
begin
 if pg_catalog.num_nonnulls(p_personal,p_campaign_character)<>1 or not private.account_ready() or auth.uid() is null then raise exception 'Acesso não autorizado'; end if;
 if p_personal is not null then
  select c.sheet_data into v_sheet from public.characters c where c.id=p_personal and c.owner_id=auth.uid() for update;
 else
  select c.sheet_data,c.campaign_id into v_sheet,v_campaign from public.campaign_characters c where c.id=p_campaign_character for update;
  if not found or not private.is_campaign_master(v_campaign) then raise exception 'Ficha indisponível'; end if;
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
 select i.id,i.data #>> '{state,selected_element}' into v_id,v_existing_element from public.content_instances i
 where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character) and i.data #>> '{snapshot,origin,id}'='official-ritual:'||r.id limit 1;
 if found then
  if v_existing_element is distinct from v_element then raise exception 'Ritual já conhecido com outro elemento'; end if;
  return v_id;
 end if;
 if pg_catalog.jsonb_typeof(v_sheet->'rules') is distinct from 'object' then raise exception 'Regras da ficha indisponíveis'; end if;
 v_nex:=(v_sheet #>> '{identity,nex}')::integer;
 v_step:=pg_catalog.array_position(array[5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,99],v_nex);
 if v_step is null then raise exception 'NEX padrão não confirmado'; end if;
 v_circle:=case when v_nex>=85 then 4 when v_nex>=55 then 3 when v_nex>=25 then 2 else 1 end;
 if r.circle>v_circle then raise exception 'Círculo ainda indisponível'; end if;
 select count(*) into v_count from public.content_instances i where (i.character_id=p_personal or i.campaign_character_id=p_campaign_character)
  and i.data #>> '{snapshot,origin,id}' like 'official-ritual:%';
 if v_count>=v_step+2 then raise exception 'Vagas oficiais de rituais esgotadas neste NEX'; end if;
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
revoke all on function public.claim_official_ritual(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_official_ritual(uuid,uuid,text,text) to authenticated;

-- Only the validated SECURITY DEFINER claim may create an official marker.
-- Ordinary manual/homebrew rituals still use content_instances unchanged.
create or replace function private.guard_official_ritual_instance() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and new.data #>> '{snapshot,origin,id}' like 'official-ritual:%' then
  raise exception 'Use claim_official_ritual para rituais oficiais';
 end if;
 return new;
end$$;
do $$begin if not exists(select 1 from pg_trigger where tgrelid='public.content_instances'::regclass and tgname='zz_guard_official_ritual_instance') then
 create trigger zz_guard_official_ritual_instance before insert on public.content_instances for each row execute function private.guard_official_ritual_instance();
end if;end$$;
revoke all on function private.guard_official_ritual_instance() from public,anon,authenticated;
commit;
`
await writeFile(new URL('supabase/migrations/20261119120000_official_rituals.sql', root), sql)
console.log(`Generated ${rituals.length} rituals.`)
