import assert from 'node:assert/strict'
import test from 'node:test'
import {officialWeaponGlyphs} from '../src/components/character/weapon-glyphs.js'
import {resolveWeaponIcon} from '../src/components/character/weapon-icon.js'
import {emptySheet} from '../src/domain/character-sheet.js'
import {combatAttacks, findCombatAttack} from '../src/domain/rules/combat-attacks.js'
import {officialItemSnapshot} from '../src/domain/rules/official-item.js'
import {seededCatalog} from './helpers/official-catalogs.mjs'

const seed = '20261117120000_official_items.sql'

test('cada arma inventariável e cada ataque alternativo do catálogo possuem desenho individual', async () => {
  const items = await seededCatalog(seed, 'official_items')
  const supplements = await seededCatalog(seed, 'official_item_supplements')
  const records = [
    ...items.filter(row => row.literals[1] === 'Armas'),
    ...supplements.filter(row => row.literals[1] === 'alternative_attack' && row.literals[2] === 'Armas'),
  ]
  const addOns = [
    'pistola_de_dardos',
    'pistola_sinalizadora',
    'taser',
    'coletora',
    'arcabuz_dos_moretti',
    'punhos_enraivecidos',
    'amarras_mortais',
  ]
  const covered = [...records, ...items.filter(row => addOns.includes(row.id))]
  assert.equal(covered.length, 42)
  assert.deepEqual(Object.keys(officialWeaponGlyphs).sort(), covered.map(row => row.id).sort())
  assert.equal(new Set(Object.values(officialWeaponGlyphs).map(glyph => glyph.d)).size, covered.length)
  for (const row of covered) {
    assert.equal(resolveWeaponIcon({name: row.data.nome.toUpperCase()}), row.id)
    assert.equal(resolveWeaponIcon({name: 'Peça personalizada'}, {origin: {id: `official-item:${row.id}`}}), row.id)
  }
})

test('o catálogo da arma-base prevalece sobre nomes e anexos da instância', async () => {
  const sheet = emptySheet(),
    record = (await seededCatalog(seed, 'official_items')).find(row => row.id === 'katana')
  const snapshot = officialItemSnapshot({...record, name: record.data.nome, section: 'Armas'}, sheet.rules)
  snapshot.name = 'Lâmina Carmesim'
  const instance = {
    id: 'katana-da-agente',
    data: {
      snapshot,
      equipped: true,
      quantity: 1,
      modifications: [{name: 'Pistola'}],
      curses: [{name: 'Espada'}],
    },
  }
  const [, attack] = combatAttacks(sheet, [instance])
  assert.equal(attack.name, 'Lâmina Carmesim')
  assert.equal(resolveWeaponIcon(attack, snapshot), 'katana')
  assert.equal(
    resolveWeaponIcon({...attack, name: 'Pistola'}, {...snapshot, origin: {id: 'official-item:punhal'}}),
    'katana'
  )
  const oldSnapshot = {mechanics: {extensions: snapshot.mechanics.extensions}}
  assert.equal(resolveWeaponIcon(attack, oldSnapshot), 'katana')
  assert.equal(resolveWeaponIcon(attack, {origin: {id: 'importacao:42', label: 'Katana'}}), 'katana')
  assert.equal(
    resolveWeaponIcon(
      {name: 'FUZÍL DE PRECISÃO (AMALDIÇOADO)'},
      {mechanics: {extensions: {catalog_json: 'registro inválido'}}}
    ),
    'fuzil_de_precisao'
  )
})

test('ataques personalizados usam a classificação existente e desarmado usa o punho', () => {
  const attack = {name: 'Modelo experimental', damage_type: 'Balístico'}
  for (const [type, icon] of [
    ['Arma de fogo curta', 'pistola'],
    ['Arma de fogo de duas mãos', 'fuzil_de_caca'],
    ['Arma de disparo', 'arco'],
    ['Arma pesada', 'armamento_pesado'],
    ['Corpo a corpo', 'arma_branca'],
    ['Ferramenta improvisada', 'improvisada'],
  ]) {
    assert.equal(resolveWeaponIcon(attack, {mechanics: {type}}), icon)
  }
  assert.equal(resolveWeaponIcon(attack, {mechanics: {properties: {catalog_subgroup: 'fogo_uma_mao'}}}), 'pistola')
  assert.equal(
    resolveWeaponIcon(attack, {mechanics: {extensions: {catalog_json: '{"grupo":"pesada"}'}}}),
    'armamento_pesado'
  )
  assert.equal(resolveWeaponIcon(attack), 'armamento')
  const sheet = emptySheet()
  sheet.combat.attacks = [{id: 'legado', name: 'Lâmina desconhecida'}]
  sheet.modules.attack_context_v1 = {legado: 'melee'}
  assert.equal(resolveWeaponIcon(findCombatAttack(sheet, [], 'legado')), 'arma_branca')
  assert.equal(resolveWeaponIcon(combatAttacks(sheet)[0]), 'desarmado')
  assert.equal(resolveWeaponIcon({name: 'ATAQUE DESARMADO'}), 'desarmado')
})
