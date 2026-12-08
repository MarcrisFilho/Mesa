import {ritualSearchKey, ritualVersions} from '../../domain/rules/ritual-rolls.js'
export {ritualCatalogData, ritualSearchKey} from '../../domain/rules/ritual-rolls.js'

export const RITUAL_ELEMENTS = ['Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo', 'Varia']

export function ritualCardData({name, element, circle, record, snapshot}) {
  const mechanics = snapshot?.mechanics ?? {}
  const sourceDescription = record?.descricao ?? record?.resumo
  const selectedElement = element ?? snapshot?.element ?? record?.elemento
  const key = ritualSearchKey(selectedElement)
  return {
    name: name ?? snapshot?.name ?? record?.nome,
    element: key,
    elementLabel: key === 'varia' ? 'Variável' : key === 'realidade' ? 'Realidade' : null,
    elements: record?.elementos ?? [],
    circle: circle ?? mechanics.circle ?? record?.circulo,
    versions: ritualVersions(record, snapshot),
    details: [
      ['Execução', record?.execucao ?? mechanics.execution],
      ['Alcance', record?.alcance ?? mechanics.range],
      ['Alvo ou área', record?.alvo_ou_area ?? mechanics.target],
      ['Duração', record?.duracao ?? mechanics.duration],
      ['Resistência', record?.resistencia ?? mechanics.resistance],
    ].filter(([, value]) => value),
    partial: record?.estado_fonte === 'descricao_parcial',
    notes: record?.observacoes ?? [],
    personalDescription:
      sourceDescription && snapshot?.description !== sourceDescription ? snapshot?.description : null,
  }
}
