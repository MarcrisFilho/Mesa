import {evaluateDice} from '../../../src/domain/dice/engine.js'
import {validateDocument} from '../../../src/domain/contracts.js'
import {creatureDocument, validateCreature} from '../../../src/domain/rules/creature-sheet.js'
import {creatureSkillProfile, sheetSkillProfile} from '../../../src/domain/rules/test-profile.js'

export async function startEncounter({admin, actor, body, die}) {
  const request = {p_actor: actor, p_encounter: body.encounter_id, p_revision: body.expected_revision}
  const {data: context, error} = await admin.rpc('load_encounter_start_v2', request)
  if (error || !context)
    return {status: error?.code === '42501' ? 403 : 409, error: error?.message ?? 'Combate indisponível.'}
  if (context.status !== 'prepared') return {status: 200, data: context}
  const release = () =>
    admin.rpc('release_encounter_start_v2', {p_actor: actor, p_encounter: body.encounter_id, p_claim: context.claim})
  const rolls = [],
    profiles = new Map()
  for (const participant of context.automatic) {
    try {
      const row = context.sheets[participant.campaign_character_id]
      let profile = profiles.get(participant.campaign_character_id)
      if (!profile) {
        if (row.kind === 'creature') {
          const creature = creatureDocument(row)
          validateCreature(creature)
          profile = creatureSkillProfile(creature, creature.tests.Iniciativa)
        } else {
          if (!validateDocument('sheet', row.sheet_data) || row.instances.length > 500)
            throw Error('Ficha incompatível.')
          const skill = row.sheet_data.skills.find(skill => skill.id === 'iniciativa')
          if (!skill) throw Error('Perícia indisponível.')
          profile = sheetSkillProfile(row.sheet_data, skill, [], row.instances)
        }
        profiles.set(participant.campaign_character_id, profile)
      }
      const {expression, selection, bonus} = profile
      rolls.push({
        id: participant.id,
        revision: row.revision,
        inventory: row.inventory,
        result: {expression, selection, ...evaluateDice(expression, {selection, bonus, die})},
      })
    } catch {
      await release()
      return {status: 422, error: `Revise a iniciativa na ficha de ${participant.display_name} antes de iniciar.`}
    }
  }
  const saved = await admin.rpc('start_encounter_v2', {...request, p_claim: context.claim, p_rolls: rolls})
  if (saved.error || !saved.data) {
    await release()
    return {status: saved.error?.code === '42501' ? 403 : 409, error: saved.error?.message ?? 'Início indisponível.'}
  }
  return {status: 200, data: saved.data}
}
