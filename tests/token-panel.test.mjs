import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import TestRenderer, {act} from 'react-test-renderer'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const link = id(10)
const stubs = {
  'AuthContext.jsx': `export const useAuth=()=>({user:{id:'${id(1)}'}})`,
  'PrivateImage.jsx': 'export default ({alt})=>alt',
  'ScopedCharacterTokenImage.jsx': 'export default ({alt})=>alt',
  'ImageUploadEditor.jsx': `import {createElement} from 'react'
export default ({label,disabled,onConfirm})=>createElement('button',{'data-upload':true,disabled,onConfirm},label)`,
}

// Renderiza a aba com um cliente falso que registra cada RPC. Nada sai da máquina.
async function withTab(props, rows, run) {
  const vite = await createServer({
    configFile: false,
    server: {middlewareMode: true, hmr: false},
    appType: 'custom',
    optimizeDeps: {noDiscovery: true, include: []},
    plugins: [
      react(),
      {
        name: 'mesa-token-stubs',
        enforce: 'pre',
        resolveId: source => {
          const name = source.split('/').pop()
          return stubs[name] ? '\0stub:' + name + '.js' : undefined
        },
        load: source => (source.startsWith('\0stub:') ? stubs[source.slice(6, -3)] : undefined),
      },
    ],
  })
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT,
    previousWindow = globalThis.window
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.window = {addEventListener() {}, removeEventListener() {}, confirm: () => true}
  const calls = [],
    settings = [],
    channel = {on: () => channel, subscribe: () => channel}
  const client = {
    channel: () => channel,
    removeChannel: async () => {},
    functions: {invoke: async () => ({data: null})},
    storage: {from: () => ({upload: async () => ({error: null})})},
    from: () => {
      const query = {select: () => query, in: async () => ({data: []}), then: done => done({data: []})}
      return query
    },
    rpc: async (name, args) => {
      if (name === 'list_character_token_variants') return {data: rows}
      calls.push([name, args])
      return {data: name === 'reserve_character_token_variant' ? id(77) : true}
    },
  }
  let renderer
  try {
    const {default: Tab} = await vite.ssrLoadModule('/src/components/character/CharacterTokenTab.jsx')
    await act(async () => {
      renderer = TestRenderer.create(
        createElement(Tab, {
          client,
          user: id(1),
          link,
          character: null,
          canAct: true,
          canEdit: true,
          allowNew: false,
          target: {character_id: id(2)},
          mediaScope: 'campaign:x',
          onSetting: async (...args) => settings.push(args),
          ...props,
        })
      )
    })
    await act(async () => new Promise(done => setTimeout(done, 260)))
    const root = renderer.root
    const text = node => (typeof node === 'string' ? node : node.children.map(text).join(''))
    const cards = () => root.findAll(node => node.type === 'article')
    const card = name => cards().find(node => text(node).includes(name))
    const button = (scope, label) => scope.find(node => node.type === 'button' && text(node).trim() === label)
    const switches = (scope = root) => scope.findAll(node => node.type === 'input' && node.props.role === 'switch')
    await run({root, text, cards, card, button, switches, calls, settings})
  } finally {
    await act(async () => renderer?.unmount())
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous
    globalThis.window = previousWindow
    await vite.close()
  }
}

const sheet = {
  modules: {
    token_state_v1: {
      gallery: [
        {id: 'normal', name: 'Normal', asset_id: id(20)},
        {id: 'civil', name: 'Token Civil', asset_id: id(21)},
      ],
      default_id: 'normal',
      active_id: 'civil',
      down_asset_id: id(22),
    },
  },
}
const legacy = (key, extra) => ({link_id: link, legacy_key: key, kind: key, origin: 'sheet', available: true, ...extra})
const rows = [
  legacy('base'),
  legacy('gallery:civil', {active: true}),
  legacy('down'),
  {link_id: link, id: id(50), kind: 'variant', name: 'Ronca Morros', available: false, editable: true, active: false},
]
const selected = rows.map(row => ({...row, active: row.kind === 'variant', available: true}))

test('adicionar token vem antes de todos os cards e não existe mais a lista "Tokens da campanha"', () =>
  withTab({sheet, master: true}, rows, async ({root, text, cards}) => {
    const order = root.findAll(node => node.type === 'article' || node.props['data-upload'])
    assert.equal(text(order[0]).trim(), 'Adicionar token')
    assert.equal(root.findAll(node => node.props['data-upload'] && text(node).trim() === 'Adicionar token').length, 1)
    assert.doesNotMatch(text(root), /Tokens da campanha/)
    assert.equal(cards().length, 4)
  }))

test('o mestre tem a chave de escondido em todos os cards e ela grava no token certo', () =>
  withTab({sheet, master: true}, rows, async ({cards, card, switches, calls}) => {
    for (const node of cards()) assert.equal(switches(node).length, 1)
    assert.equal(switches(card('Token Civil'))[0].props.checked, true)
    assert.equal(switches(card('Ronca Morros'))[0].props.checked, false)
    await act(async () => switches(card('Token Civil'))[0].props.onChange({target: {checked: false}}))
    await act(async () => switches(card('Caído'))[0].props.onChange({target: {checked: false}}))
    await act(async () => switches(card('Ronca Morros'))[0].props.onChange({target: {checked: true}}))
    assert.deepEqual(
      calls.map(([name, args]) => [name, args.p_key ?? args.p_variant, args.p_available]),
      [
        ['set_character_legacy_token_availability', 'gallery:civil', false],
        ['set_character_legacy_token_availability', 'down', false],
        ['manage_character_token_variant', id(50), true],
      ]
    )
  }))

test('o jogador não vê a chave nem os tokens escondidos', () => {
  const visible = rows.filter(row => row.available && row.legacy_key !== 'base')
  return withTab({sheet, master: false, allowNew: true}, visible, async ({text, root, switches}) => {
    assert.equal(switches().length, 0)
    assert.doesNotMatch(text(root), /Ronca Morros|Escondido|Normal/)
  })
})

test('usar um token da ficha tira de uso o token de campanha selecionado', () =>
  withTab({sheet, master: true}, selected, async ({text, root, card, button, calls, settings}) => {
    assert.match(text(root), /Em usoRonca Morros/)
    assert.equal(button(card('Ronca Morros'), 'Usar').props.disabled, true)
    await act(async () => button(card('Token Civil'), 'Usar').props.onClick())
    assert.deepEqual(settings, [], 'civil já era o ativo da ficha')
    assert.equal(calls[0][1].p_action, 'reset')
    await act(async () => button(card('Normal'), 'Usar').props.onClick())
    assert.deepEqual(settings, [['active_id', 'normal']])
  }))

test('o token novo do mestre vai para a campanha, escondido, e não para a ficha do jogador', async () => {
  const type = async root => {
    const field = root.find(node => node.type === 'input' && node.props['aria-label'] === 'Nome do novo token')
    await act(async () => field.props.onChange({target: {value: ' Monstro '}}))
  }
  const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], {
    type: 'image/png',
  })
  await withTab({sheet, master: true}, rows, async ({root, text, calls, settings}) => {
    await type(root)
    const add = root.find(node => node.props['data-upload'] && text(node).trim() === 'Adicionar token')
    await act(async () => add.props.onConfirm({blob}))
    assert.deepEqual(calls[0], ['reserve_character_token_variant', {p_link: link, p_variant: null, p_name: 'Monstro'}])
    assert.deepEqual(settings, [])
    assert.match(text(root), /começa escondido/)
  })
})
