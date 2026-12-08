import {readFile, writeFile} from 'node:fs/promises'

// The supplied JSON files are the source of truth. This script only builds the
// self-contained, incremental seed; it never connects to Supabase.
const root = new URL('../', import.meta.url)
const source = new URL('MESA_Catalogo_Itens_Com_Amaldicoados/', root)
const read = async name => JSON.parse(await readFile(new URL(name, source), 'utf8'))
const [weapons, ammo, protections, general, paranormal, cursed] = await Promise.all(
  [
    'armas.json',
    'municoes.json',
    'protecoes.json',
    'equipamentos_gerais.json',
    'itens_paranormais.json',
    'itens_amaldicoados.json',
  ].map(read)
)
const groups = [
  ['Armas', weapons.registros.filter(item => item.item_independente !== false)],
  ['Munições', [...ammo.registros, ...ammo.recargas_adicionais_descritivas]],
  ['Proteções', protections.protecoes],
  ['Geral', general.itens],
  ['Geral', paranormal.registros],
  ['Itens Amaldiçoados', cursed.itens],
]
const records = groups.flatMap(([section, items]) =>
  items.map(item => ({
    id: item.id,
    section,
    subgroup:
      section === 'Geral'
        ? item.tipo === 'item_paranormal'
          ? 'Paranormais'
          : {acessorios: 'Acessórios', explosivos: 'Explosivos', operacionais: 'Operacionais'}[item.subgrupo]
        : section === 'Itens Amaldiçoados'
          ? item.elemento
          : null,
    name: item.nome,
    category: item.categoria,
    slots: typeof item.espacos === 'number' ? item.espacos : null,
    data: item,
  }))
)
if (records.length !== 106 || new Set(records.map(item => item.id)).size !== 106)
  throw new Error('O catálogo deve conter 106 IDs inventariáveis únicos.')
const supplements = [
  ...protections.modificacoes.map(item => ({kind: 'modification', section: 'Proteções', data: item})),
  ...general.modificacoes_acessorios.map(item => ({kind: 'modification', section: 'Geral', data: item})),
  ...weapons.registros
    .filter(item => item.item_independente === false)
    .map(item => ({kind: 'alternative_attack', section: 'Armas', data: item})),
  ...paranormal.descricoes_nao_catalogadas.map(item => ({kind: 'pending', section: 'Geral', data: item})),
]
if (supplements.length !== 10 || new Set(supplements.map(entry => entry.data.id)).size !== 10)
  throw new Error('Referências complementares incompletas.')
const quote = value => (value == null ? 'null' : `'${String(value).replaceAll("'", "''")}'`)
const rows = records
  .map(
    item =>
      `(${quote(item.id)},${quote(item.section)},${quote(item.subgroup)},${quote(item.name)},${quote(item.category)},${item.slots ?? 'null'},${quote(JSON.stringify(item.data))}::jsonb)`
  )
  .join(',\n')
const supplementRows = supplements
  .map(
    ({kind, section, data}) =>
      `(${quote(data.id)},${quote(kind)},${quote(section)},${quote(data.nome)},${quote(JSON.stringify(data))}::jsonb)`
  )
  .join(',\n')
const sql = `-- Catálogo oficial gerado dos seis JSONs fornecidos. Não altera fichas nem inventários.
-- Os 8 modificadores, a coronhada e a entrada sem estatísticas completas não são itens inventariáveis.
begin;

create table public.official_items (
 id text primary key check (id ~ '^[a-z][a-z0-9_]{1,79}$'),
 section text not null check (section in ('Armas','Munições','Proteções','Geral','Itens Amaldiçoados')),
 subgroup text,
 name text not null check (length(trim(name)) between 1 and 120),
 category text check (category in ('0','I','II','III','IV','variavel')),
 slots numeric check (slots >= 0),
 data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' = id and data->>'nome' = name)
);
create index official_items_section_idx on public.official_items(section,subgroup,name);
alter table public.official_items enable row level security;
create policy official_items_read on public.official_items for select to authenticated using (private.account_ready());
revoke all on public.official_items from public, anon, authenticated;
grant select on public.official_items to authenticated, service_role;

create table public.official_item_supplements (
 id text primary key check (id ~ '^[a-z][a-z0-9_]{1,79}$'),
 kind text not null check (kind in ('modification','alternative_attack','pending')),
 section text not null,
 name text not null,
 data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' = id)
);
alter table public.official_item_supplements enable row level security;
create policy official_item_supplements_read on public.official_item_supplements for select to authenticated using (private.account_ready());
revoke all on public.official_item_supplements from public, anon, authenticated;
grant select on public.official_item_supplements to authenticated, service_role;

insert into public.official_items(id,section,subgroup,name,category,slots,data) values
${rows}
on conflict (id) do nothing;

insert into public.official_item_supplements(id,kind,section,name,data) values
${supplementRows}
on conflict (id) do nothing;

commit;
`
await writeFile(new URL('supabase/migrations/20261117120000_official_items.sql', root), sql)
console.log(`Generated ${records.length} official items.`)
