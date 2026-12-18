// Escreve em JSON, na saída padrão, os nomes oficiais que o guia do importador lista.
// Lê as migrações num banco local em memória; não acessa o Supabase.
// Uso: node scripts/export-import-catalog.mjs   (chamado por generate-campaign-import-guide.py)
import {mesaCatalogs, mesaDatabase} from '../tests/helpers/mesa-database.mjs'
import {EQUIPMENT_UPGRADES, RANKS} from '../src/domain/rules/equipment-customization.js'
import {SURVIVOR_SPECIALIZATIONS} from '../src/domain/rules/survivor-specialization.js'
import {progressionMilestones} from '../src/domain/rules/progression-milestones.js'

const db = await mesaDatabase()
const {items, abilities, origins, rituals} = await mesaCatalogs(db)
await db.close()
const classes = ['combatente', 'especialista', 'ocultista']
const of = (group, family) => abilities.filter(row => row.group_name === group && (!family || row.family === family))

const result = {
  classes: classes.map(id => ({
    id,
    milestones: progressionMilestones(id).map(row => [row.nex, row.label]),
    trails: [...new Set(of('trilha', id).map(row => row.track))].map(track => ({
      track,
      abilities: of('trilha', id)
        .filter(row => row.track === track)
        .sort((a, b) => a.nex - b.nex)
        .map(row => [row.nex, row.name]),
    })),
    powers: of('poder', id).map(row => [row.name, row.data.requisitos ?? '']),
  })),
  paranormal: of('poder_paranormal').map(row => [row.name, row.element ?? row.data.elemento ?? '']),
  origins: origins.map(row => [row.name, (row.trained_skills ?? []).join(' e '), row.power_name]),
  items: items.map(row => ({
    id: row.id,
    name: row.name,
    group: [row.section, row.subgroup].filter(Boolean).join(' · '),
    choices: [
      ...(row.data.requer_escolha ?? []),
      ...(row.data.formas_dano ? [`attack_form (${Object.keys(row.data.formas_dano).join(' ou ')})`] : []),
      ...(row.data.mecanicas?.categoria_por_circulo ? ['circulo'] : []),
    ],
  })),
  upgrades: EQUIPMENT_UPGRADES.map(row => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    target: row.targetType,
    parameters: Object.keys(row.parameters ?? {}),
  })),
  rituals: rituals.map(row => ({
    name: row.name,
    circle: row.circle,
    element: row.element,
    elements: row.element === 'Varia' ? (row.data?.elementos ?? []) : [],
  })),
  ranks: RANKS.map(row => row.label),
  specializations: Object.entries(SURVIVOR_SPECIALIZATIONS),
}
process.stdout.write(JSON.stringify(result))
