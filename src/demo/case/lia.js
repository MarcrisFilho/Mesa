import {creationDraft, finishCreation} from '../../domain/character-creation.js'
import {applyOfficialOrigin} from '../../domain/rules/official-origin.js'
import {officialItemSnapshot} from '../../domain/rules/official-item.js'
import {CATALOG} from './catalog.js'

// Lia Campos, agente de treino. Passa pela mesma criação de personagem do produto, então
// recursos, perícias e origem saem das regras atuais e não de números escritos à mão.
const ATTRIBUTES = {agility: 2, strength: 1, intellect: 3, presence: 1, vigor: 2}
const FREE_SKILLS = [
  'atualidades',
  'ciencias',
  'crime',
  'diplomacia',
  'furtividade',
  'iniciativa',
  'intuicao',
  'reflexos',
  'tecnologia',
  'vontade',
]

export function createLia() {
  const draft = creationDraft('Visitante')
  const sheet = draft.sheet_data
  draft.name = 'Lia Campos'
  draft.concept = 'Especialista em rotas e registros.'
  for (const [key, base] of Object.entries(ATTRIBUTES)) sheet.attributes[key].base = base
  sheet.identity.class = {id: 'especialista', version: 'manual-1', label: 'Especialista'}
  applyOfficialOrigin(sheet, CATALOG.official_origins[0])
  sheet.modules.initial_training_v1.free_skills = JSON.stringify(FREE_SKILLS)
  sheet.modules.narrative_v1 = {
    player: 'Visitante',
    personality: 'Confere horários duas vezes e anota tudo.',
    objective: 'Descobrir em qual plataforma o trem parou.',
  }
  return finishCreation(draft)
}

const instance = (snapshot, extra) => ({
  schema_version: 1,
  snapshot,
  quantity: 1,
  equipped: false,
  state: {},
  modifications: [],
  curses: [],
  adjustments: [],
  notes: '',
  ...extra,
})

export const TICKET_NAME = 'Bilhete amassado'

export function createInventory(rules) {
  return [
    instance({
      schema_version: 1,
      name: TICKET_NAME,
      type: 'item',
      description: 'Uma das pontas foi arrancada. A tinta ainda está fresca.',
      secondary_elements: [],
      rules: structuredClone(rules),
      mechanics: {category: '', weight: 0},
      effects: [],
    }),
    instance(officialItemSnapshot(CATALOG.official_items[0], rules), {equipped: true}),
  ]
}
