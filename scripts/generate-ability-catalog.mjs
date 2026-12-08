import {readFile, writeFile} from 'node:fs/promises'

// Generates a self-contained SQL seed from the supplied text data. No network access.
const root = new URL('../', import.meta.url)
const source = new URL('MESA_habilidades_catalogo/', root)
const read = async name => JSON.parse(await readFile(new URL(name, source), 'utf8'))
const [combatente, especialista, ocultista, paranormal, milestones, manifest] = await Promise.all(
  [
    'combatente.json',
    'especialista.json',
    'ocultista.json',
    'poderes_paranormais.json',
    'marcos_nex.json',
    'manifest.json',
  ].map(read)
)
const abilities = [
  ...[combatente, especialista, ocultista].flatMap(file =>
    file.habilidades.map(data => ({
      id: data.id,
      family: data.classe,
      group: data.grupo,
      track: data.trilha ?? null,
      element: null,
      nex: data.nex ?? null,
      name: data.nome,
      data,
    }))
  ),
  ...paranormal.poderes.map(data => ({
    id: data.id,
    family: 'paranormal',
    group: 'poder_paranormal',
    track: null,
    element: data.elemento,
    nex: null,
    name: data.nome,
    data,
  })),
]
const stages = Object.entries(milestones).flatMap(([classId, rows]) => rows.map(row => ({classId, ...row})))
if (
  abilities.length !== manifest.quantidade_total ||
  new Set(abilities.map(row => row.id)).size !== abilities.length ||
  stages.length !== 60
)
  throw new Error('Contagem ou IDs do catálogo inconsistentes.')
const q = value => (value == null ? 'null' : `'${String(value).replaceAll("'", "''")}'`)
const abilityRows = abilities
  .map(
    row =>
      `(${q(row.id)},${q(row.family)},${q(row.group)},${q(row.track)},${q(row.element)},${row.nex ?? 'null'},${q(row.name)},${q(JSON.stringify(row.data))}::jsonb)`
  )
  .join(',\n')
const stageRows = stages.map(row => `(${q(row.classId)},${row.nex},${q(row.marco)})`).join(',\n')
const sql = `-- Catálogo oficial gerado dos JSONs fornecidos; origens usam public.official_origins.
-- Não modifica fichas, conteúdo personalizado nem eventos de progressão antigos.
begin;
create table if not exists public.official_abilities (
 id text primary key check (id ~ '^[a-z][a-z0-9_]{1,79}$'),
 family text not null check (family in ('combatente','especialista','ocultista','paranormal')),
 group_name text not null check (group_name in ('classe','poder','trilha','poder_paranormal')),
 track text,
 element text check (element in ('Geral','Conhecimento','Energia','Morte','Sangue')),
 nex integer check (nex between 5 and 99),
 name text not null check (length(trim(name)) between 1 and 120),
 data jsonb not null check (jsonb_typeof(data) = 'object' and data->>'id' = id and data->>'nome' = name)
);
create index if not exists official_abilities_group_idx on public.official_abilities(family,group_name,track,element,nex);
alter table public.official_abilities enable row level security;
do $$begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='official_abilities' and policyname='official_abilities_read') then
 create policy official_abilities_read on public.official_abilities for select to authenticated using(private.account_ready());
end if;end$$;
revoke all on public.official_abilities from public,anon,authenticated;
grant select on public.official_abilities to authenticated,service_role;

create table if not exists public.official_nex_milestones (
 class_id text not null check (class_id in ('combatente','especialista','ocultista')),
 nex integer not null check (nex between 5 and 99),
 label text not null check (length(trim(label)) > 0),
 primary key(class_id,nex)
);
alter table public.official_nex_milestones enable row level security;
do $$begin if not exists(select 1 from pg_policies where schemaname='public' and tablename='official_nex_milestones' and policyname='official_nex_milestones_read') then
 create policy official_nex_milestones_read on public.official_nex_milestones for select to authenticated using(private.account_ready());
end if;end$$;
revoke all on public.official_nex_milestones from public,anon,authenticated;
grant select on public.official_nex_milestones to authenticated,service_role;

insert into public.official_abilities(id,family,group_name,track,element,nex,name,data) values
${abilityRows}
on conflict(id) do nothing;

insert into public.official_nex_milestones(class_id,nex,label) values
${stageRows}
on conflict(class_id,nex) do nothing;
commit;
`
await writeFile(new URL('supabase/migrations/20261118120000_official_abilities.sql', root), sql)
console.log(`Generated ${abilities.length} abilities and ${stages.length} milestones.`)
