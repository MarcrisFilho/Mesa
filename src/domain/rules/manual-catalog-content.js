import {validateDocument} from '../contracts.js'

export function manualCatalogInstance(row, family, element, rules) {
  const ritual = family === 'rituals',
    source = row.data ?? {}
  const snapshot = {
    schema_version: 1,
    name: ritual ? row.name : family === 'origens' ? source.power_name : row.name,
    type: ritual ? 'ritual' : 'ability',
    description: ritual
      ? (source.descricao ?? source.resumo ?? '')
      : family === 'origens'
        ? source.power_description
        : (source.efeito ?? source.efeito_resumido ?? ''),
    secondary_elements: [],
    rules,
    origin: {
      id: `manual-catalog-${ritual ? 'ritual' : 'ability'}:${row.id}`,
      version: '1',
      label: row.name,
      source: 'Catálogo oficial · inclusão manual',
    },
    effects: [],
    mechanics: ritual
      ? {
          circle: row.circle,
          costs: Number.isFinite(source.custo_pe_base) ? {pe: source.custo_pe_base} : {},
          properties: {catalog_id: row.id},
          extensions: {catalog_json: JSON.stringify(source)},
        }
      : {costs: {}, properties: {catalog_id: row.id, manual: true}},
  }
  if (ritual && element && element !== 'Varia') {
    const names = {Conhecimento: 'conhecimento', Energia: 'energia', Morte: 'morte', Sangue: 'sangue', Medo: 'medo'}
    if (names[element]) snapshot.element = names[element]
  }
  const data = {
    schema_version: 1,
    snapshot,
    quantity: 1,
    equipped: false,
    state: {},
    modifications: [],
    curses: [],
    adjustments: [],
    notes: '',
  }
  if (!validateDocument('instance', data)) throw new Error('Entrada do catálogo incompatível com a ficha.')
  return data
}
