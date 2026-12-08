import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {abilitySelectionStage, applyOfficialAbilitySelection} from '../src/domain/rules/official-ability.js'
import {createProgressionHandler} from '../supabase/functions/character-progression/handler.js'
import {seededCatalog} from './helpers/official-catalogs.mjs'
import {progressionMilestones} from '../src/domain/rules/progression-milestones.js'

const read = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8')
const rows = (await seededCatalog('20261118120000_official_abilities.sql', 'official_abilities')).map(
  ({literals, data}) => ({
    id: literals[0],
    family: data.classe ?? 'paranormal',
    group_name: data.grupo ?? 'poder_paranormal',
    track: data.trilha ?? null,
    element: data.elemento ?? null,
    nex: data.nex ?? null,
    name: data.nome,
    data,
  })
)
const milestones = Object.fromEntries(
  ['combatente', 'especialista', 'ocultista'].map(name => [name, progressionMilestones(name)])
)
const makeSheet = (nex = 5) => {
  const sheet = emptySheet()
  sheet.identity.class = {id: 'combatente', version: '1', label: 'Combatente'}
  sheet.identity.nex = nex
  sheet.resources = {pv: {current: 20, max: 30}, pe: {current: 5, max: 10}, sanidade: {current: 14, max: 20}}
  sheet.modules = {
    mesa_editor_v1: {progression_mode: 'nex'},
    resource_pv: {mode: 'manual', manual_base: 30},
    resource_pe: {mode: 'manual', manual_base: 10},
    resource_sanidade: {mode: 'custom', initial: 20, gain: 5},
  }
  return sheet
}
const select = (sheet, target, selection, events = []) =>
  applyOfficialAbilitySelection({sheet, preview: previewNexProgression(sheet, target), selection, rows, events})
const event = result => ({snapshot: {ability_selection: result.selection}})

test('132 IDs e 60 marcos correspondem ao seed SQL; trilhas e elementos são separados', () => {
  assert.equal(rows.length, 132)
  assert.equal(new Set(rows.map(row => row.id)).size, 132)
  assert.deepEqual(
    Object.values(milestones).map(stages => stages.length),
    [20, 20, 20]
  )
  assert.equal(rows.filter(row => row.family === 'paranormal').length, 22)
  assert.deepEqual(
    Object.fromEntries(
      ['Geral', 'Conhecimento', 'Energia', 'Morte', 'Sangue'].map(element => [
        element,
        rows.filter(row => row.element === element).length,
      ])
    ),
    {Geral: 2, Conhecimento: 5, Energia: 5, Morte: 5, Sangue: 5}
  )
  assert.equal(abilitySelectionStage('combatente', 10), 'trail')
  assert.equal(abilitySelectionStage('combatente', 15), 'power')
  assert.equal(abilitySelectionStage('combatente', 50), 'affinity')
})

test('trilha e poder paranormal exigem seleção válida, pré-requisitos e não se repetem indevidamente', () => {
  const sheet = makeSheet()
  assert.throws(() => select(sheet, 10, {kind: 'trail', id: 'especialista_trilha_mira_de_elite'}), /Trilha inválida/)
  const trail = select(sheet, 10, {kind: 'trail', id: 'combatente_trilha_a_favorita'})
  assert.equal(trail.sheet.identity.path.label, 'Aniquilador')
  assert.throws(
    () => select(makeSheet(10), 15, {kind: 'power', id: 'combatente_poder_armamento_pesado'}, [event(trail)]),
    /Pré-requisitos/
  )
  assert.throws(
    () =>
      select(
        makeSheet(10),
        15,
        {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_morte_surto_temporal'},
        [event(trail)]
      ),
    /outros 2 poderes/
  )
  assert.throws(
    () =>
      select(
        makeSheet(10),
        15,
        {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_geral_aprender_ritual'},
        [event(trail)]
      ),
    /catálogo e limite de rituais/
  )
  const first = select(
    makeSheet(10),
    15,
    {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_sangue_sangue_ferro'},
    [event(trail)]
  )
  assert.equal(first.selection.paranormal_element, 'Sangue')
  assert.throws(
    () =>
      select(
        makeSheet(25),
        30,
        {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_sangue_sangue_ferro'},
        [event(trail), event(first)]
      ),
    /já adquirido/
  )
  const second = select(
    makeSheet(25),
    30,
    {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_sangue_sangue_vivo'},
    [event(trail), event(first)]
  )
  assert.equal(second.selection.paranormal_element, 'Sangue')
  assert.throws(
    () =>
      select(
        makeSheet(25),
        30,
        {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_geral_resistir_elemento'},
        [event(first)]
      ),
    /Escolha um elemento/
  )
})

test('Transcender retira só o ganho deste avanço de SAN e Afinidade não ativa cedo', () => {
  const sheet = makeSheet(10)
  sheet.resources.sanidade = {current: 19, max: 25}
  const first = select(sheet, 15, {
    kind: 'power',
    id: 'combatente_poder_transcender',
    paranormal_id: 'paranormal_sangue_sangue_ferro',
  })
  assert.equal(first.sheet.resources.sanidade.current, 19)
  assert.equal(first.sheet.resources.sanidade.max, 25)
  assert.equal(first.sheet.modules.resource_sanidade.adjustment, -5)
  const later = previewNexProgression(first.sheet, 20)
  assert.equal(later.resources.sanidade.gain, 5)
  assert.equal(later.sheet.resources.sanidade.current, 24)
  assert.equal(later.sheet.resources.sanidade.max, 30)
  assert.equal(first.selection.affinity_developed, undefined)
  const at50 = select(makeSheet(45), 50, {kind: 'affinity', element: 'Sangue'}, [event(first)])
  assert.equal(at50.sheet.identity.affinity, undefined)
  assert.equal(at50.selection.affinity_developed, undefined)
  assert.throws(
    () =>
      select(
        makeSheet(55),
        60,
        {
          kind: 'power',
          id: 'combatente_poder_transcender',
          paranormal_id: 'paranormal_sangue_sangue_ferro',
          affinity: true,
        },
        [event(first), event(at50)]
      ),
    /Afinidade indisponível/
  )
  const developed = select(
    makeSheet(55),
    60,
    {kind: 'power', id: 'combatente_poder_transcender', paranormal_id: 'paranormal_energia_afortunado'},
    [event(first), event(at50)]
  )
  assert.equal(developed.selection.affinity_developed, true)
  assert.equal(developed.sheet.identity.affinity, 'sangue')
  const enhanced = select(
    makeSheet(70),
    75,
    {
      kind: 'power',
      id: 'combatente_poder_transcender',
      paranormal_id: 'paranormal_sangue_sangue_ferro',
      affinity: true,
    },
    [event(first), event(at50), event(developed)]
  )
  assert.equal(enhanced.selection.affinity_power, true)
  assert.equal(enhanced.sheet.effects.length, 0)
  const onlySame = {
    snapshot: {ability_selection: {paranormal_id: 'paranormal_sangue_sangue_vivo', paranormal_element: 'Sangue'}},
  }
  assert.throws(
    () =>
      select(
        makeSheet(70),
        75,
        {
          kind: 'power',
          id: 'combatente_poder_transcender',
          paranormal_id: 'paranormal_sangue_sangue_vivo',
          affinity: true,
        },
        [onlySame, event(at50), event(developed)]
      ),
    /outros 1 poderes/
  )
})

test('Edge Function confirma escolha no mesmo evento da evolução', async () => {
  const actor = crypto.randomUUID(),
    character = crypto.randomUUID(),
    sheet = makeSheet()
  let rpcArgs
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => ({
      select() {
        return this
      },
      eq() {
        return this
      },
      single: async () => ({
        data:
          table === 'managed_accounts'
            ? {active: true, must_change_password: false, role: 'player'}
            : {id: character, owner_id: actor, revision: 1, sheet_data: sheet},
      }),
      maybeSingle: async () => ({
        data:
          table === 'official_nex_milestones' ? {class_id: 'combatente', nex: 10, label: 'Habilidade de trilha'} : null,
      }),
      then(resolve) {
        return resolve({data: table === 'official_abilities' ? rows : []})
      },
    }),
    rpc: async (_, args) => {
      rpcArgs = args
      return {data: {id: crypto.randomUUID()}}
    },
  }
  const handler = createProgressionHandler({admin, allowedOrigins: ['https://mesa.test']})
  const response = await handler(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({
        command_id: crypto.randomUUID(),
        character_id: character,
        target_nex: 10,
        choices: {ability: {kind: 'trail', id: 'combatente_trilha_a_favorita'}},
      }),
    })
  )
  assert.equal(response.status, 200)
  assert.equal(rpcArgs.p_sheet.identity.path.label, 'Aniquilador')
  assert.equal(rpcArgs.p_snapshot.ability_selection.trail, 'Aniquilador')
  assert.equal(rpcArgs.p_sheet.progression.at(-1).choices[0].id, 'combatente_trilha_a_favorita')
})

test('SQL local é idempotente e protegido contra escrita autenticada', async () => {
  const db = new PGlite()
  try {
    await db.exec(
      'create role anon;create role authenticated;create role service_role bypassrls;create schema private;create function private.account_ready() returns boolean language sql stable as $$select true$$;grant usage on schema public,private to authenticated,anon;'
    )
    const sql = await read('supabase/migrations/20261118120000_official_abilities.sql')
    await db.exec(sql)
    assert.equal((await db.query('select count(*)::int n from public.official_abilities')).rows[0].n, 132)
    assert.equal((await db.query('select count(*)::int n from public.official_nex_milestones')).rows[0].n, 60)
    await db.exec(sql)
    assert.equal((await db.query('select count(*)::int n from public.official_abilities')).rows[0].n, 132)
    await db.exec('set role authenticated')
    assert.equal((await db.query('select count(*)::int n from public.official_abilities')).rows[0].n, 132)
    await assert.rejects(
      db.query("update public.official_abilities set name='Forjado' where id='combatente_classe_ataque_especial'"),
      /permission denied/i
    )
    await db.exec('reset role;set role anon')
    await assert.rejects(db.query('select * from public.official_abilities'), /permission denied/i)
  } finally {
    await db.close()
  }
})
