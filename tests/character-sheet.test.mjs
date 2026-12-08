import test from 'node:test'
import assert from 'node:assert/strict'
import {adaptSheet, restoreLegacy, emptySheet, prepareSheetSave, basicSkills} from '../src/domain/character-sheet.js'
import {
  calculateResource,
  materializeResources,
  changeCurrent,
  effectiveAttribute,
  attributeBreakdown,
  parseNumber,
  progressionSteps,
  skillTotal,
  defense,
} from '../src/domain/rules/character-calculations.js'
import {validateDocument} from '../src/domain/contracts.js'
import {createCharacterRepository, RevisionConflict} from '../src/lib/character-repository.js'
import {validateImageFile, uploadPortrait, removePortrait, MAX_IMAGE_BYTES} from '../src/lib/portrait-storage.js'
function sheetFor(classId = 'combatente', nex = 5) {
  const sheet = emptySheet()
  sheet.identity = {class: {id: classId, version: 'manual-1', label: classId}, nex}
  sheet.attributes = {
    vigor: {base: 2, modifiers: []},
    presence: {base: 3, modifiers: []},
    agility: {base: 1, modifiers: []},
  }
  sheet.modules.mesa_editor_v1 = {resource_rules: 'community-base-2026-11', progression_mode: 'nex'}
  for (const key of ['pv', 'pe', 'sanidade']) {
    sheet.resources[key] = {current: 1, max: null}
    sheet.modules[`resource_${key}`] = {mode: 'automatic', adjustment: 0}
  }
  return sheet
}
// Expected values are explicit examples of the named community reference, not official certification.
for (const [classId, initial, evolved] of [
  ['combatente', [22, 5, 12], [34, 15, 18]],
  ['especialista', [18, 6, 16], [28, 18, 24]],
  ['ocultista', [14, 7, 20], [22, 21, 30]],
]) {
  test(`${classId}: initial resource arithmetic`, () =>
    assert.deepEqual(
      ['pv', 'pe', 'sanidade'].map(k => calculateResource(sheetFor(classId), k).effective),
      initial
    ))
  test(`${classId}: resource arithmetic after two advances`, () =>
    assert.deepEqual(
      ['pv', 'pe', 'sanidade'].map(k => calculateResource(sheetFor(classId, 15), k).effective),
      evolved
    ))
}
test('Vigor, Presença, class and NEX recalculate explicit components', () => {
  const s = sheetFor('combatente', 15)
  s.attributes.vigor.base = 4
  s.attributes.presence.base = 5
  assert.equal(calculateResource(s, 'pv').effective, 40)
  assert.equal(calculateResource(s, 'pe').effective, 21)
  s.identity.class.id = 'ocultista'
  assert.equal(calculateResource(s, 'pv').effective, 28)
  s.identity.nex = 20
  assert.equal(calculateResource(s, 'pv').effective, 34)
  const c = calculateResource(s, 'pv')
  assert.equal(c.initial + c.growth + c.attribute + c.adjustment, c.effective)
})
test('Unverified progression/modes cannot silently use the base resource formula', () => {
  const s = sheetFor()
  s.modules.mesa_editor_v1.progression_mode = 'level'
  s.modules.mesa_editor_v1.level = 7
  assert.equal(progressionSteps(s), 7)
  assert.equal(calculateResource(s, 'pv').effective, null)
  s.identity.nex = 50
  assert.equal(progressionSteps(s), 7)
  s.modules.resource_pv = {mode: 'custom', initial: 10, gain: 2, attribute: 'vigor', attribute_per_step: false}
  assert.equal(calculateResource(s, 'pv').effective, 24)
  for (const nex of [0, 99, 100, 7]) assert.equal(calculateResource(sheetFor('combatente', nex), 'pv').effective, null)
})
test('Recalculating maxima never heals; adjustments remain stable across saves', () => {
  let s = sheetFor()
  s.resources.pv.current = 9
  s.modules.resource_pv.adjustment = 5
  s = materializeResources(s)
  assert.equal(s.resources.pv.max, 27)
  assert.equal(s.resources.pv.current, 9)
  s.identity.nex = 15
  s = materializeResources(s)
  assert.equal(s.resources.pv.max, 39)
  assert.equal(s.resources.pv.current, 9)
  assert.equal(s.modules.resource_pv.adjustment, 5)
  const manual = emptySheet()
  manual.resources.pv = {current: 8, max: 10}
  manual.modules.resource_pv = {mode: 'manual', adjustment: 3}
  assert.equal(materializeResources(materializeResources(manual)).resources.pv.max, 13)
})
test('Lower maxima preserve current by default; clamp is explicit and never increases current', () => {
  const s = sheetFor()
  s.resources.pv.current = 50
  assert.equal(materializeResources(s).resources.pv.current, 50)
  s.modules.resource_pv.limit_current = true
  assert.equal(materializeResources(s).resources.pv.current, 22)
  s.resources.pv.current = 4
  assert.equal(materializeResources(s).resources.pv.current, 4)
})
test('Resource operations reject non-finite input and support explicit negative exceptions', () => {
  const s = sheetFor()
  s.resources.pv.current = 5
  assert.equal(changeCurrent(s, 'pv', -9).resources.pv.current, 0)
  s.modules.resource_pv.allow_negative = true
  assert.equal(changeCurrent(s, 'pv', -9).resources.pv.current, -4)
  for (const invalid of [NaN, Infinity, -Infinity, '3']) assert.throws(() => changeCurrent(s, 'pv', invalid))
  for (const invalid of ['Infinity', 'abc', ' ', Infinity]) assert.throws(() => parseNumber(invalid))
  assert.equal(parseNumber(''), null)
  assert.equal(parseNumber('2'), 2)
})
test('Legacy conversion preserves unknown fields and recognized resources including Unicode boundaries', () => {
  const legacy = {
    unknown: {text: 'á🎲'.repeat(900)},
    resources: {pv: {current: 7, max: 19, extra: 'keep'}},
    inventory: [{custom: true}],
    other: 123,
  }
  const original = structuredClone(legacy),
    adapted = adaptSheet(legacy)
  assert.deepEqual(restoreLegacy(adapted.sheet), original)
  assert.deepEqual(legacy, original)
  assert.equal(adapted.sheet.resources.pv.current, 7)
  assert.equal(adapted.sheet.resources.pv.max, 19)
  assert.equal(validateDocument('sheet', adapted.sheet), true)
  assert.equal(adaptSheet({schema_version: 900}).sheet, null)
})
test('Save preserves structured effects and requires the progression command for NEX', () => {
  const s = sheetFor()
  s.extensions.custom = 'original'
  s.annotations = ['keep']
  s.modules.custom = {note: 'keep'}
  const row = {name: 'Antes', concept: 'Conceito', sheet_data: s},
    draft = structuredClone(row)
  draft.name = 'Depois'
  const saved = prepareSheetSave(draft, row)
  assert.deepEqual(saved.sheet_data.extensions, s.extensions)
  assert.deepEqual(saved.sheet_data.modules.custom, s.modules.custom)
  assert.equal(saved.sheet_data.progression.length, 0)
  draft.sheet_data.identity.nex = 10
  assert.throws(() => prepareSheetSave(draft, row), /Evoluir personagem/)
  draft.sheet_data.modules.mesa_editor_v1.portrait_asset_id = 'asset'
  draft.sheet_data.identity.nex = 5
  assert.equal(prepareSheetSave(draft, row).sheet_data.progression.length, 0)
})
test('Official skill labels can be added without overwriting training or duplicating entries', () => {
  const skills = basicSkills()
  assert.equal(skills.length, 28)
  skills[0].bonus = 8
  skills[0].training = 'expert'
  assert.deepEqual(basicSkills(skills), skills)
  const s = emptySheet()
  s.modules.mesa_editor_v1 = {skill_rules: 'community-training-2026-11'}
  assert.equal(skillTotal(s, {...skills[0], penalty: 2}).total, 21)
  s.attributes.agility = {base: 2, modifiers: []}
  s.modules.attribute_adjustments = {agility: 1}
  s.modules.combat_config = {automatic_defense: true, defense_adjustment: 4}
  assert.equal(effectiveAttribute(s, 'agility'), 3)
  assert.equal(defense(s).total, 17)
})
test('Roda usa valor efetivo e conserva base, ajuste e fonte do efeito separados', () => {
  const s = emptySheet()
  s.attributes.agility = {base: 2, modifiers: []}
  s.modules.attribute_adjustments = {agility: 1}
  s.effects = [
    {
      schema_version: 1,
      id: 'agility_bonus',
      source: {id: 'manual', version: '1', label: 'Efeito de teste'},
      target: {kind: 'attribute', key: 'agility'},
      operation: 'add',
      value: 2,
      bonus_type: 'manual',
      trigger: 'always',
      duration: {unit: 'until_removed'},
      conditions: [],
      priority: 0,
      stacking: 'stack',
      active: true,
    },
  ]
  const details = attributeBreakdown(s, 'agility')
  assert.equal(details.base, 2)
  assert.equal(details.adjustment, 1)
  assert.equal(details.effective, 5)
  assert.equal(details.applied[0].sourceName, 'Efeito de teste')
  assert.equal(effectiveAttribute(s, 'agility'), 5)
  assert.equal(effectiveAttribute(s, 'agility', [], false), 3)
  assert.equal(s.attributes.agility.base, 2)
})

function fakeClient() {
  const state = {row: {id: 'fixture', revision: 1, name: 'Original'}, fail: false, calls: []}
  return {
    state,
    from(table) {
      let op = 'select',
        payload,
        filters = []
      const q = {
        select() {
          return q
        },
        eq(k, v) {
          filters.push([k, v])
          return q
        },
        update(p) {
          op = 'update'
          payload = p
          return q
        },
        delete() {
          op = 'delete'
          return q
        },
        async maybeSingle() {
          state.calls.push({table, op, payload, filters})
          if (state.fail) throw new Error('Network fixture failure')
          if (!filters.every(([k, v]) => state.row?.[k] === v)) return {data: null, error: null}
          if (op === 'update') state.row = {...state.row, ...payload, revision: state.row.revision + 1}
          const data = structuredClone(state.row)
          if (op === 'delete') state.row = null
          return {data, error: null}
        },
        single() {
          return q.maybeSingle()
        },
      }
      return q
    },
  }
}
test('Repository uses revision, rejects stale edits and reopens confirmed persisted state', async () => {
  const client = fakeClient(),
    repo = createCharacterRepository(client),
    first = await repo.load('characters', 'fixture')
  const saved = await repo.save('characters', first, {name: 'Novo'})
  assert.equal(saved.revision, 2)
  await assert.rejects(repo.save('characters', first, {name: 'Antigo'}), RevisionConflict)
  assert.equal((await repo.load('characters', 'fixture')).name, 'Novo')
  assert.ok(client.state.calls.some(c => c.filters.some(([k, v]) => k === 'revision' && v === 1)))
})
test('Network failure leaves draft untouched and does not report a successful save', async () => {
  const client = fakeClient(),
    repo = createCharacterRepository(client),
    draft = {name: 'Não perder'}
  client.state.fail = true
  await assert.rejects(repo.save('characters', {id: 'fixture', revision: 1}, draft), /Network/)
  assert.deepEqual(draft, {name: 'Não perder'})
  assert.equal(client.state.row.name, 'Original')
})
test('Portrait input validates signature, MIME and conservative size limit', () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  assert.doesNotThrow(() => validateImageFile({type: 'image/png', size: 100}, bytes))
  assert.throws(() => validateImageFile({type: 'image/png', size: MAX_IMAGE_BYTES + 1}, bytes))
  assert.throws(() => validateImageFile({type: 'image/svg+xml', size: 100}, bytes))
  assert.throws(() => validateImageFile({type: 'image/png', size: 100}, new Uint8Array(12)))
})
test('Upload respects authorization errors and never uploads before an authorized reservation', async () => {
  let uploaded = false
  const client = {
    from: () => ({insert: () => ({select: () => ({single: async () => ({error: new Error('RLS denied')})})})}),
    storage: {
      from: () => ({
        upload: async () => {
          uploaded = true
        },
      }),
    },
  }
  await assert.rejects(
    uploadPortrait(
      client,
      {character_id: 'fixture'},
      new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])], {type: 'image/png'})
    ),
    /RLS denied/
  )
  assert.equal(uploaded, false)
})
test('Portrait deletion never removes metadata if Storage removal fails', async () => {
  let touched = false
  const client = {
    from: () => {
      touched = true
    },
    storage: {from: () => ({remove: async () => ({error: new Error('No permission')})})},
  }
  await assert.rejects(removePortrait(client, {id: 'fixture', object_path: 'fixture/path.png'}), /No permission/)
  assert.equal(touched, false)
})

test('Explicitly clearing a manual maximum does not restore the previous value', () => {
  const s = emptySheet()
  s.resources.pv = {current: 8, max: 20}
  s.modules.resource_pv = {mode: 'manual', manual_base: null}
  assert.equal(materializeResources(s).resources.pv.max, null)
  assert.equal(materializeResources(s).resources.pv.current, 8)
})
