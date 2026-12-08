import {isValidNex} from './progression.js'

const ELEMENTS = ['Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo', 'Varia']
const normalize = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')

export function filterOfficialRituals(rows, {element = 'Todos', circle = 0, search = ''} = {}) {
  const needle = normalize(search.trim())
  return rows.filter(
    row =>
      (!circle || row.circle === Number(circle)) &&
      (element === 'Todos' ||
        row.element === element ||
        (element !== 'Varia' && row.data.elementos?.includes(element))) &&
      normalize(row.name).includes(needle)
  )
}

export function ritualCircleAvailable(sheet) {
  if (sheet?.identity?.class?.id !== 'ocultista') return 0
  const nex = sheet.identity.nex
  if (!isValidNex(nex)) return 0
  return nex >= 85 ? 4 : nex >= 55 ? 3 : nex >= 25 ? 2 : 1
}

export function ritualClaimBlockReason(row, sheet, instances = []) {
  if (!row || !ELEMENTS.includes(row.element)) return 'Ritual inválido.'
  if (row.element === 'Medo') return 'Pré-requisitos de Medo ainda exigem validação manual.'
  const circle = ritualCircleAvailable(sheet)
  if (!circle) return 'Seleção oficial disponível apenas ao Ocultista nesta etapa.'
  if (row.circle > circle) return `Círculo ${row.circle} disponível em NEX posterior.`
  if (instances.some(instance => instance.data?.snapshot?.origin?.id === `official-ritual:${row.id}`))
    return 'Ritual já conhecido nesta ficha.'
  return ''
}
