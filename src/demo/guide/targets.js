import {DESK} from '../case/documents.js'
import {caseItems} from '../state/mural.js'

// Alvos reais das etapas. `find` devolve o elemento na tela, `prepare` abre a aba ou o painel
// onde ele mora, e `run` faz a ação quando ela não é um clique simples.
const one = selector => () => document.querySelector(selector)
const press = selector => {
  const element = document.querySelector(selector)
  element?.click()
  return Boolean(element)
}
const inPanel = (panel, name) => () =>
  [...document.querySelectorAll(`.sheet-tab-panel[id$="-panel-${panel}"]:not([hidden]) .kit-entry`)]
    .find(entry => entry.querySelector('strong')?.textContent.includes(name))
    ?.querySelector('summary')
const openTab = key => () => {
  const tab = document.querySelector(`.sheet-tabs [id$="-tab-${key}"]`)
  if (tab?.getAttribute('aria-selected') === 'false') tab.click()
}
// Abrir de novo um item que já estava aberto também conta como examinar.
const expand = summary => {
  if (summary.parentElement.open) summary.click()
  summary.click()
}
const closeReader = () => press('.mural-reader [aria-label="Fechar leitor"]')
const closeSheet = () => press('.demo-sheet-window [aria-label="Fechar ficha"]')
const muralItem = which => state => {
  const item = caseItems(state.mural)[which]
  return item && document.querySelector(`.react-flow__node[data-id="${item.id}"]`)
}
const openSidebar = () => {
  if (!document.querySelector('.tt-player-tools')) press('.tt-rail-right [aria-label="Meu personagem"]')
  else press('.tt-right-nav button:first-child:not([aria-current])')
}
const masterTab = index => () => {
  closeSheet()
  if (!document.querySelector('#tt-master-window:not(.is-away)')) press('[data-demo="painel"]')
  setTimeout(() => press(`#tt-master-window .tt-master-nav button:nth-child(${index}):not([aria-current])`), 60)
}

export const TARGETS = {
  pasta: {find: one('[data-demo="pasta"]')},
  'atributo-intelecto': {find: one('.attribute-wheel-intellect')},
  'recurso-menos': {find: one('[aria-label="Diminuir 1 pv"]')},
  'recurso-mais': {find: one('[aria-label="Aumentar 1 pv"]')},
  'skill-percepcao': {find: one('[aria-label="Rolar Percepção"]')},
  habilidade: {
    find: inPanel('abilities', 'Eclético'),
    prepare: openTab('abilities'),
    run: ({element}) => expand(element),
  },
  'item-bilhete': {
    find: inPanel('inventory', 'Bilhete'),
    prepare: openTab('inventory'),
    run: ({element}) => expand(element),
  },
  'mapa-mais': {find: one('.tt-rail [aria-label="Aumentar zoom"]'), prepare: closeSheet},
  'mapa-ajustar': {find: one('.tt-rail [aria-label^="Ajustar à tela"]'), prepare: closeSheet},
  'token-lia': {
    find: one('.tt-token-hit[aria-label="Lia Campos"]'),
    prepare: closeSheet,
    run: ({perform}) => perform('token.move', DESK),
  },
  'mesa-chefe': {find: one('[data-demo="mesa-chefe"]')},
  gaveta: {find: one('[data-demo="gaveta"]'), prepare: closeSheet},
  'botao-mural': {find: one('[data-demo="mural"]'), prepare: closeSheet},
  'abrir-ficha': {find: one('.tt-my-primary'), prepare: openSidebar},
  'mesa-rolar': {
    find: one('.demo-sheet-window [aria-label="Rolar Investigação"]'),
    prepare: () => {
      if (document.querySelector('.demo-sheet-window')) return
      openSidebar()
      setTimeout(() => press('.tt-my-primary'), 60)
    },
  },
  'simular-mestre': {find: one('[data-demo="papel"]'), prepare: closeSheet},
  'voltar-jogador': {find: one('[data-demo="papel"]')},
  'painel-mestre': {find: one('[data-demo="painel"]')},
  combate: {find: one('[data-demo="combate"]'), prepare: masterTab(3)},
  'revelar-registro': {find: one('[data-demo="revelar"]'), prepare: masterTab(1)},
  registro: {
    find: muralItem('register'),
    run: ({element}) => element.dispatchEvent(new MouseEvent('dblclick', {bubbles: true, cancelable: true})),
  },
  bilhete: {
    find: muralItem('ticket'),
    run: ({perform}) => {
      closeReader()
      return perform('mural.beside')
    },
  },
  documentos: {
    find: state => [muralItem('ticket')(state), muralItem('register')(state)].filter(Boolean),
    run: ({perform}) => {
      closeReader()
      return perform('mural.connect')
    },
  },
  'ferramenta-hipotese': {
    find: () =>
      document.querySelector('.mural-tray [aria-label^="Hipótese"]') ??
      document.querySelector('.mural-rail [aria-label="Nova nota (N)"]'),
    run: ({perform, suggestion}) => {
      closeReader()
      return perform('mural.suggest', {text: suggestion})
    },
  },
}

export const findTarget = (name, state) => {
  const found = TARGETS[name]?.find(state)
  return Array.isArray(found) ? found : found ? [found] : []
}
export const isShown = element => {
  const box = element.getBoundingClientRect()
  return box.width > 0 && box.height > 0
}
