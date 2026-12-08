import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft, ChevronRight, UserRound} from 'lucide-react'
import DicePanel from '../../src/components/character/DicePanel.jsx'
import MyCharacterPanel from '../../src/components/tabletop/MyCharacterPanel.jsx'
import TabletopMasterPanel from '../../src/components/tabletop/TabletopMasterPanel.jsx'
import '../../src/styles.css'
import '../../src/theme.css'
import '../../src/pages/tabletop.css'

const params = new URLSearchParams(location.search)
const role = params.get('role') === 'player' ? 'player' : 'master'
const observations = []
let available = false
const metadata = [
  {link_id: 'preview-character', name: 'Token base', kind: 'base', origin: 'sheet', available: true, active: true},
  {link_id: 'preview-character', name: 'Token de combate', kind: 'combat', origin: 'sheet', available: true},
  {link_id: 'preview-character', name: 'Token caído', kind: 'down', origin: 'sheet', available: true},
  {
    link_id: 'preview-character',
    name: 'Traje alternativo',
    id: 'custom',
    kind: 'variant',
    origin: 'player',
    available: true,
    editable: true,
  },
  {
    link_id: 'preview-character',
    name: 'Transformação paranormal',
    id: 'secret',
    kind: 'variant',
    origin: 'master',
    available: false,
    editable: true,
  },
  {
    link_id: 'preview-character',
    name: 'Possessão',
    id: 'possession',
    kind: 'variant',
    origin: 'master',
    available: false,
    editable: true,
  },
]
const members = [
  {name: 'Cauã Vilela', pv: 24, pvMax: 30, pe: 10, peMax: 16, san: 38, sanMax: 45, tone: '#5a514c'},
  {name: 'Mammon', pv: 16, pvMax: 28, pe: 12, peMax: 14, san: 20, sanMax: 35, tone: '#474c55'},
  {name: 'Viktor', pv: 30, pvMax: 30, pe: 7, peMax: 12, san: 29, sanMax: 38, tone: '#50504b'},
  {name: 'Wilian', pv: 11, pvMax: 25, pe: 15, peMax: 18, san: 18, sanMax: 40, tone: '#514954'},
]
const history = [23, 17, 21, 14, 8].map((total, index) => ({
  id: index,
  created_at: new Date().toISOString(),
  result: {
    name: ['Cauã Vilela · Reflexos', 'Mammon · Força', 'Viktor · Luta', 'Wilian · Ocultismo', 'Cauã Vilela · 2d6'][
      index
    ],
    total,
    dice: [],
    numbers: [],
    bonus: 0,
    selection: 'all',
    expression: '1d20',
    details: {},
  },
}))
const client = {
  async rpc(name, args) {
    let data
    if (name === 'list_tabletop_master_characters')
      data = members.map((member, index) => ({
        id: index ? 'preview-' + index : 'preview-character',
        name: member.name,
        player: 'Jogador ' + (index + 1),
      }))
    if (name === 'list_character_token_variants')
      data = metadata.map(row => (row.id === 'secret' ? {...row, available} : row))
    if (name === 'manage_character_token_variant') available = args.p_available
    observations.push({name, bytes: data ? new TextEncoder().encode(JSON.stringify(data)).length : 0})
    return {data}
  },
  from: () => {
    const query = {
      select: () => query,
      order: () => query,
      limit: () => query,
      eq: () => query,
      is: () => query,
      then: resolve => resolve({data: history, error: null}),
    }
    return query
  },
  channel: () => {
    const channel = {
      on: () => channel,
      subscribe: callback => {
        queueMicrotask(() => callback?.('SUBSCRIBED'))
        return channel
      },
    }
    return channel
  },
  removeChannel: async () => {},
  functions: {
    invoke: async name => {
      observations.push({name, bytes: 0})
      return {data: null, error: new Error('Prévia visual')}
    },
  },
}
function Card({member}) {
  return (
    <article className="tt-member">
      <div className="tt-member-head">
        <div className="tt-member-photo" style={{background: `linear-gradient(145deg,${member.tone},#1b1b1e)`}}>
          <UserRound size={38} />
        </div>
        <div>
          <strong>{member.name}</strong>
          {member.pv < member.pvMax / 2 && <small>Ferido</small>}
        </div>
      </div>
      <div className="tt-member-stats">
        {[
          ['pv', 'PV', member.pv, member.pvMax],
          ['pe', 'PE', member.pe, member.peMax],
          ['san', 'SAN', member.san, member.sanMax],
        ].map(([key, label, current, max]) => (
          <div className={'tt-stat tt-stat-' + key} key={key}>
            <span>{label}</span>
            <div className="tt-stat-track">
              <i style={{width: `${(100 * current) / max}%`}} />
            </div>
            <b>
              {current}/{max}
            </b>
          </div>
        ))}
      </div>
    </article>
  )
}
function Preview() {
  const [panel, setPanel] = useState(
    role === 'master' && params.get('view') === 'master-panel' ? 'Painel do Mestre' : 'Rolar dados'
  )
  const [opened, setOpened] = useState('')
  return (
    <div className="shell shell-tabletop shell-plain">
      <div className="workspace">
        <header className="topbar">
          <a className="brand" href="#">
            <img src="/assets/branding/mesa-logo.svg" alt="MESA" />
          </a>
          <nav className="top-nav" aria-label="Navegação principal">
            <a className="side-link" href="#">
              Personagens
            </a>
            {role === 'master' && (
              <a className="side-link active" href="#">
                Campanhas
              </a>
            )}
            <a className="side-link" href="#">
              Criações
            </a>
          </nav>
          <span className="account-name">{role === 'master' ? 'Mestre' : 'Jogador'}</span>
        </header>
        <aside className="scene-panel">
          <div className="tt-sidebar-layout">
            <section className="tt-team">
              <div className="sidebar-kicker">
                EQUIPE <span>4</span>
              </div>
              <div className="tt-team-list">
                {members.map(member => (
                  <Card key={member.name} member={member} />
                ))}
              </div>
            </section>
            {role === 'player' && (
              <MyCharacterPanel
                members={[{link_id: 'preview-character', name: 'Cauã Vilela'}]}
                tokens={[{id: 'preview-token', campaign_character_id: 'preview-character'}]}
                entities={[
                  {
                    id: 'preview-character',
                    sheet_data: {
                      resources: {pv: {current: 24}},
                      modules: {
                        token_state_v1: {
                          active_id: 'exploracao',
                          gallery: [
                            {id: 'exploracao', name: 'Exploração', asset_id: '00000000-0000-4000-8000-000000000001'},
                            {id: 'ritual', name: 'Ritual', asset_id: '00000000-0000-4000-8000-000000000002'},
                          ],
                        },
                      },
                    },
                  },
                ]}
                scene={{status: 'active'}}
                busy={false}
                onOpenSheet={() => {}}
                onOpenTokens={() => {}}
                onSelectToken={() => {}}
                onRemoveToken={() => {}}
                onAddToken={() => {}}
                onChooseToken={() => {}}
              />
            )}
          </div>
        </aside>
        <main className="workspace-main">
          <div className="tt-page">
            <header className="tt-header">
              <a className="back-link" href="#">
                <ArrowLeft size={17} /> Campanha
              </a>
              <span className="tt-header-divider" />
              <span className="tt-campaign-name">O Último Sinal</span>
              <strong className="tt-scene-title">Arquivo Morto</strong>
            </header>
            <div className="tt-main">
              <div className="tt-stage">
                <div className="tt-viewport">
                  <div
                    className="tt-world"
                    style={{width: '76%', height: '78%', maxWidth: 900, background: '#181818', overflow: 'hidden'}}
                  >
                    <img
                      className="tt-map"
                      src="/assets/backgrounds/ordem-paranormal-mural.webp"
                      alt="Mapa de exemplo"
                    />
                  </div>
                </div>
                <aside className="tt-right-sidebar">
                  <div className="tt-right-heading">
                    <strong>MESA DE JOGO</strong>
                    <button aria-label="Recolher painel">
                      <ChevronRight size={22} />
                    </button>
                  </div>
                  <nav className="tt-right-nav">
                    {[
                      'Ferramentas',
                      'Tokens',
                      'Rolar dados',
                      'Combate',
                      ...(role === 'master' ? ['Cenas', 'Painel do Mestre'] : []),
                    ].map(label => (
                      <button
                        key={label}
                        className={label === panel ? 'pressed' : ''}
                        onClick={() => setPanel(label)}
                        disabled={label === 'Combate'}
                      >
                        {label}
                      </button>
                    ))}
                  </nav>
                  <div className="tt-side-content">
                    <section className="tt-drawer">
                      {role === 'master' && panel === 'Painel do Mestre' ? (
                        <TabletopMasterPanel
                          client={client}
                          campaign="preview"
                          user="preview-master"
                          onOpenSheet={setOpened}
                        />
                      ) : (
                        <DicePanel client={client} campaignId="preview" master={role === 'master'} tabletop />
                      )}
                      {opened && <output data-sheet-id={opened}>Ficha selecionada</output>}
                    </section>
                  </div>
                </aside>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')).render(<Preview />)

if (params.has('probe')) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  async function until(find) {
    for (let tries = 0; tries < 30; tries++) {
      const value = find()
      if (value) return value
      await wait(50)
    }
    throw Error('Elemento esperado indisponível')
  }
  async function measure() {
    const nav = await until(() => document.querySelector('.tt-right-nav'))
    const stage = document.querySelector('.tt-stage'),
      sidebar = document.querySelector('.tt-right-sidebar')
    const initial = stage.getBoundingClientRect()
    const before = {...observations}
    let selected,
      afterList = [],
      afterToggle = []
    if (role === 'master') {
      const tab = [...nav.querySelectorAll('button')].find(button => button.textContent === 'Painel do Mestre')
      tab.click()
      selected = await until(() =>
        [...document.querySelectorAll('.tt-master-panel select')].find(element => element.options.length > 1)
      )
      selected.value = 'preview-character'
      selected.dispatchEvent(new Event('change', {bubbles: true}))
      const control = await until(() =>
        document.querySelector('[role=switch][aria-label="Disponibilidade de Transformação paranormal"]')
      )
      afterList = [...observations]
      control.click()
      await until(() => control.checked && !control.disabled)
      afterToggle = observations.slice(afterList.length)
      document.querySelector('.tt-master-panel button').click()
      await until(() => document.querySelector('[data-sheet-id=preview-character]'))
    }
    const width = stage.getBoundingClientRect().width
    document.body.dataset.probe = JSON.stringify({
      width: innerWidth,
      height: innerHeight,
      role,
      mapWidth: width,
      mapUnchanged: width === initial.width,
      overlap: stage.getBoundingClientRect().left > sidebar.getBoundingClientRect().left,
      horizontalScroll: document.documentElement.scrollWidth > innerWidth,
      masterTab: nav.textContent.includes('Painel do Mestre'),
      panelImages: document.querySelectorAll('.tt-master-panel img').length,
      select: afterList,
      toggle: afterToggle,
      layout: before,
      mediaRequests: performance
        .getEntriesByType('resource')
        .filter(entry => entry.name.includes('character-token-image') || entry.name.includes('/sign/')).length,
    })
  }
  void measure().catch(error => {
    document.body.dataset.probe = JSON.stringify({error: error.message})
  })
}
