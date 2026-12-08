import {validateDocument} from '../contracts.js'

const elementIds = {Sangue: 'sangue', Morte: 'morte', Conhecimento: 'conhecimento', Energia: 'energia', Medo: 'medo'}
const dice = value => {
  const match = /^(\d{1,3})d(\d{1,4})([+-]\d+)?$/i.exec(value ?? '')
  return match ? [{count: Number(match[1]), sides: Number(match[2]), modifier: Number(match[3] ?? 0)}] : []
}
export function filterOfficialItems(items, section, subgroup = '', search = '') {
  const normalize = value =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase('pt-BR')
  const needle = normalize(search.trim())
  return items.filter(
    row => row.section === section && (!subgroup || row.subgroup === subgroup) && normalize(row.name).includes(needle)
  )
}

export function officialItemSnapshot(row, rules) {
  const item = row.data
  if (!item || item.id !== row.id || item.nome !== row.name) throw new Error('Registro do catálogo inconsistente.')
  const type =
    row.section === 'Armas' ? 'weapon' : row.section === 'Proteções' || row.section === 'Geral' ? 'equipment' : 'item'
  const mechanics = {
    category: item.categoria ?? '',
    properties: {catalog_id: item.id, catalog_section: row.section, catalog_subgroup: row.subgroup ?? ''},
    // Keep the complete supplied record in each independent inventory snapshot.
    // The contract's extension values are scalars (maximum 2,000 characters).
    extensions: {catalog_json: JSON.stringify(item)},
  }
  if (type === 'weapon') {
    mechanics.damage = dice(item.dano)
    if (item.tipo_dano) mechanics.damage_type = item.tipo_dano
    if (item.alcance) mechanics.range = item.alcance
    if (item.critico) {
      const match = /^(?:(\d{2})(?:\/|\s*)?)?x(\d+)$/i.exec(item.critico)
      if (match) mechanics.critical = {...(match[1] ? {threshold: Number(match[1])} : {}), multiplier: Number(match[2])}
    }
  } else if (type === 'equipment' && typeof item.espacos === 'number') mechanics.slots = item.espacos
  const description = [item.descricao_resumida, ...(item.regras_especiais ?? [])].filter(Boolean).join('\n')
  const snapshot = {
    schema_version: 1,
    name: item.nome,
    type,
    description,
    secondary_elements: [],
    rules: structuredClone(rules),
    origin: {id: `official-item:${item.id}`, version: '1', label: item.nome, source: row.section},
    mechanics,
    effects: [],
  }
  if (elementIds[item.elemento]) snapshot.element = elementIds[item.elemento]
  if (!validateDocument('creation', snapshot)) throw new Error(`Item oficial inválido: ${item.id}.`)
  return snapshot
}

export function officialItemDetails(item) {
  return [
    item.categoria != null ? `Categoria ${item.categoria}` : 'Categoria não informada',
    item.espacos != null ? `${item.espacos} espaço(s)` : 'Espaços não informados',
    item.dano ? `Dano ${item.dano}` : null,
    item.critico ? `Crítico ${item.critico}` : null,
    item.alcance ? `Alcance ${item.alcance}` : null,
    item.defesa_bonus != null ? `Defesa +${item.defesa_bonus}` : null,
    item.maldicoes_equivalentes != null ? `${item.maldicoes_equivalentes} maldição(ões) equivalente(s)` : null,
  ].filter(Boolean)
}

export function officialItemData(row) {
  const snapshot = row?.data?.snapshot
  const id = snapshot?.mechanics?.properties?.catalog_id
  if (!id || snapshot.origin?.id !== `official-item:${id}`) return null
  try {
    const data = JSON.parse(snapshot.mechanics.extensions?.catalog_json ?? 'null')
    return data?.id === id ? data : null
  } catch {
    return null
  }
}

export function officialModificationAllowed(base, modification, attached = []) {
  if (!base || !modification || !['modificacao_protecao', 'modificacao_acessorio'].includes(modification.tipo))
    return false
  if (modification.tipo === 'modificacao_protecao' && base.tipo !== 'protecao') return false
  if (
    modification.tipo === 'modificacao_acessorio' &&
    !(base.tipo === 'equipamento_geral' && base.subgrupo === 'acessorios')
  )
    return false
  if (modification.somente?.length && !modification.somente.includes(base.id)) return false
  const ids = attached.map(entry => {
    try {
      return JSON.parse(entry.mechanics?.extensions?.catalog_json ?? '{}').id
    } catch {
      return null
    }
  })
  return !ids.includes(modification.id) && !modification.incompativel_com?.some(id => ids.includes(id))
}

export function officialModificationSnapshot(row, rules) {
  const item = row.data
  const snapshot = {
    schema_version: 1,
    name: item.nome,
    type: 'modification',
    description: [item.descricao_resumida, ...(item.regras_especiais ?? [])].filter(Boolean).join('\n'),
    secondary_elements: [],
    rules: structuredClone(rules),
    origin: {id: `official-modification:${item.id}`, version: '1', label: item.nome, source: row.section},
    mechanics: {compatible_equipment: ['equipment'], extensions: {catalog_json: JSON.stringify(item)}},
    effects: [],
  }
  if (!validateDocument('creation', snapshot)) throw new Error(`Modificação oficial inválida: ${item.id}.`)
  return snapshot
}

export function officialItemCurrentStats(base, modifications = [], state = {}) {
  const category = ['0', 'I', 'II', 'III', 'IV']
  const attached = modifications.flatMap(entry => {
    try {
      return [JSON.parse(entry.mechanics?.extensions?.catalog_json ?? '{}')]
    } catch {
      return []
    }
  })
  const categoryIndex = category.indexOf(base?.categoria)
  const increment = attached.reduce((total, item) => total + (item.incremento_categoria ?? 0), 0)
  const slots =
    typeof base?.espacos === 'number'
      ? Math.max(0, base.espacos + attached.reduce((total, item) => total + (item.espacos_delta ?? 0), 0))
      : base?.espacos
  const selectedCategory = base?.mecanicas?.categoria_por_circulo?.[state.choice_circulo]
  return {
    category:
      selectedCategory ??
      (categoryIndex < 0
        ? base?.categoria
        : (category[categoryIndex + increment] ?? `${base.categoria} +${increment}`)),
    slots,
  }
}
