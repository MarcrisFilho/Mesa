import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {QueryClientProvider} from '@tanstack/react-query'
import TestRenderer, {act} from 'react-test-renderer'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'
import {emptySheet} from '../src/domain/character-sheet.js'

test('a aba Itens consulta sob demanda e compartilha o catálogo fresco nas revisitas', async () => {
  const vite = await createServer({
    configFile: false,
    server: {middlewareMode: true, hmr: false},
    appType: 'custom',
    ssr: {noExternal: ['react-router-dom']},
    optimizeDeps: {noDiscovery: true, include: []},
    plugins: [
      react(),
      {
        name: 'mesa-catalog-fixture-links',
        enforce: 'pre',
        resolveId(id) {
          if (id === 'react-router-dom') return '\0mesa-catalog-fixture-links'
        },
        load(id) {
          if (id === '\0mesa-catalog-fixture-links') return "export const Link='a'"
        },
      },
    ],
  })
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  let renderer, cache
  try {
    const {default: ContentPanel} = await vite.ssrLoadModule('/src/components/character/ContentPanel.jsx')
    cache = await vite.ssrLoadModule('/src/lib/query-cache.js')
    cache.setQueryIdentity('catalog-fixture')
    const item = {
      id: 'fixture',
      name: 'Pistola de teste',
      section: 'Armas',
      subgroup: null,
      data: {
        id: 'fixture',
        nome: 'Pistola de teste',
        descricao_resumida: 'Descrição sintética',
        dano: '1d6',
        categoria: 'I',
        espacos: 1,
      },
    }
    const projections = []
    const client = {
      from(table) {
        const query = {
          select(fields) {
            if (table === 'official_items') projections.push(fields)
            return query
          },
          eq() {
            return query
          },
          is() {
            return query
          },
          order() {
            return query
          },
          abortSignal() {
            return query
          },
          then(resolve) {
            return Promise.resolve({data: table === 'official_items' ? [item] : [], error: null}).then(resolve)
          },
        }
        return query
      },
    }
    const sheet = emptySheet()
    function render(active) {
      return createElement(
        QueryClientProvider,
        {client: cache.queryClient},
        createElement(ContentPanel, {
          client,
          target: {character_id: 'fixture'},
          kind: 'inventory',
          active,
          sheet,
          rules: sheet.rules,
          editable: true,
        })
      )
    }
    const settle = () =>
      act(async () => {
        await new Promise(resolve => setTimeout(resolve, 5))
      })
    const textOf = node =>
      typeof node === 'string' ? node : (node.children ?? []).map(child => textOf(child)).join('')
    const press = async node => {
      await act(async () => node.props.onClick())
      await settle()
    }
    const button = label => renderer.root.findAllByType('button').find(node => textOf(node).trim() === label)
    const cards = () =>
      renderer.root.findAll(node => node.type === 'li' && String(node.props.className).includes('archive-card'))
    await act(async () => {
      renderer = TestRenderer.create(render(true))
    })
    // O catálogo só é consultado quando a janela de adicionar abre.
    assert.deepEqual(projections, [])
    await press(button('Adicionar'))
    assert.deepEqual(projections, ['id,section,subgroup,name,data'])
    assert.ok(renderer.root.findAllByType('strong').some(node => node.children[0] === item.name))
    const input = renderer.root.findByProps({'aria-label': 'Buscar item oficial'})
    await act(async () => input.props.onChange({target: {value: 'Pístola'}}))
    assert.equal(cards().length, 1)
    await press(renderer.root.findByProps({'aria-label': 'Fechar'}))
    assert.equal(cards().length, 0)
    await press(button('Adicionar'))
    assert.equal(projections.length, 1)
    await act(async () => renderer.update(render(false)))
    const queryKey = cache.cacheKey.catalog('catalog-fixture', 'official_items')
    await act(async () => cache.queryClient.invalidateQueries({queryKey, exact: true}))
    assert.equal(projections.length, 1)
    await act(async () => renderer.update(render(true)))
    await settle()
    assert.equal(projections.length, 2)
  } finally {
    if (renderer) await act(async () => renderer.unmount())
    cache?.setQueryIdentity('')
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous
    await vite.close()
  }
})
