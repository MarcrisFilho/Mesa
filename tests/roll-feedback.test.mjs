import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'

const vite = await createServer({server: {middlewareMode: true}, appType: 'custom', optimizeDeps: {noDiscovery: true}})
const {RollToast, RollDetail, rollDismissDelay} = await vite.ssrLoadModule('/src/components/character/RollFeedback.jsx')
const markup = (component, props) => renderToStaticMarkup(createElement(component, props))

test('perícia confirmada mostra apenas o resultado compacto e detalhes por clique', () => {
  const roll = {
    id: 'skill',
    created_at: '2026-11-11T12:00:00Z',
    result: {
      type: 'skill',
      name: 'Luta',
      total: 25,
      dice: [{sides: 20, value: 20, selected: true}],
      expression: [{kind: 'dice', count: 1, sides: 20, sign: 1}],
      selection: 'highest',
      numbers: [],
      bonus: 5,
      details: {skill: 'luta', training: 5, skillBase: 0, manual: 0, penalty: 0, resolution: {applied: []}},
    },
  }
  const toast = markup(RollToast, {notice: {roll}, affinity: 'sangue'})
  assert.match(toast, /mesa-roll-layer[^>]*data-affinity="sangue"/)
  assert.match(toast, /mesa-roll-summary[^>]*aria-expanded="false"/)
  assert.match(toast, /class="dice-glyph-value"[^>]*>25<\/text>/)
  assert.match(toast, /class="dice-glyph-facets"/)
  assert.match(toast, /Luta/)
  assert.doesNotMatch(toast, /Treinamento|mesa-roll-expanded/)
  const expanded = markup(RollDetail, {roll, expanded: true})
  assert.match(expanded, /Treinamento/)
  assert.match(expanded, /bônus 5 = <strong>25/)
})

test('ataque confirmado exibe ataque e dano juntos, com crítico e dados descartados no detalhe', () => {
  const roll = {
    id: 'attack',
    created_at: '2026-11-11T12:00:00Z',
    result: {
      type: 'attack_action',
      name: 'Katana',
      total: 30,
      dice: [
        {sides: 20, value: 20, selected: true},
        {sides: 20, value: 4, selected: false},
      ],
      expression: [{kind: 'dice', count: 2, sides: 20, sign: 1}],
      selection: 'highest',
      numbers: [],
      bonus: 10,
      details: {
        critical: {natural: 20, threshold: 19, multiplier: 2, automaticCritical: true},
        damageRoll: {
          type: 'damage',
          name: 'Dano: Katana',
          total: 46,
          dice: [11, 10, 10, 11].map(value => ({sides: 12, value, selected: true})),
          expression: [
            {kind: 'dice', count: 4, sides: 12, sign: 1},
            {kind: 'number', value: 4},
          ],
          selection: 'all',
          numbers: [4],
          bonus: 0,
          details: {resolution: {applied: []}, critical: {multiplier: 2}},
        },
      },
    },
  }
  const toast = markup(RollToast, {notice: {roll}})
  assert.match(toast, /ATAQUE <b>30/)
  assert.match(toast, /DANO <b>46/)
  assert.match(toast, /CRÍTICO · ×2/)
  assert.equal((toast.match(/class="mesa-roll-card(?: |")/g) ?? []).length, 1)
  const detail = markup(RollDetail, {roll, expanded: true})
  assert.match(detail, /Dados de ataque/)
  assert.match(detail, /Dados de dano/)
  assert.match(detail, /descartado/)
  assert.match(detail, /margem 19/)
  assert.match(detail, /<h4>Ataque<\/h4>/)
  assert.match(detail, /<h4>Dano<\/h4>/)
})

test('pendente e erro não inventam valores', () => {
  const pending = markup(RollToast, {notice: {pending: true, name: 'Katana', type: 'attack'}})
  assert.match(pending, /Rolando Katana/)
  assert.doesNotMatch(pending, /class="dice-glyph-value"|DANO <b>/)
  const error = markup(RollToast, {notice: {error: 'Rolagem não confirmada.'}})
  assert.match(error, /Rolagem não confirmada/)
  assert.doesNotMatch(error, /class="dice-glyph-value"/)
})

test('prazo de dez segundos preserva o tempo decorrido e popup usa camada fixa', async () => {
  assert.equal(rollDismissDelay(1000, 1000), 10000)
  assert.equal(rollDismissDelay(1000, 7000), 4000)
  assert.equal(rollDismissDelay(1000, 12000), 0)
  // Compara sem espaços para não depender da formatação do código.
  const compact = text => text.replace(/\s+/g, '')
  const css = compact(await readFile(new URL('../src/components/character/roll-feedback.css', import.meta.url), 'utf8'))
  const component = compact(
    await readFile(new URL('../src/components/character/RollFeedback.jsx', import.meta.url), 'utf8')
  )
  assert.match(css, /\.mesa-roll-layer\{[^}]*position:fixed;inset:0;z-index:2000;pointer-events:none/)
  assert.match(css, /\.mesa-roll-card\{[^}]*right:max\(16px,env\(safe-area-inset-right\)\);bottom:/)
  assert.match(css, /prefers-reduced-motion:reduce/)
  assert.match(
    component,
    /createPortal\(content,document\.querySelector\('dialog\.tt-sheet-modal\[open\]'\)\?\?document\.body\)/
  )
})

test.after(async () => {
  await vite.close()
})
