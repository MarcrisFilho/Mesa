import {sheetAffinityTheme, sheetClassTheme} from '../character/sheet-theme.js'

// As mesmas cores de destaque da ficha (`--acc` em brand/screens/sheet.css), em valores que a textura 3D também usa.
// face: cor do dado; light: canto claro; edge: aresta; ink: número. O dano é o mesmo tom, mais escuro.
const COLORS = {
  neutral: {face: '#a81f29', light: '#cf3a42', edge: '#ff9b93', ink: '#fff6ea', dark: '#4a1216'},
  sangue: {face: '#a3263a', light: '#d0405a', edge: '#ffa3b1', ink: '#fff4f0', dark: '#4c111b'},
  morte: {face: '#4b4d4e', light: '#74787a', edge: '#c9cdcb', ink: '#f7f7f4', dark: '#1d1e1f'},
  conhecimento: {face: '#b08a35', light: '#e0bd62', edge: '#ffe9ad', ink: '#17130b', dark: '#4d3b12'},
  energia: {face: '#7a3ec6', light: '#a76bf0', edge: '#dcc0ff', ink: '#fbf6ff', dark: '#371a5e'},
  medo: {face: '#cfd3db', light: '#ffffff', edge: '#ffffff', ink: '#121316', dark: '#4a4e57'},
  combatente: {face: '#b04c17', light: '#e7783a', edge: '#ffc09a', ink: '#fff4ea', dark: '#50220b'},
  especialista: {face: '#1a7566', light: '#2fb7a2', edge: '#9aeadc', ink: '#effcf9', dark: '#0b3a32'},
  ocultista: {face: '#3a5bd9', light: '#6283f5', edge: '#bccaff', ink: '#f1f4ff', dark: '#1a2a69'},
  sobrevivente: {face: '#64732e', light: '#a3b851', edge: '#dbe9a0', ink: '#f7fae9', dark: '#2d3414'},
}

/** Tema dos dados: o elemento da ficha ou, antes da afinidade, a classe. Sem ficha, o vermelho da MESA. */
export function sheetDiceTheme(sheet) {
  const affinity = sheetAffinityTheme(sheet)
  if (affinity !== 'neutral') return affinity
  const byClass = sheetClassTheme(sheet)
  return byClass === 'none' ? 'neutral' : byClass
}

export function diceColors(theme, group) {
  const {dark, ...test} = COLORS[theme] ?? COLORS.neutral
  if (group !== 'damage') return test
  // Conhecimento e Medo têm número escuro sobre o dado claro; no dado de dano ele precisa ser claro.
  return {face: dark, light: test.face, edge: test.edge, ink: '#fffaf0'}
}

/** Variáveis do visual leve e dos botões de escolher dados. */
export function diceStyle(theme) {
  const test = diceColors(theme, 'test'),
    damage = diceColors(theme, 'damage')
  return {
    '--die-face': test.face,
    '--die-edge': test.edge,
    '--die-ink': test.ink,
    '--die-damage-face': damage.face,
    '--die-damage-edge': damage.edge,
    '--die-damage-ink': damage.ink,
  }
}
