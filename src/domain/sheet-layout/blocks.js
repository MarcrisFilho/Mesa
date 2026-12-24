// Registro dos blocos da ficha: identidade estável, nome e tamanho mínimo. O componente de cada um
// fica em src/components/character/CharacterSheet.jsx; aqui não entra dado de personagem.

// As três faixas de largura útil da ficha, em px de CSS.
export const BANDS = {
  wide: {cols: 12, from: 1080, label: 'Larga'},
  medium: {cols: 6, from: 680, label: 'Média'},
  narrow: {cols: 1, from: 0, label: 'Estreita'},
}
export const BAND_IDS = Object.keys(BANDS)
export const bandFor = width => (width >= BANDS.wide.from ? 'wide' : width >= BANDS.medium.from ? 'medium' : 'narrow')

const block = (id, title, category, wide, medium, h, extra) => ({
  id,
  title,
  short: title,
  category,
  min: {wide, medium, narrow: 1, h},
  // Continua montado quando a aba dele não está à vista, para guardar filtro e texto digitado.
  keepAlive: true,
  available: () => true,
  ...extra,
})

export const BLOCKS = [
  block('portrait', 'Retrato', 'Personagem', 1, 1, 2),
  block('identity', 'Identidade', 'Personagem', 3, 2, 2),
  // O catálogo de tokens assina um canal: só fica montado enquanto aparece.
  block('tokens', 'Tokens', 'Personagem', 3, 3, 2, {keepAlive: false}),
  block('evolution', 'Evolução', 'Personagem', 3, 3, 2),
  block('attributes', 'Atributos', 'Testes', 3, 2, 3),
  block('skills', 'Perícias', 'Testes', 3, 3, 3),
  block('dice', 'Dados', 'Testes', 3, 3, 3),
  block('resources', 'Recursos', 'Estado', 3, 3, 2),
  block('conditions', 'Condições', 'Estado', 2, 2, 1),
  block('defenses', 'Defesas', 'Estado', 2, 2, 1),
  block('resistances', 'Resistências', 'Estado', 2, 2, 1),
  block('attacks', 'Ataques', 'Ações', 3, 3, 2),
  block('abilities', 'Habilidades', 'Ações', 3, 3, 2),
  block('rituals', 'Rituais', 'Ações', 3, 3, 2),
  block('inventory', 'Inventário', 'Consulta', 3, 3, 2),
  block('notes', 'Descrição e anotações', 'Consulta', 3, 3, 2, {short: 'Anotações'}),
]
export const BLOCK_IDS = BLOCKS.map(entry => entry.id)
const byId = new Map(BLOCKS.map(entry => [entry.id, entry]))
export const blockById = id => byId.get(id) ?? null
export const blockTitle = id => byId.get(id)?.title ?? 'Bloco indisponível'
export const blockShort = id => byId.get(id)?.short ?? 'Indisponível'
export const availableBlocks = (context = {}) => BLOCKS.filter(entry => entry.available(context)).map(entry => entry.id)

const fallback = {wide: 3, medium: 3, narrow: 1, h: 1}
const bandOfCols = cols => (cols === 12 ? 'wide' : cols === 6 ? 'medium' : 'narrow')
// Um grupo respeita o maior mínimo dos seus membros.
export function minimumFor(blockIds, cols) {
  const band = bandOfCols(cols)
  const mins = blockIds.map(id => byId.get(id)?.min ?? fallback)
  return {w: Math.max(...mins.map(min => min[band])), h: Math.max(...mins.map(min => min.h))}
}

const searchKey = value =>
  String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
export const matchesBlock = (entry, search) =>
  searchKey(entry.title + ' ' + entry.category).includes(searchKey(search.trim()))
