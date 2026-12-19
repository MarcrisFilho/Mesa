// O que o mestre não precisa escolher: nome, tipo, páginas e quem recebe. Sem rede.
import {fold} from './mural-state.js'

// Nome dado por câmera ou aplicativo não vira título de pista.
const MACHINE =
  /^(img|image|imagem|dsc|dscn|pxl|photo|foto|scan|screenshot|captura de tela|whatsapp image|received|download|untitled)?([\s\d._():-]|at|wa|am|pm)*$/i
export function titleFrom(name, kind = 'document') {
  const text = String(name ?? '')
    .replace(/\.\w{1,5}$/, '')
    .replace(/[_\s]+/g, ' ')
    .trim()
  if (!text || MACHINE.test(text) || /^[0-9a-f-]{24,}$/i.test(text)) return kind === 'photo' ? 'Foto' : 'Documento'
  return (text[0].toUpperCase() + text.slice(1)).slice(0, 160)
}

const HINTS = [
  ['map', /\bmapas?\b/],
  ['floorplan', /\bplantas?\b/],
  ['clipping', /\b(jornal|gazeta|noticia|manchete)\b/],
  ['letter', /\bcartas?\b/],
  ['diary', /\bdiario\b/],
  ['medical', /\b(laudo|autopsia|necropsia|exame)\b/],
  ['testimony', /\b(depoimento|testemunho|interrogatorio)\b/],
  ['ritual', /\britua(l|is)\b/],
  ['note', /\bbilhetes?\b/],
]
export function kindFrom(name, image) {
  const text = fold(name).replace(/[_.-]+/g, ' ')
  return HINTS.find(([, test]) => test.test(text))?.[0] ?? (image ? 'photo' : 'document')
}

// Página recortada ou com tarja vai no lugar da original: o que foi coberto nunca sai sozinho.
export function publicPages(pages, preset = {}) {
  const chosen = preset.pages && pages.filter(page => page.id in preset.pages)
  if (chosen?.length) return chosen.map(page => ({page, text: !page.asset_id || Boolean(preset.pages[page.id])}))
  const covered = new Set(pages.map(page => page.source_page_id).filter(Boolean))
  return pages.filter(page => !covered.has(page.id)).map(page => ({page, text: !page.asset_id}))
}

// Padrão: todos veem, baixam e movem. preset só tem o que o mestre mudou.
export const deliveryOf = (doc, preset = doc.preset ?? {}) => ({
  title: preset.title || doc.title,
  description: preset.description ?? '',
  audience: preset.audience ?? 'all',
  readers: preset.audience === 'some' ? (preset.readers ?? []) : [],
  download: preset.download ?? true,
  movers: preset.fixed ? [] : null,
})
