import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  CAMPAIGN_IMPORT_MAX_ENTRIES,
  CAMPAIGN_KINDS,
  campaignEntrySummary,
  importablePlan,
  parseCampaignImport,
} from '../src/domain/campaign-import.js'
import {validateDocument} from '../src/domain/contracts.js'
import {adaptSheet} from '../src/domain/character-sheet.js'
import {defense, skillTotal} from '../src/domain/rules/character-calculations.js'
import {combatAttacks, findCombatAttack} from '../src/domain/rules/combat-attacks.js'
import {creatureDocument, validateCreature} from '../src/domain/rules/creature-sheet.js'
import {creatureProfile, draftFromCreature} from '../src/domain/rules/creature-profile.js'

const wrap = entries => JSON.stringify({format: 'mesa-campanha', version: 1, entries})
const one = entry => parseCampaignImport(wrap([entry])).entries[0]
const example = () => readFileSync(new URL('../public/docs/mesa-campanha-exemplo.json', import.meta.url), 'utf8')

test('O exemplo baixável pelo site importa inteiro, sem erros nem avisos, e cobre os três tipos', () => {
  const result = parseCampaignImport(example())
  assert.equal(result.error, '')
  for (const entry of result.entries) {
    assert.deepEqual(entry.errors, [], entry.name)
    assert.deepEqual(entry.warnings, [], entry.name)
    assert.ok(campaignEntrySummary(entry), entry.name)
  }
  assert.deepEqual([...new Set(result.entries.map(entry => entry.kind))].sort(), [...CAMPAIGN_KINDS].sort())
  const plan = importablePlan(result)
  assert.equal(plan.rows.length + plan.narratives.length, result.entries.length)
})

test('NPC com ficha vira uma ficha válida, com recursos, defesa, perícias e ataques', () => {
  const entries = parseCampaignImport(example()).entries
  const rui = entries.find(entry => entry.name === 'Agente Rui Tavares').row
  assert.equal(rui.kind, 'npc')
  assert.ok(validateDocument('sheet', rui.sheet_data))
  assert.equal(adaptSheet(rui.sheet_data).error, undefined)
  const sheet = rui.sheet_data
  assert.equal(sheet.identity.class.id, 'combatente')
  assert.equal(sheet.identity.nex, 40)
  assert.equal(sheet.resources.pv.max, 72)
  assert.equal(sheet.resources.pv.current, 72)
  assert.equal(defense(sheet).total, 19)
  const luta = sheet.skills.find(skill => skill.id === 'luta')
  assert.equal(skillTotal(sheet, luta).total, 10)
  const percepcao = sheet.skills.find(skill => skill.id === 'percepcao')
  assert.equal(skillTotal(sheet, percepcao).total, 7)
  const custom = sheet.combat.attacks.map(attack => findCombatAttack(sheet, [], attack.id))
  assert.deepEqual(
    custom.map(attack => [attack.name, attack.kind, attack.critical.threshold]),
    [
      ['Machado de incêndio', 'melee', 20],
      ['Pistola', 'ranged', 18],
    ]
  )
  assert.ok(combatAttacks(sheet, []).length >= 1)
  assert.match(sheet.identity.notes, /Ataque Especial/)

  const cultist = entries.find(entry => entry.name === 'Cultista Encapuzado').row.sheet_data
  assert.equal(cultist.identity.class, undefined)
  assert.equal(cultist.resources.pe.max, 6)
})

test('NPC com ficha: erros claros para classe, NEX, perícia e recursos', () => {
  assert.match(one({kind: 'npc_sheet', name: 'X', class: 'sobrevivente'}).errors.join(), /sobrevivente/)
  assert.ok(one({kind: 'npc_sheet', name: 'X', class: 'ocultista', nex: 12}).errors.some(e => e.startsWith('nex:')))
  assert.ok(
    one({kind: 'npc_sheet', name: 'X', class: 'ocultista', skills: {culinaria: 'trained'}}).errors[0].startsWith(
      'skills.culinaria'
    )
  )
  assert.ok(
    one({kind: 'npc_sheet', name: 'X', class: 'ocultista', skills: {luta: 'mestre'}}).errors[0].startsWith(
      'skills.luta.training'
    )
  )
  // Sem classe, os recursos precisam de valor.
  assert.ok(one({kind: 'npc_sheet', name: 'X'}).errors.some(e => e.startsWith('resources.pv')))
  assert.equal(one({kind: 'npc_sheet', name: 'X', class: 'especialista', skills: {luta: 'treinado'}}).ok, true)
})

test('Criatura vira o mesmo documento do assistente e pode ser editada nele', () => {
  const entries = parseCampaignImport(example()).entries
  const row = entries.find(entry => entry.name === 'Carniçal de Sangue').row
  assert.equal(row.kind, 'creature')
  const doc = creatureDocument(row)
  assert.equal(validateCreature(doc), true)
  assert.equal(doc.hp.max, 60)
  assert.equal(doc.hp.current, 60)
  assert.equal(doc.attacks[0].critical, '19/x2')
  assert.equal(doc.tests.Percepção.bonus, 5)
  assert.equal(doc.resistances['balístico'], 5)
  const profile = creatureProfile(row)
  assert.equal(profile.primaryElement, 'sangue')
  assert.equal(profile.powers[0].damage, '3d6')
  assert.deepEqual(profile.presence, {dt: 18, damage: '2d6', nexImmune: 30})
  // Reabre no assistente com os mesmos valores.
  const draft = draftFromCreature(doc, profile)
  assert.equal(draft.attacks[0].critMargin, 19)
  assert.equal(draft.extraSkills[0].name, 'Atletismo')
  assert.equal(draft.extraSkills[0].attribute, 'for')
})

test('Criatura: erros por campo', () => {
  const bad = one({
    kind: 'creature',
    name: 'Errada',
    size: 'Gigante',
    element: 'realidade',
    attributes: {sorte: 2},
    attacks: [{name: 'Mordida', damage: '2x6', damage_type: 'acido'}],
    resistances: {veneno: 5},
  })
  assert.equal(bad.ok, false)
  for (const path of [
    'size:',
    'element:',
    'attributes.sorte:',
    'attacks[0].damage:',
    'attacks[0].damage_type:',
    'resistances.veneno:',
  ])
    assert.ok(
      bad.errors.some(error => error.startsWith(path)),
      path
    )
  assert.ok(
    one({kind: 'creature', name: 'X', extra_skills: [{name: 'Dança'}]}).errors[0].startsWith(
      'extra_skills[0].attribute'
    )
  )
})

test('NPC sem ficha e erros de arquivo', () => {
  const npc = one({kind: 'npc sem ficha', name: 'Padeiro', description: 'Vende pão.'})
  assert.equal(npc.ok, true)
  assert.deepEqual(npc.narrative, {name: 'Padeiro', description: 'Vende pão.', notes: ''})
  assert.match(one({kind: 'npc', name: 'X', class: 'combatente'}).errors[0], /^class: campo desconhecido/)
  assert.match(one({kind: 'boss', name: 'X'}).errors[0], /^kind: tipo "boss"/)
  assert.match(
    parseCampaignImport(JSON.stringify({format: 'mesa-homebrew', version: 1, entries: []})).error,
    /mesa-campanha/
  )
  const many = Array.from({length: CAMPAIGN_IMPORT_MAX_ENTRIES + 1}, (_, i) => ({kind: 'npc', name: `N${i}`}))
  assert.match(parseCampaignImport(wrap(many)).error, /limite/)
  const duplicate = parseCampaignImport(wrap([{kind: 'npc', name: 'Padeiro'}]), {existing: ['padeiro']})
  assert.match(duplicate.entries[0].warnings[0], /já existe/)
})
