import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { validateDocument } from '../src/domain/contracts.js'
import { RULES } from '../src/domain/creations.js'
import { filterOfficialItems, officialItemCurrentStats, officialItemSnapshot, officialModificationAllowed, officialModificationSnapshot } from '../src/domain/rules/official-item.js'
import { collectEffectSources } from '../src/domain/effects/sources.js'

const read = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8')
const files = ['armas', 'municoes', 'protecoes', 'equipamentos_gerais', 'itens_paranormais', 'itens_amaldicoados']
const sources = await Promise.all(files.map(async name => JSON.parse(await read(`MESA_Catalogo_Itens_Com_Amaldicoados/${name}.json`))))
const records = sources.flatMap((file, index) => {
 const section = ['Armas', 'Munições', 'Proteções', 'Geral', 'Geral', 'Itens Amaldiçoados'][index]
 return [...(file.registros ?? []), ...(file.itens ?? []), ...(file.protecoes ?? []), ...(file.recargas_adicionais_descritivas ?? [])]
  .filter(item => item.item_independente !== false)
  .map(item => ({ id: item.id, name: item.nome, section, subgroup: section === 'Geral' ? index === 4 ? 'Paranormais' : ({ acessorios: 'Acessórios', explosivos: 'Explosivos', operacionais: 'Operacionais' })[item.subgrupo] : section === 'Itens Amaldiçoados' ? item.elemento : null, data: item }))
})

test('106 registros da fonte geram snapshots válidos e independentes, sem automação incerta', () => {
 assert.equal(records.length, 106)
 assert.equal(new Set(records.map(row => row.id)).size, 106)
 for (const row of records) {
  const snapshot = officialItemSnapshot(row, RULES)
  const instance = { schema_version: 1, snapshot, quantity: 1, equipped: false, state: {}, modifications: [], curses: [], adjustments: [], notes: '' }
  assert.equal(validateDocument('instance', instance), true, row.id)
  assert.deepEqual(JSON.parse(snapshot.mechanics.extensions.catalog_json), row.data)
  assert.equal(snapshot.effects.length, 0)
  assert.equal(collectEffectSources({ rules: RULES, identity: {}, attributes: {}, skills: [], effects: [], modules: {} }, [{ id: 'fixture', data: instance }]).length, 0)
 }
 assert.equal(filterOfficialItems(records, 'Geral', 'Paranormais').length, 6)
 assert.equal(filterOfficialItems(records, 'Itens Amaldiçoados', 'Sangue').length, 6)
 assert.deepEqual(Object.fromEntries(['Sangue', 'Morte', 'Conhecimento', 'Energia', 'Medo', 'Vários'].map(element => [element, filterOfficialItems(records, 'Itens Amaldiçoados', element).length])), { Sangue: 6, Morte: 6, Conhecimento: 5, Energia: 8, Medo: 1, Vários: 2 })
 assert.equal(records.find(row => row.id === 'jaqueta_de_verissimo').data.categoria, 'IV')
 assert.equal(records.find(row => row.id === 'selos_paranormais').data.categoria, 'variavel')
 assert.equal(filterOfficialItems(records, 'Armas', '', 'PÍSTOLA').some(row => row.id === 'pistola'), true)
 assert.equal(filterOfficialItems(records, 'Armas').some(row => row.id === 'coronhada'), false)
})

test('categorias, escolhas, modificações e slots preservam as regras fornecidas', () => {
 const selos = records.find(row => row.id === 'selos_paranormais').data
 assert.equal(officialItemCurrentStats(selos, [], { choice_circulo: '4' }).category, 'IV')
 assert.equal(officialItemCurrentStats(selos, [], { choice_circulo: '1' }).category, 'I')
 assert.equal(officialItemCurrentStats(selos).category, 'variavel')
 const protection = records.find(row => row.id === 'protecao_leve').data
 const mods = sources[2].modificacoes
 const discreet = mods.find(item => item.id === 'discreta')
 const reinforced = mods.find(item => item.id === 'reforcada')
 assert.equal(officialModificationAllowed(protection, discreet), true)
 assert.equal(officialModificationAllowed(protection, mods.find(item => item.id === 'antibombas')), false)
 const snapshot = officialModificationSnapshot({ section: 'Proteções', data: discreet }, RULES)
 assert.equal(validateDocument('creation', snapshot), true)
 assert.equal(officialItemCurrentStats(protection, [snapshot]).slots, 1)
 assert.equal(officialItemCurrentStats(protection, [snapshot]).category, 'II')
 assert.equal(officialModificationAllowed(protection, discreet, [snapshot]), false)
 assert.equal(officialModificationAllowed(protection, reinforced, [snapshot]), false)
 assert.equal(officialModificationAllowed(records.find(row => row.id === 'faca').data, discreet), false)
})

test('SQL local: seed idempotente e catálogo protegido por RLS', async () => {
 const db = new PGlite()
 try {
  await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema private;create function private.account_ready() returns boolean language sql stable as $$select true$$;grant usage on schema public,private to authenticated,anon;')
  const sql = await read('supabase/migrations/20261117120000_official_items.sql')
  await db.exec(sql)
  const items = (await db.query('select id,section,subgroup,name,category,slots,data from public.official_items')).rows
  assert.equal(items.length, 106)
  for (const row of items) assert.deepEqual(row.data, records.find(item => item.id === row.id)?.data)
  const kinds = (await db.query('select kind,count(*)::int as n from public.official_item_supplements group by kind')).rows
  assert.deepEqual(Object.fromEntries(kinds.map(row => [row.kind, row.n])), { modification: 8, alternative_attack: 1, pending: 1 })
  await db.exec(sql.slice(sql.indexOf('insert into public.official_items'), sql.lastIndexOf('commit;')))
  assert.equal((await db.query('select count(*)::int as n from public.official_items')).rows[0].n, 106)
  await db.exec('set role authenticated')
  assert.equal((await db.query('select count(*)::int as n from public.official_items')).rows[0].n, 106)
  await assert.rejects(db.query("update public.official_items set name='Alterado' where id='faca'"), /permission denied/i)
  await assert.rejects(db.query("insert into public.official_items(id,section,name,data) values('forjado','Geral','Forjado','{}')"), /permission denied/i)
  await db.exec('reset role;set role anon')
  await assert.rejects(db.query('select * from public.official_items'), /permission denied/i)
 } finally { await db.close() }
})
