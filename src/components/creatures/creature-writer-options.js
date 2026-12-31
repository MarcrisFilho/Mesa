import {creatureDocument, validateCreature} from '../../domain/rules/creature-sheet.js'
import {creatureProfile} from '../../domain/rules/creature-profile.js'
import {createCharacterRepository} from '../../lib/character-repository.js'

// O rascunho leva o perfil (elementos, poderes...) junto; creature_v1 continua no contrato do banco.
export const adaptCreatureRow = row => ({...creatureDocument(row), profile: creatureProfile(row)})

// Mesmas opções na ficha da criatura e no painel de combate: o gravador é um só por ficha.
export function creatureWriterOptions({client, row}) {
  const table = 'campaign_characters'
  return {
    row,
    draft: adaptCreatureRow(row),
    adapt: adaptCreatureRow,
    delay: 650,
    prepare: (snapshot, prior) => {
      const {profile, ...creature} = snapshot
      validateCreature(creature)
      const source = prior.sheet_data ?? {},
        modules = source.modules ?? {}
      const {present, ...storedProfile} = profile ?? {}
      const sheet_data = {
        ...source,
        modules: {
          ...modules,
          creature_v1: creature,
          ...(present ? {creature_profile_v1: storedProfile} : {}),
          token_state_v1: {...modules.token_state_v1, normal_asset_id: creature.tokenId ?? null},
        },
      }
      return {name: creature.name.trim(), sheet_data}
    },
    save: (prior, payload) => createCharacterRepository(client).save(table, prior, payload),
  }
}

const values = card => ({
  current: card.pv_current == null ? '' : String(card.pv_current),
  max: card.pv_max == null ? '' : String(card.pv_max),
  conditions: (card.conditions ?? []).map(condition => condition.label ?? condition.id).join('\n'),
})
export const instanceNumber = raw => (raw.trim() === '' ? null : Number(raw))

// Vida da criatura dentro de um combate iniciado: pertence ao participante, não à ficha.
export function instanceWriterOptions(instance, onSave) {
  const id = instance.participant_id,
    row = {id, revision: instance.instance_revision, data: values(instance)}
  return {
    row,
    draft: row.data,
    adapt: saved => saved.data,
    prepare: data => ({data}),
    save: async (prior, {data}) => {
      const saved = await onSave(id, {
        revision: prior.revision,
        current: instanceNumber(data.current),
        max: instanceNumber(data.max),
        conditions: data.conditions ? data.conditions.split('\n') : [],
      })
      return {id, revision: saved.instance_revision, data: values(saved)}
    },
  }
}
