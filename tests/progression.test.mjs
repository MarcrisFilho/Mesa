import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VALID_NEX,
  isValidNex,
  getNextNex,
  getPreviousNex,
  getNexIndex,
  getNexProgression,
  nexPath,
  previewNexProgression,
} from '../src/domain/rules/progression.js'
import {emptySheet, prepareSheetSave} from '../src/domain/character-sheet.js'
import {calculateResource} from '../src/domain/rules/character-calculations.js'
import {createProgressionHandler} from '../supabase/functions/character-progression/handler.js'
import {progressionMilestones} from '../src/domain/rules/progression-milestones.js'

function sheet() {
  const s = emptySheet()
  s.identity.nex = 5
  s.resources = {pv: {current: 18, max: 30}, pe: {current: 4, max: 10}, sanidade: {current: 9, max: 20}}
  s.modules = {
    mesa_editor_v1: {progression_mode: 'nex'},
    resource_pv: {mode: 'manual', manual_base: 30},
    resource_pe: {mode: 'manual', manual_base: 10},
    resource_sanidade: {mode: 'manual', manual_base: 20},
  }
  return s
}
test('NEX padrão tem exatamente vinte marcos e 95 → 99 → limite', () => {
  assert.equal(VALID_NEX.length, 20)
  assert.deepEqual(getNexProgression(), [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 99])
  for (const [i, value] of VALID_NEX.entries()) {
    assert.equal(isValidNex(value), true)
    assert.equal(getNexIndex(value), i)
  }
  for (const value of [0, 12, 37, 96, 97, 98, 100, NaN]) assert.equal(isValidNex(value), false)
  assert.equal(getNextNex(5), 10)
  assert.equal(getNextNex(90), 95)
  assert.equal(getNextNex(95), 99)
  assert.equal(getNextNex(99), null)
  assert.equal(getPreviousNex(99), 95)
})
test('trajetos processam cada estágio sem saltar 99', () => {
  assert.deepEqual(nexPath(5, 25), [10, 15, 20, 25])
  assert.deepEqual(nexPath(90, 99), [95, 99])
  assert.deepEqual(nexPath(99, 90), [95, 90])
  assert.throws(() => nexPath(95, 100), /sequência/)
})
test('prévia não altera ficha nem cura PV, PE ou SAN', () => {
  const s = sheet(),
    before = structuredClone(s),
    preview = previewNexProgression(s, 10)
  assert.equal(preview.sheet.identity.nex, 10)
  assert.deepEqual(s, before)
  for (const key of ['pv', 'pe', 'sanidade']) {
    assert.equal(preview.sheet.resources[key].current, s.resources[key].current)
    assert.equal(preview.resources[key].before, preview.resources[key].after)
    assert.equal(preview.resources[key].gain, 0)
  }
})
test('ganho do máximo soma ao atual sem restaurar os pontos já perdidos', () => {
  const s = sheet()
  s.resources.pv = {current: 44, max: 60}
  s.modules.resource_pv = {mode: 'custom', initial: 60, gain: 10}
  s.resources.pe = {current: 10, max: 10}
  s.modules.resource_pe = {mode: 'custom', initial: 10, gain: 3}
  s.resources.sanidade = {current: 0, max: 20}
  s.modules.resource_sanidade = {mode: 'custom', initial: 20, gain: 5}
  const result = previewNexProgression(s, 10)
  assert.deepEqual(
    ['pv', 'pe', 'sanidade'].map(key => [
      result.sheet.resources[key].current,
      result.resources[key].after,
      result.resources[key].gain,
    ]),
    [
      [54, 70, 10],
      [13, 13, 3],
      [5, 25, 5],
    ]
  )
  assert.deepEqual(
    ['pv', 'pe', 'sanidade'].map(key => result.resources[key].before - s.resources[key].current),
    [16, 0, 20]
  )
  assert.throws(() => previewNexProgression(result.sheet, 10), /outro estágio/)
  const again = previewNexProgression(result.sheet, 15)
  assert.equal(again.sheet.resources.pv.current, 64)
  assert.equal(again.resources.pv.after, 80)
})
test('ganhos negativos e máximos ausentes respeitam limites sem ganho fictício', () => {
  const s = sheet()
  s.resources.pv = {current: 7, max: 20}
  s.modules.resource_pv = {mode: 'custom', initial: 20, gain: -5}
  s.resources.pe = {current: 2, max: 20}
  s.modules.resource_pe = {mode: 'custom', initial: 20, gain: -5}
  s.resources.sanidade = {current: 4, max: null}
  s.modules.resource_sanidade = {mode: 'manual', manual_base: null}
  const result = previewNexProgression(s, 10)
  assert.equal(result.sheet.resources.pv.current, 2)
  assert.equal(result.sheet.resources.pe.current, 0)
  assert.equal(result.resources.sanidade.gain, 0)
  assert.equal(result.sheet.resources.sanidade.current, 4)
})
test('99 calcula o marco de 95 antes de preservar máximos, sem duplicar ajuste', () => {
  const s = sheet()
  s.identity.nex = 5
  s.modules.resource_pv = {mode: 'automatic', adjustment: 4}
  s.modules.mesa_editor_v1.resource_rules = 'community-base-2026-11'
  s.identity.class = {id: 'combatente', version: '1'}
  s.attributes.vigor = {base: 2, modifiers: []}
  s.resources.pv.max = 26
  const preview = previewNexProgression(s, 99)
  assert.equal(preview.requiresManualAt99, true)
  assert.equal(preview.sheet.modules.resource_pv.mode, 'manual')
  assert.equal(preview.sheet.resources.pv.current, 126)
  assert.deepEqual(preview.path.slice(-2), [95, 99])
  assert.equal(preview.sheet.modules.resource_pv.manual_base, 130)
  assert.equal(calculateResource(preview.sheet, 'pv').effective, 134)
  const at95 = structuredClone(preview.sheet)
  at95.identity.nex = 95
  assert.equal(previewNexProgression(at95, 99).resources.pv.gain, 0)
})
test('ficha legada inválida não é normalizada e salvar não altera NEX diretamente', () => {
  const s = sheet()
  s.identity.nex = 37
  assert.throws(() => previewNexProgression(s, 40), /sequência/)
  const row = {name: 'A', concept: '', sheet_data: sheet()},
    draft = structuredClone(row)
  draft.sheet_data.identity.nex = 10
  assert.throws(() => prepareSheetSave(draft, row), /Evoluir personagem/)
})
test('endpoint recusa NEX 100 e pedido com benefícios forjados', async () => {
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: crypto.randomUUID()}}})},
    from: () => ({
      select: () => ({eq: () => ({single: async () => ({data: {active: true, must_change_password: false}})})}),
    }),
  }
  const handle = createProgressionHandler({admin, allowedOrigins: ['https://mesa.test']})
  const call = body =>
    handle(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
        body: JSON.stringify({
          command_id: crypto.randomUUID(),
          character_id: crypto.randomUUID(),
          target_nex: body.target_nex,
          ...body,
        }),
      })
    )
  assert.equal((await call({target_nex: 100})).status, 400)
  assert.equal((await call({target_nex: 10, benefits: ['forged']})).status, 400)
})
test('payload de um clique em 5 → 10 passa no contrato local da Edge Function', async () => {
  const actor = crypto.randomUUID(),
    character = crypto.randomUUID(),
    command = crypto.randomUUID()
  const initial = sheet()
  initial.identity.class = {id: 'combatente', label: 'Combatente', version: '1'}
  const row = {id: character, owner_id: actor, campaign_id: null, revision: 1, name: 'Agente', sheet_data: initial}
  const trail = {
    id: 'combatente_trilha_teste',
    name: 'Habilidade',
    family: 'combatente',
    group_name: 'trilha',
    track: 'Teste',
    nex: 10,
    data: {efeito: 'Manual.'},
  }
  const finalTrail = {...trail, id: 'combatente_trilha_final', name: 'Final', nex: 99}
  let rpcArgs
  const query = table => ({
    select() {
      return this
    },
    eq() {
      return this
    },
    single: async () => ({
      data: table === 'managed_accounts' ? {active: true, must_change_password: false, role: 'player'} : row,
    }),
    maybeSingle: async () => ({
      data:
        table === 'official_nex_milestones' ? {class_id: 'combatente', nex: 10, label: 'Habilidade de trilha'} : null,
    }),
    then(resolve) {
      resolve({
        data:
          table === 'official_abilities'
            ? [trail, finalTrail]
            : table === 'progression_events' && row.sheet_data.identity.nex === 95
              ? [{snapshot: {ability_selection: {kind: 'trail', nex: 10, trail: 'Teste', trail_id: trail.id}}}]
              : [],
        error: null,
      })
    },
  })
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: query,
    rpc: async (name, args) => {
      assert.equal(name, 'confirm_nex_progression_v2')
      rpcArgs = args
      return {data: {id: crypto.randomUUID()}}
    },
  }
  const handle = createProgressionHandler({admin, allowedOrigins: ['https://mesa.test']})
  const body = {
    command_id: command,
    character_id: character,
    target_nex: getNextNex(5),
    confirm_manual_99: false,
    choices: {ability: {kind: 'trail', id: trail.id}, rituals: []},
  }
  const response = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify(body),
    })
  )
  assert.equal(response.status, 200, await response.text())
  assert.equal(rpcArgs.p_before, 5)
  assert.equal(rpcArgs.p_after, 10)
  assert.deepEqual(rpcArgs.p_path, [10])
  assert.equal(rpcArgs.p_sheet.resources.pv.current, 18)
  assert.equal(rpcArgs.p_sheet.resources.pe.current, 4)
  assert.equal(rpcArgs.p_sheet.resources.sanidade.current, 9)
  const malformed = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({...body, command_id: 'not-a-uuid'}),
    })
  )
  assert.equal(malformed.status, 400)
  row.sheet_data = structuredClone(initial)
  row.sheet_data.resources.pv = {current: 44, max: 60}
  row.sheet_data.modules.resource_pv = {mode: 'custom', initial: 60, gain: 10}
  const gained = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({...body, command_id: crypto.randomUUID()}),
    })
  )
  assert.equal(gained.status, 200)
  assert.equal(rpcArgs.p_sheet.resources.pv.current, 54)
  assert.equal(rpcArgs.p_sheet.resources.pv.max, 70)
  assert.equal(rpcArgs.p_sheet.progression.at(-1).resource_changes.pv, 10)
  row.sheet_data = structuredClone(initial)
  row.sheet_data.identity.nex = 95
  row.sheet_data.identity.path = {id: trail.id, label: 'Teste', version: '1'}
  const final = await handle(
    new Request('https://mesa.test', {
      method: 'POST',
      headers: {authorization: 'Bearer token', origin: 'https://mesa.test'},
      body: JSON.stringify({
        ...body,
        command_id: crypto.randomUUID(),
        target_nex: 99,
        confirm_manual_99: true,
        choices: {rituals: []},
      }),
    })
  )
  assert.equal(final.status, 200)
  assert.equal(rpcArgs.p_after, 99)
  assert.deepEqual(rpcArgs.p_path, [99])
})
test('avanços unitários alcançam 99% sem chegar a 100% e tabelas têm vinte marcos', () => {
  let current = sheet()
  for (let index = 1; index < VALID_NEX.length; index++) {
    const next = getNextNex(current.identity.nex)
    const advanced = previewNexProgression(current, next)
    assert.deepEqual(advanced.path, [next])
    for (const key of ['pv', 'pe', 'sanidade'])
      assert.equal(advanced.sheet.resources[key].current, current.resources[key].current)
    current = advanced.sheet
  }
  assert.equal(current.identity.nex, 99)
  assert.equal(getNextNex(99), null)
  for (const classId of ['combatente', 'especialista', 'ocultista']) {
    const stages = progressionMilestones(classId)
    assert.deepEqual(
      stages.map(stage => stage.nex),
      VALID_NEX
    )
    assert.ok(stages.every(stage => stage.label.length > 0))
  }
})

test('Edge Function nega evolução de ficha alheia e de campanha por jogador', async () => {
  const actor = crypto.randomUUID(),
    owner = crypto.randomUUID(),
    character = crypto.randomUUID(),
    campaign = crypto.randomUUID()
  const base = sheet()
  base.identity.class = {id: 'combatente', label: 'Combatente', version: '1'}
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
            : table === 'campaigns'
              ? {owner_id: owner}
              : {id: character, owner_id: owner, campaign_id: campaign, revision: 1, sheet_data: base},
      }),
    }),
  }
  const handle = createProgressionHandler({admin})
  const call = body =>
    handle(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer token'},
        body: JSON.stringify({command_id: crypto.randomUUID(), target_nex: 10, choices: {}, ...body}),
      })
    )
  assert.equal((await call({character_id: character})).status, 403)
  assert.equal((await call({campaign_character_id: character})).status, 403)
})
