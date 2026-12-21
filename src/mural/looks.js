import {AlertTriangle, Check, Clock3, Droplet, Eye, Flame, KeyRound, Skull, Target, X} from 'lucide-react'

export const SYMBOLS = {
  alvo: [Target, 'Alvo'],
  olho: [Eye, 'Olho'],
  caveira: [Skull, 'Caveira'],
  chave: [KeyRound, 'Chave'],
  fogo: [Flame, 'Fogo'],
  gota: [Droplet, 'Gota'],
  relogio: [Clock3, 'Relógio'],
  alerta: [AlertTriangle, 'Alerta'],
  certo: [Check, 'Certo'],
  errado: [X, 'Errado'],
}
export const INK = {
  red: '#b8352f',
  kraft: '#b6a78b',
  paper: '#e5dfd0',
  blue: '#7fa3ba',
  green: '#8fa97a',
  amber: '#d6a548',
  black: '#1c1a18',
}
export const INK_LABEL = {
  red: 'Vermelho',
  kraft: 'Kraft',
  paper: 'Branco',
  blue: 'Azul',
  green: 'Verde',
  amber: 'Âmbar',
  black: 'Preto',
}
export const COVER = {kraft: 'Couro', rose: 'Vinho', slate: 'Azul', green: 'Verde', black: 'Preto'}
export const PAPER = {kraft: 'Kraft', paper: 'Papel', rose: 'Rosado', slate: 'Grafite', amber: 'Amarelado'}
const PHOTO = new Set(['photo', 'digital', 'video'])
const LETTER = new Set(['letter', 'diary', 'note'])
const SHEETS = new Set(['map', 'floorplan'])
export const evidenceLook = kind =>
  PHOTO.has(kind)
    ? 'photo'
    : LETTER.has(kind)
      ? 'letter'
      : SHEETS.has(kind)
        ? 'map'
        : kind === 'clipping'
          ? 'clipping'
          : 'sheet'

// Tamanho inicial no mural, respeitando a proporção do arquivo.
export function evidenceSize(kind, page) {
  const look = evidenceLook(kind),
    ratio = page?.w && page?.h ? Math.min(2.2, Math.max(0.45, page.h / page.w)) : look === 'photo' ? 0.8 : 1.3
  const w = look === 'map' ? 360 : look === 'photo' ? (ratio > 1.15 ? 210 : 250) : 230
  if (!page?.asset) return {w: 240, h: 250}
  return {w, h: Math.round(look === 'photo' ? (w - 24) * ratio + 70 : w * ratio + (look === 'map' ? 0 : 26))}
}

// Formatação do que se escreve: alinhamento, tamanho, cor, negrito, itálico e sublinhado.
// Vale para o texto inteiro do papel. No texto livre e no giz a cor é `color`; nos papéis é
// `ink`, porque ali `color` já é a cor do papel.
export const FORMATTED = new Set(['note', 'question', 'hypothesis', 'text'])
export const TEXT_SIZES = [10, 12, 14, 16, 18, 20, 22, 26, 30, 36, 42, 48, 56, 64, 80, 96]
export const defaultSize = item => (item.kind === 'text' ? 30 : item.data?.folded ? 30 : item.data?.typed ? 14 : 22)
export const inkKey = item => (item.kind === 'text' ? 'color' : 'ink')
export function textLook(data = {}, kind) {
  const style = {}
  if (data.align) style.textAlign = data.align
  if (data.bold) style.fontWeight = 700
  if (data.italic) style.fontStyle = 'italic'
  if (data.underline) style.textDecoration = 'underline'
  if (kind !== 'text') {
    if (data.size) {
      style.fontSize = data.size
      style.lineHeight = 1.2
    }
    if (data.ink && INK[data.ink]) style.color = INK[data.ink]
  }
  return style
}

export const HYPOTHESIS_STATES = {open: 'Em aberto', strong: 'Ganhando força', dropped: 'Descartada'}
