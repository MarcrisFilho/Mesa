import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('tema da ficha fica só no chunk da ficha, depois do sheet-redesign', () => {
  const roll = read('src/components/character/RollFeedback.jsx')
  assert.doesNotMatch(roll, /brand\/screens\/sheet\.css/)
  assert.match(roll, /roll-feedback\.css'\s*\nimport '..\/..\/brand\/screens\/roll\.css'/)
  const sheet = read('src/components/character/CharacterSheet.jsx')
  assert.ok(sheet.indexOf('sheet-redesign.css') < sheet.indexOf('brand/screens/sheet.css'))
})

test('cartão crítico ainda sai com a animação de saída', () => {
  assert.match(read('src/brand/screens/roll.css'), /\.mesa-roll-card\.is-critical\.is-leaving\s*\{[^}]*mesa-roll-exit/)
})

test('cada CSS de tela da marca é importado por um só módulo, depois do CSS da tela', () => {
  const pairs = [
    ['src/pages/CreationsPage.jsx', 'CreationsPage.css', 'brand/screens/creations.css'],
    ['src/components/creatures/CreatureSheet.jsx', 'creature-sheet.css', 'brand/screens/creature.css'],
    ['src/pages/CampaignPage.jsx', 'campaign-center.css', 'brand/screens/campaign.css'],
    ['src/pages/TabletopPage.jsx', "tabletop.css'", 'brand/screens/tabletop.css'],
  ]
  for (const [file, own, brand] of pairs) {
    const src = read(file)
    assert.ok(src.indexOf(own) > -1 && src.indexOf(own) < src.indexOf(brand), file)
  }
  const creature = read('src/components/creatures/CreatureSheet.jsx')
  assert.doesNotMatch(creature, /brand\/screens\/creations\.css/)
})
