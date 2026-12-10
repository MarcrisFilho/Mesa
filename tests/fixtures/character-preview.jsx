// Explicit local UI fixture. Not imported by the app and never connects to Supabase.
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter} from 'react-router-dom'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import CharacterCreator from '../../src/components/character/CharacterCreator'
import CharacterSheet from '../../src/components/character/CharacterSheet'
import {Modal} from '../../src/components/UI.jsx'
import {AuthContext} from '../../src/context/AuthContext'
import {emptySheet, basicSkills} from '../../src/domain/character-sheet'
import {ritualRollEffect} from '../../src/domain/creations'
import '../../src/brand/fonts.css'
import '../../src/base.css'
import '../../src/styles.css'
import '../../src/pages/tabletop.css'
import '../../src/brand/tokens.css'
import '../../src/brand/components.css'
const sheet = emptySheet()
sheet.identity = {class: {id: 'combatente', version: 'manual-1', label: 'Combatente'}, nex: 15}
sheet.skills = basicSkills()
sheet.attributes = Object.fromEntries(
  ['agility', 'strength', 'intellect', 'presence', 'vigor'].map(k => [k, {base: 2, modifiers: []}])
)
sheet.modules.mesa_editor_v1 = {progression_mode: 'nex', resource_rules: 'community-base-2026-11'}
for (const k of ['pv', 'pe', 'sanidade']) {
  sheet.resources[k] = {current: 8, max: 20}
  sheet.modules[`resource_${k}`] = {mode: 'automatic', adjustment: 0}
}
let row = {
  id: '00000000-0000-4000-8000-000000000010',
  owner_id: 'fixture',
  name: 'Agente de teste local',
  concept: 'Dados fictícios para revisão visual.',
  revision: 1,
  sheet_data: sheet,
}
const homebrew = (id, document) => ({
  id,
  campaign_id: null,
  document: {
    schema_version: 1,
    secondary_elements: [],
    rules: {system: 'mesa-manual', version: '1', modules: [], options: {}},
    effects: [],
    ...document,
  },
})
const tables = {
  media_assets: [],
  creations: [
    homebrew('00000000-0000-4000-8000-0000000000a1', {
      name: 'Lâmina de Sangue',
      type: 'ritual',
      element: 'sangue',
      description: 'A arma do conjurador escorre sangue e causa +1d6 de dano de Sangue até o fim da cena.',
      mechanics: {
        circle: 1,
        costs: {pe: 1},
        execution: 'Padrão',
        range: 'Toque',
        duration: 'Cena',
        variants: [
          {
            id: 'discente',
            description: 'O dano sobe.',
            costs: {pe: 2},
            effects: [ritualRollEffect('Dano', {count: 2, sides: 6, modifier: 0})],
          },
        ],
      },
      effects: [ritualRollEffect('Dano', {count: 1, sides: 6, modifier: 0})],
    }),
    homebrew('00000000-0000-4000-8000-0000000000a2', {
      name: 'Reflexos Treinados',
      type: 'ability',
      description: 'Uma vez por cena, rola novamente um teste de Reflexos.',
      mechanics: {type: 'Geral', activation: 'Reação', costs: {pe: 2}},
    }),
    homebrew('00000000-0000-4000-8000-0000000000a3', {
      name: 'Machadinha Ritualística',
      type: 'weapon',
      element: 'morte',
      description: 'Machadinha marcada com sigilos.',
      mechanics: {
        damage: [{count: 1, sides: 8, modifier: 0}],
        critical: {threshold: 19, multiplier: 2},
        category: 'I',
        type: 'corpo_a_corpo',
      },
    }),
  ],
  content_instances: [],
}
const client = {
  channel() {
    const channel = {
      on() {
        return channel
      },
      subscribe() {
        return channel
      },
    }
    return channel
  },
  removeChannel: async () => {},
  functions: {
    async invoke(name, {body} = {}) {
      if (name !== 'game-action' || !body?.resource)
        return {data: null, error: {message: 'Ação indisponível na prévia local.'}}
      const before = row.sheet_data.resources[body.resource].current
      row = structuredClone(row)
      row.sheet_data.resources[body.resource].current = before + body.delta
      row.revision++
      return {
        data: {
          id: body.command_id,
          before_value: before,
          after_value: before + body.delta,
          resulting_revision: row.revision,
        },
        error: null,
      }
    },
  },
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
      is(k, v) {
        filters.push([k, v])
        return q
      },
      not() {
        return q
      },
      order() {
        return q
      },
      insert(p) {
        op = 'insert'
        payload = p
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
      async result(single = false) {
        await new Promise(r => setTimeout(r, 80))
        if (table === 'characters') {
          if (new URLSearchParams(location.search).has('fail'))
            return {data: null, error: {message: 'Falha de rede simulada localmente'}}
          if (new URLSearchParams(location.search).has('conflict') || filters.some(([k, v]) => row[k] !== v))
            return {data: null, error: null}
          if (op === 'update') row = {...row, ...structuredClone(payload), revision: row.revision + 1}
          return {data: structuredClone(row), error: null}
        }
        const list = tables[table] ?? []
        if (op === 'insert') {
          const item = {...payload, id: crypto.randomUUID(), revision: 1, created_at: new Date().toISOString()}
          list.push(item)
          return {data: item, error: null}
        }
        const found = list.filter(x => filters.every(([k, v]) => x[k] === v))
        if (op === 'update') {
          const x = found[0]
          if (x) Object.assign(x, payload, {revision: x.revision + 1})
          return {data: x ?? null, error: null}
        }
        if (op === 'delete') {
          tables[table] = list.filter(x => !found.includes(x))
          return {data: found[0] ?? null, error: null}
        }
        return {data: single ? (found[0] ?? null) : found, error: null}
      },
      single() {
        return q.result(true)
      },
      maybeSingle() {
        return q.result(true)
      },
      then(resolve, reject) {
        return q.result().then(resolve, reject)
      },
    }
    return q
  },
  storage: {
    from() {
      return {
        createSignedUrl: async () => ({error: {message: 'Sem arquivo na fixture'}}),
        upload: async () => ({error: {message: 'Uploads desativados na prévia'}}),
        remove: async () => ({error: {message: 'Remoção desativada na prévia'}}),
      }
    },
  },
}
function Preview() {
  const [generation, setGeneration] = useState(0),
    [creating, setCreating] = useState(new URLSearchParams(location.search).has('create'))
  const [modalOpen, setModalOpen] = useState(new URLSearchParams(location.search).has('modal'))
  const [mapZoom, setMapZoom] = useState(100)
  const sheet = (
    <CharacterSheet
      key={generation}
      row={structuredClone(row)}
      table="characters"
      client={client}
      editable={!new URLSearchParams(location.search).has('readonly')}
      backTo="/"
      onBack={() => setModalOpen(false)}
      onReload={() => setGeneration(x => x + 1)}
      onDeleted={() => {}}
    />
  )
  if (new URLSearchParams(location.search).has('modal'))
    return (
      <BrowserRouter>
        <div className="tt-page" style={{height: '100dvh', background: '#09090a', padding: 24, color: '#eee8dc'}}>
          <div style={{display: 'flex', gap: 12, alignItems: 'center'}}>
            <strong>MESA · TABLETOP LOCAL</strong>
            <button type="button" onClick={() => setMapZoom(value => value + 10)}>
              Zoom {mapZoom}%
            </button>
            <button type="button" onClick={() => setModalOpen(true)}>
              Abrir ficha
            </button>
          </div>
          <div style={{height: '75%', display: 'grid', placeItems: 'center', marginTop: 24, background: '#1c1d20'}}>
            Mapa · {mapZoom}%
          </div>
          {modalOpen && (
            <Modal className="tt-sheet-modal" ariaLabel="Ficha do personagem" onClose={() => setModalOpen(false)}>
              <div className="tt-sheet-window">
                <div className="tt-sheet-window-bar">
                  <span>FICHA DO PERSONAGEM</span>
                  <button type="button" onClick={() => setModalOpen(false)} aria-label="Fechar ficha">
                    ×
                  </button>
                </div>
                <div className="tt-sheet-window-body">{sheet}</div>
              </div>
            </Modal>
          )}
        </div>
      </BrowserRouter>
    )
  return (
    <BrowserRouter>
      <div style={{padding: 8, background: '#30353e', textAlign: 'center', fontSize: 12}}>
        PRÉVIA LOCAL · DADOS FICTÍCIOS · SEM SUPABASE OU GRAVAÇÕES REMOTAS
      </div>
      <div className="shell">
        <aside className="sidebar">
          <strong>MESA</strong>
          <p className="hint">Prévia da ficha</p>
        </aside>
        <div className="workspace">
          <main className="workspace-main">
            {creating ? (
              <CharacterCreator
                player="Jogador de teste local"
                onCancel={() => setCreating(false)}
                onCreate={async draft => {
                  row = {...row, ...draft, revision: 1}
                  setCreating(false)
                }}
              />
            ) : (
              <CharacterSheet
                key={generation}
                row={structuredClone(row)}
                table="characters"
                client={client}
                editable={!new URLSearchParams(location.search).has('readonly')}
                backTo="/"
                onReload={() => setGeneration(x => x + 1)}
                onDeleted={() => {}}
              />
            )}
          </main>
        </div>
      </div>
    </BrowserRouter>
  )
}
const queryClient = new QueryClient()
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={queryClient}>
    <AuthContext.Provider value={{user: {id: 'fixture'}, account: {active: true, must_change_password: false}}}>
      <Preview />
    </AuthContext.Provider>
  </QueryClientProvider>
)
