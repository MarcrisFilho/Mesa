import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement, Fragment} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import TestRenderer, {act} from 'react-test-renderer'
import {createServer} from 'vite'

const storageFixture = 'mesa-test:storage'
const modalFixture = 'mesa-test:modal'
const vite = await createServer({
  server: {middlewareMode: true},
  appType: 'custom',
  optimizeDeps: {noDiscovery: true},
  envPrefix: 'MESA_TEST_',
  plugins: [
    {
      name: 'mesa-fixture-storage',
      enforce: 'pre',
      resolveId(id, importer) {
        if (id === '../UI' && /\/(TabletopSheetWindow|TabletopMasterPanel)\.jsx$/.test(importer ?? ''))
          return '\0' + modalFixture
        if (id === storageFixture || /(?:^|\/)lib\/supabase(?:\.js)?$/.test(id)) return '\0' + storageFixture
      },
      load(id) {
        if (id === '\0' + modalFixture) return 'export const Modal=()=>null, Spinner=()=>null'
        if (id !== '\0' + storageFixture) return
        return `
    export const calls=[]
    const signedUrl='data:image/png;base64,AQID'
    export const supabase={
     from(table){calls.push(['table',table]);throw new Error('Consulta inesperada')},
     storage:{from(bucket){
      if(bucket!=='mesa-images')throw new Error('Bucket inesperado')
      return {
       async info(path){
        calls.push(['info',path])
        return {data:{id:path,version:'1',size:3,contentType:'image/png'}}
       },
       async createSignedUrl(path){calls.push(['sign',path]);return {data:{signedUrl}}}
      }
     }}
    }
   `
      },
    },
  ],
})
const [{default: DiceGlyph}, {default: MyCharacterPanel}, {RollToast}] = await Promise.all([
  vite.ssrLoadModule('/src/components/character/DiceGlyph.jsx'),
  vite.ssrLoadModule('/src/components/tabletop/MyCharacterPanel.jsx'),
  vite.ssrLoadModule('/src/components/character/RollFeedback.jsx'),
])
const markup = (component, props) => renderToStaticMarkup(createElement(component, props))
const asset = '00000000-0000-4000-8000-000000000001'
const member = {link_id: 'character-1', name: 'Cauã Vilela'}
const props = {
  members: [member],
  tokens: [{id: 'token-1', campaign_character_id: member.link_id}],
  entities: [
    {
      id: member.link_id,
      sheet_data: {
        resources: {pv: {current: 10}},
        modules: {
          token_state_v1: {
            gallery: [
              {id: 'normal', name: 'Exploração', asset_id: asset},
              {id: 'ritual', name: 'Ritual', asset_id: asset},
            ],
            active_id: 'normal',
          },
        },
      },
    },
  ],
  scene: {status: 'active'},
  busy: false,
  onOpenSheet() {},
  onOpenTokens() {},
  onSelectToken() {},
  onRemoveToken() {},
  onAddToken() {},
  onChooseToken() {},
}

test('D20 facetado é o mesmo no seletor e no resultado confirmado', () => {
  const die = markup(DiceGlyph, {sides: 20, selected: true, value: 20})
  const toast = markup(RollToast, {notice: {roll: {result: {name: 'Luta', total: 20, dice: [], details: {}}}}})
  const facets = die.match(/class="dice-glyph-facets" d="([^"]+)"/)[1]
  assert.match(die, /class="dice-glyph-outline" d="M32 2 60 18 60 46 32 62 4 46 4 18Z"/)
  assert.match(facets, /M32 12 12 43 4 18/)
  assert.ok(facets.split(' M').length >= 7)
  assert.match(die, /class="dice-glyph is-selected"/)
  assert.match(die, /class="dice-glyph-value"[^>]*>20<\/text>/)
  assert.ok(toast.includes(`class="dice-glyph-facets" d="${facets}"`))
})

test('Meu personagem agrupa ações e variações; Caído fica separado', () => {
  const normal = markup(MyCharacterPanel, props)
  for (const label of ['Abrir ficha', 'Aparências', 'Selecionar token', 'Remover da cena', 'Exploração', 'Ritual'])
    assert.ok(normal.includes(label))
  assert.match(normal, /aria-pressed="true"[^>]*>Exploração/)
  const down = markup(MyCharacterPanel, {
    ...props,
    entities: [{...props.entities[0], sheet_data: {...props.entities[0].sheet_data, resources: {pv: {current: 0}}}}],
  })
  assert.match(down, /class="tt-my-down">Caído \/ Morrendo/)
  assert.doesNotMatch(down, /aria-pressed="true"[^>]*>Exploração/)
})

test('Painel do Mestre abre o personagem, lista metadados e alterna disponibilidade sem pedir mídia', async t => {
  const {default: TabletopMasterPanel} = await vite.ssrLoadModule('/src/components/tabletop/TabletopMasterPanel.jsx')
  const calls = [],
    opened = []
  let available = false,
    removed = 0
  const client = {
    async rpc(name, args) {
      let data = null
      if (name === 'list_tabletop_master_characters')
        data = [{id: 'fora-da-cena', name: 'William', player: 'Jogador da fixture'}]
      else if (name === 'list_tabletop_token_appearances')
        data = [
          {
            link_id: 'fora-da-cena',
            id: 'transformacao',
            name: 'Transformação paranormal',
            kind: 'variant',
            origin: 'master',
            available,
            active: false,
            editable: true,
          },
        ]
      else if (name === 'manage_character_token_variant') available = args.p_available
      else assert.fail('RPC alheia ao painel: ' + name)
      calls.push({name, bytes: data ? Buffer.byteLength(JSON.stringify(data)) : 0})
      return {data}
    },
    channel() {
      const channel = {
        on: () => channel,
        subscribe: callback => {
          queueMicrotask(() => callback('SUBSCRIBED'))
          return channel
        },
      }
      return channel
    },
    async removeChannel() {
      removed++
    },
    storage: {
      from() {
        assert.fail('Gerenciamento textual não deve acessar Storage.')
      },
    },
    functions: {
      invoke() {
        assert.fail('Gerenciamento textual não deve invocar Edge.')
      },
    },
  }
  const previousWindow = globalThis.window,
    previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.window = {addEventListener() {}, removeEventListener() {}}
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  let render
  try {
    await act(async () => {
      render = TestRenderer.create(
        createElement(TabletopMasterPanel, {
          client,
          user: 'mestre',
          campaign: 'mesa',
          tokens: [],
          entities: [{id: 'fora-da-cena', name: 'William', kind: 'player_character', sheet_data: {}}],
          npcs: [],
          team: [],
          teamPortraits: {},
          selection: 'character:fora-da-cena',
          detail: 'tokens',
          onOpenSheet: id => opened.push(id),
        })
      )
    })
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 200))
    })
    assert.equal(render.root.findAllByType('img').length, 0)
    assert.deepEqual(
      calls.map(call => call.name),
      ['list_tabletop_master_characters', 'list_tabletop_token_appearances']
    )
    const locate = () => render.root.findByProps({role: 'switch'})
    assert.equal(locate().props.checked, false)
    await act(async () => {
      locate().props.onChange({target: {checked: true}})
    })
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 100))
    })
    assert.equal(locate().props.checked, true)
    assert.equal(render.root.findAllByType('img').length, 0)
    assert.deepEqual(
      calls.map(call => call.name),
      [
        'list_tabletop_master_characters',
        'list_tabletop_token_appearances',
        'manage_character_token_variant',
        'list_tabletop_token_appearances',
      ]
    )
    assert.ok(calls.every(call => call.bytes < 250))
    t.diagnostic(JSON.stringify({responses: calls, images: 0, signedUrls: 0, prefetch: 0}))
    await act(async () => {
      render.root
        .findAllByType('button')
        .find(button => Array.isArray(button.props.children) && button.props.children.includes('Abrir ficha'))
        .props.onClick()
    })
    assert.deepEqual(opened, ['fora-da-cena'])
  } finally {
    if (render)
      await act(async () => {
        render.unmount()
      })
    globalThis.window = previousWindow
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
  }
  assert.equal(removed, 1)
})

test('lista de cenas pede só a capa e mudanças mecânicas ou de ocultação reutilizam o mapa aberto', async () => {
  const [{TabletopWorld}, {SceneList}, {AuthContext}, cache, {calls}] = await Promise.all([
    vite.ssrLoadModule('/src/components/tabletop/TabletopWorld.jsx'),
    vite.ssrLoadModule('/src/components/tabletop/SceneCards.jsx'),
    vite.ssrLoadModule('/src/context/AuthContext'),
    vite.ssrLoadModule('/src/lib/private-image-cache'),
    vite.ssrLoadModule(storageFixture),
  ])
  const live = {id: 'active', name: 'Em jogo', status: 'active', width: 1600, height: 900, map_asset_id: 'map-live'}
  const inactive = {
    id: 'prepared',
    name: 'Preparada',
    status: 'prepared',
    map_asset_id: 'map-prepared',
    cover_asset_id: 'cover-prepared',
  }
  const map = {id: live.map_asset_id, object_path: 'fixture/active.png'}
  const unused = {id: inactive.map_asset_id, object_path: 'fixture/prepared.png'}
  const cover = {id: inactive.cover_asset_id, object_path: 'fixture/cover.webp', thumbnail_data: 'UklGRg=='}
  const auth = {user: {id: 'fixture-master'}, account: {active: true, role: 'master'}}
  const handlers = {current: {}}
  const world = {current: null}
  const render = (hp, fog) =>
    createElement(
      AuthContext.Provider,
      {value: auth},
      createElement(
        Fragment,
        null,
        createElement('output', null, hp),
        createElement(SceneList, {
          scenes: [live, inactive],
          sceneId: live.id,
          assets: {[map.id]: map, [unused.id]: unused, [cover.id]: cover},
          campaignId: 'fixture',
        }),
        createElement(TabletopWorld, {
          scene: {...live},
          mapAsset: map,
          camera: {x: 0, y: 0, zoom: 1},
          fit: 1,
          mediaScope: 'campaign:fixture:scene:active',
          handlers,
          world,
          fog,
          tokenItems: [
            {
              token: {
                id: 'npc',
                display_name: 'NPC',
                name_visible: true,
                visibility: 'campaign',
                visual_state: 'normal',
              },
              x: 0.2,
              y: 0.2,
              size: 1,
              tokenBase: 30,
            },
          ],
        })
      )
    )
  const previousAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  cache.setPrivateImageScope(auth.user.id)
  let renderer
  try {
    await act(async () => {
      renderer = TestRenderer.create(render(20))
    })
    await act(async () => {
      await new Promise(resolve => setImmediate(resolve))
    })
    const images = renderer.root.findAllByType('img')
    const initialMap = images.find(image => image.props.className === 'tt-map')?.props.src
    assert.ok(
      initialMap?.startsWith('blob:'),
      JSON.stringify({calls, images: images.length, downloads: cache.privateImageMemoryStats().downloads})
    )
    assert.ok(images.some(image => image.props.src?.startsWith('data:image/webp;base64,')))
    const initialCalls = [...calls]
    assert.deepEqual(
      initialCalls.filter(([action]) => action === 'sign'),
      [['sign', map.object_path]]
    )
    assert.ok(initialCalls.every(([action, path]) => action !== 'table' && path === map.object_path))
    const downloads = cache.privateImageMemoryStats().downloads
    assert.equal(downloads, 1)
    for (const hp of [19, 18, 17])
      await act(async () => {
        renderer.update(render(hp))
      })
    const area = {x: 0, y: 0, width: 0.6, height: 0.6, hidden: true}
    const fog = {areas: {room: area}, loaded: true}
    const layered = markup(TabletopWorld, {
      scene: {...live, map_asset_id: null},
      camera: {x: 0, y: 0, zoom: 1},
      handlers,
      world,
      fog,
      tokenItems: [
        {
          token: {id: 'npc', display_name: 'NPC', name_visible: true, visual_state: 'normal'},
          x: 0.2,
          y: 0.2,
          tokenBase: 30,
        },
      ],
    })
    assert.match(layered, /tt-fog-mask/)
    assert.doesNotMatch(layered, /class="tt-token"/)
    assert.doesNotMatch(layered, /tt-fog-editor/)
    await act(async () => {
      renderer.update(render(17, fog))
    })
    assert.equal(renderer.root.findAllByProps({'aria-label': 'NPC'}).length, 0)
    await act(async () => {
      renderer.update(render(17, {...fog, areas: {room: {...area, hidden: false}}}))
    })
    assert.ok(renderer.root.findAllByProps({'aria-label': 'NPC'}).length > 0)
    assert.deepEqual(calls, initialCalls)
    assert.equal(cache.privateImageMemoryStats().downloads, downloads)
    assert.equal(
      renderer.root.findAllByType('img').find(image => image.props.className === 'tt-map')?.props.src,
      initialMap
    )
  } finally {
    if (renderer)
      await act(async () => {
        renderer.unmount()
      })
    cache.setPrivateImageScope('')
    globalThis.IS_REACT_ACT_ENVIRONMENT = previousAct
  }
})

test('prévia do arraste escreve uma vez no fim, e cancelar não escreve', async () => {
  const {default: TabletopFog} = await vite.ssrLoadModule('/src/components/tabletop/TabletopFog.jsx')
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const writes = [],
    props = {
      areas: {},
      master: true,
      mode: 'draw',
      revision: 3,
      onSelect() {},
      onSave(...args) {
        writes.push(args)
      },
    }
  const currentTarget = {
    getBoundingClientRect: () => ({left: 20, top: 30, width: 200, height: 100}),
    setPointerCapture() {},
  }
  const event = (type, clientX, clientY) => ({
    type,
    clientX,
    clientY,
    currentTarget,
    target: {dataset: {}},
    button: 0,
    isPrimary: true,
    pointerId: 1,
    stopPropagation() {},
    preventDefault() {},
  })
  let renderer
  try {
    await act(async () => {
      renderer = TestRenderer.create(createElement(TabletopFog, props))
    })
    const editor = renderer.root.findByProps({'aria-label': 'Editor de ocultação'})
    await act(async () => {
      editor.props.onPointerDown(event('pointerdown', 40, 50))
    })
    for (const x of [60, 70, 80])
      await act(async () => {
        editor.props.onPointerMove(event('pointermove', x, 80))
      })
    assert.equal(writes.length, 0)
    assert.ok(renderer.root.findAll(node => node.props.className === 'tt-fog-outline').length)
    await act(async () => {
      editor.props.onPointerUp(event('pointerup', 80, 80))
    })
    assert.deepEqual(
      writes.map(([, area, revision]) => [area, revision]),
      [[{x: 0.1, y: 0.2, width: 0.2, height: 0.3, hidden: true}, 3]]
    )
    await act(async () => {
      editor.props.onPointerDown(event('pointerdown', 40, 50))
      editor.props.onPointerCancel(event('pointercancel', 80, 80))
    })
    assert.equal(writes.length, 1)
  } finally {
    if (renderer)
      await act(async () => {
        renderer.unmount()
      })
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous
  }
})

test('voltar da ficha flutuante, fechar pelo botão ou dispensar o modal não pede confirmação', async () => {
  const {default: TabletopSheetWindow} = await vite.ssrLoadModule('/src/components/tabletop/TabletopSheetWindow.jsx')
  let closed = 0
  const modal = TabletopSheetWindow({characterId: 'npc', campaignId: 'campaign', onClose: () => closed++})
  const [bar, body] = modal.props.children.props.children
  modal.props.onClose()
  bar.props.children[1].props.onClick()
  body.props.children.props.children.props.onClose()
  assert.equal(closed, 3)
})

test.after(async () => {
  const {queryClient} = await vite.ssrLoadModule('/src/lib/query-cache.js')
  queryClient.clear()
  await vite.close()
})
