import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  assertImportable,
  importableDocuments,
  IMPORT_MAX_ENTRIES,
  IMPORT_TYPES,
  parseHomebrewImport,
} from '../src/domain/homebrew-import.js'
import {validateDocument} from '../src/domain/contracts.js'
import {collectEffectSources} from '../src/domain/effects/sources.js'
import {emptySheet} from '../src/domain/character-sheet.js'
import {ritualVersions} from '../src/domain/rules/ritual-rolls.js'
import {homebrewWeaponEffects} from '../src/domain/rules/equipment-customization.js'

const wrap = entries => JSON.stringify({format: 'mesa-homebrew', version: 1, entries})
const one = entry => parseHomebrewImport(wrap([entry])).entries[0]
const instance = snapshot => ({
  schema_version: 1,
  snapshot,
  quantity: 1,
  equipped: true,
  state: {},
  modifications: [],
  curses: [],
  adjustments: [],
  notes: '',
})

test('O exemplo baixável pelo site importa inteiro, sem erros nem avisos', () => {
  const text = readFileSync(new URL('../public/docs/mesa-homebrew-exemplo.json', import.meta.url), 'utf8')
  const result = parseHomebrewImport(text)
  assert.equal(result.error, '')
  for (const entry of result.entries) {
    assert.deepEqual(entry.errors, [], entry.name)
    assert.deepEqual(entry.warnings, [], entry.name)
    assert.ok(validateDocument('creation', entry.document), entry.name)
    assert.ok(validateDocument('instance', instance(entry.document)), entry.name)
  }
  // O exemplo cobre todos os tipos aceitos.
  assert.deepEqual([...new Set(result.entries.map(entry => entry.type))].sort(), [...IMPORT_TYPES].sort())
  assert.equal(assertImportable(importableDocuments(result)).length, result.entries.length)
})

test('Erros de arquivo: JSON quebrado, formato errado, lista vazia e limite', () => {
  assert.match(parseHomebrewImport('{"format": ').error, /não é um JSON válido/)
  assert.match(parseHomebrewImport('').error, /vazio/)
  assert.match(parseHomebrewImport(JSON.stringify({format: 'outro', version: 1, entries: []})).error, /"format"/)
  assert.match(
    parseHomebrewImport(JSON.stringify({format: 'mesa-homebrew', version: 2, entries: []})).error,
    /"version"/
  )
  assert.match(parseHomebrewImport(wrap([])).error, /vazia/)
  const many = Array.from({length: IMPORT_MAX_ENTRIES + 1}, (_, i) => ({type: 'item', name: `Item ${i}`}))
  assert.match(parseHomebrewImport(wrap(many)).error, /limite/)
  // Lista simples (sem o envelope) também é aceita.
  assert.equal(parseHomebrewImport(JSON.stringify([{type: 'item', name: 'Corda'}])).entries[0].ok, true)
})

test('Cada entrada aponta o campo com problema e as outras continuam válidas', () => {
  const result = parseHomebrewImport(
    wrap([
      {type: 'item', name: 'Bom'},
      {type: 'espada', name: 'Tipo errado'},
      {type: 'weapon', name: 'Dano errado', damage: '2x6', category: 'V'},
      {type: 'ability', name: 'Efeito errado', effects: [{target: 'skil', key: 'luta', value: '2'}]},
      {type: 'item', name: 'Campo a mais', cor: 'azul'},
      {type: 'item'},
    ])
  )
  const [ok, type, weapon, effect, extra, unnamed] = result.entries
  assert.equal(ok.ok, true)
  assert.match(type.errors[0], /^type: tipo "espada" não existe/)
  assert.ok(weapon.errors.some(error => error.startsWith('damage:')))
  assert.ok(weapon.errors.some(error => error.startsWith('category:') && error.includes('"IV"')))
  assert.ok(effect.errors.some(error => error.startsWith('effects[0].target:')))
  assert.ok(effect.errors.some(error => error.startsWith('effects[0].value:') && error.includes('sem aspas')))
  assert.match(extra.errors[0], /^cor: campo desconhecido/)
  assert.match(unnamed.errors[0], /^name: campo obrigatório/)
  assert.equal(unnamed.name, 'Entrada 6')
  assert.equal(importableDocuments(result).length, 1)
})

test('Apelidos em português e chaves com acento viram as chaves da ficha', () => {
  const entry = one({
    type: 'Habilidade',
    name: 'Atleta',
    effects: [
      {target: 'attribute', key: 'Força', value: 1},
      {target: 'skill', key: 'Percepção', value: 2},
      {target: 'resource_max', key: 'SAN', value: 3},
    ],
  })
  assert.equal(entry.ok, true)
  assert.equal(entry.type, 'ability')
  assert.deepEqual(
    entry.document.effects.map(effect => `${effect.target.kind}:${effect.target.key}`),
    ['attribute:strength', 'skill:percepcao', 'resource_max:sanidade']
  )
  assert.equal(one({type: 'maldição', name: 'X'}).type, 'curse')
})

test('Chaves desconhecidas geram aviso, não erro', () => {
  const entry = one({type: 'ability', name: 'Perícia nova', effects: [{target: 'skill', key: 'culinaria', value: 2}]})
  assert.equal(entry.ok, true)
  assert.match(entry.warnings[0], /perícias básicas/)
  const duplicate = parseHomebrewImport(wrap([{type: 'item', name: 'Corda'}]), {existing: ['corda']})
  assert.match(duplicate.entries[0].warnings[0], /já existe/)
})

test('Efeitos do item entram na ficha; efeitos de ligar/desligar começam desligados', () => {
  const text = readFileSync(new URL('../public/docs/mesa-homebrew-exemplo.json', import.meta.url), 'utf8')
  const entries = parseHomebrewImport(text).entries
  const byName = name => entries.find(entry => entry.name === name).document
  const sources = collectEffectSources(emptySheet(), [
    {id: 'a', data: instance(byName('Reflexos Treinados'))},
    {id: 'b', data: instance(byName('Fúria Sanguinária'))},
  ])
  const reflex = sources.filter(source => source.instanceId.startsWith('a:'))
  const fury = sources.filter(source => source.instanceId.startsWith('b:'))
  assert.equal(reflex.length, 2)
  assert.ok(reflex.every(source => source.active))
  assert.equal(fury.length, 3)
  assert.ok(fury.every(source => !source.active))
})

test('Ritual: custo sugerido, rolagens e versões viram botões de dado', () => {
  const entry = one({
    type: 'ritual',
    name: 'Chamas',
    circle: 2,
    rolls: [{label: 'Dano', dice: '3d6'}],
    versions: [{version: 'discente', extra_pe: 3, roll: {dice: '5d6'}}, {description: 'Outra'}],
  })
  assert.equal(entry.ok, true)
  assert.equal(entry.document.mechanics.costs.pe, 3)
  assert.equal(entry.document.mechanics.variants[0].id, 'discente')
  assert.match(entry.document.mechanics.variants[1].id, /^variation_/)
  const versions = ritualVersions(null, entry.document)
  assert.deepEqual(
    versions[0].dice.map(die => die.label),
    ['3d6']
  )
  assert.deepEqual(
    versions[1].dice.map(die => die.label),
    ['5d6']
  )
})

test('Maldição e modificação: efeitos na arma usam as mesmas chaves do editor', () => {
  const curse = one({
    type: 'curse',
    name: 'Sedenta',
    weapon_effects: {extra_damage_dice: '1d6', extra_damage_type: 'Sangue', attack_bonus: 1, automatic: true},
  })
  assert.equal(curse.ok, true)
  const types = homebrewWeaponEffects(curse.document).map(effect => effect.type)
  assert.deepEqual(types.sort(), ['attack_bonus', 'damage_extra', 'set_automatic'])
  const mod = one({type: 'modification', name: 'Coronha', applies_to: ['equipment'], weapon_effects: {attack_bonus: 1}})
  assert.equal(mod.ok, true)
  assert.match(mod.warnings[0], /só funcionam em armas/)
  assert.ok(one({type: 'curse', name: 'X', weapon_effects: {dano: 2}}).errors[0].startsWith('weapon_effects.dano'))
})

test('Proteção e munição validam combinações', () => {
  assert.equal(one({type: 'equipment', name: 'Escudo', equipment_type: 'protecao', armor_type: 'shield'}).ok, true)
  assert.match(one({type: 'equipment', name: 'X', armor_type: 'heavy'}).errors[0], /protecao/)
  assert.match(one({type: 'item', name: 'X', ammunition_type: 'flechas'}).errors[0], /municao/)
})
