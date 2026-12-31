import {useMemo, useRef} from 'react'
import {calculateResource} from '../../domain/rules/character-calculations.js'
import {changedHealth, linkedSheetRow} from '../../lib/table-board.js'
import {characterWriterOptions} from '../character/sheet-writer-options.js'
import {creatureWriterOptions, instanceNumber, instanceWriterOptions} from '../creatures/creature-writer-options.js'
import useSessionSheetWriter from '../character/useSessionSheetWriter.js'

const issue = (writer, view) => ({
  error: view.error,
  retry: view.error && !view.conflict ? () => writer.retry() : undefined,
})

// Os três ganchos devolvem {current, max, change(delta), error, retry}. Cada um usa o mesmo gravador
// da ficha aberta, então a vida é sempre uma só. Monte o componente com key = id da ficha.

/** Vida de uma criatura pela ficha dela. `record` é a linha de campaign_characters. */
export function useCreatureHealth({client, record}) {
  const [writer, view] = useSessionSheetWriter(
    ['campaign_characters', record.id],
    creatureWriterOptions({client, row: record})
  )
  const {hp} = view.draft
  return {
    current: hp.current,
    max: hp.max,
    change: delta =>
      writer.edit(next => {
        const value = changedHealth(next.hp, delta)
        if (value !== null) next.hp.current = value
      }),
    ...issue(writer, view),
  }
}

/** Vida de NPC com ficha ou de personagem de jogador. `member` é a linha da equipe (só jogador). */
export function useCharacterHealth({client, record, member, campaignId}) {
  const row = useMemo(() => linkedSheetRow(record), [record])
  const table = row.liveLink ? 'characters' : 'campaign_characters'
  const options = useMemo(
    () => characterWriterOptions({client, table, row, campaignId}),
    [client, table, row, campaignId]
  )
  const [writer, view] = useSessionSheetWriter([table, row.id], options)
  const sheet = view.draft?.sheet_data
  const max = useMemo(() => {
    if (member?.pv_max != null) return Number(member.pv_max)
    try {
      return sheet ? calculateResource(sheet, 'pv', []).effective : null
    } catch {
      return sheet?.resources?.pv?.max ?? null
    }
  }, [member?.pv_max, sheet])
  // O jogador também mexe na própria vida, e o mestre só recebe o valor novo pela equipe. O número
  // gravado aqui vale até a equipe trazer o próximo.
  const told = member?.pv_current == null ? null : Number(member.pv_current)
  const saved = sheet?.resources?.pv?.current ?? null
  const held = useRef({revision: view.base?.revision, told})
  if (held.current.told !== told) held.current = {revision: view.base?.revision, told}
  const ownNewer = view.base?.revision !== held.current.revision
  let current = told === null || ownNewer ? saved : told
  for (const op of view.queue) if (op.key === 'pv' && current !== null) current = Math.max(0, current + op.delta)
  return {
    current,
    max,
    change:
      current === null || !view.draft
        ? undefined
        : delta => writer.enqueueResource('pv', delta, 'Ajuste no painel de combate', []),
    ...issue(writer, view),
  }
}

/** Vida de uma criatura dentro do combate iniciado: é do participante, e a ficha fica intacta. */
export function useInstanceHealth({instance, onSave}) {
  const [writer, view] = useSessionSheetWriter(
    ['encounter_creature', instance.participant_id],
    instanceWriterOptions(instance, onSave)
  )
  const current = instanceNumber(view.draft.current),
    max = instanceNumber(view.draft.max)
  return {
    current,
    max,
    change: delta =>
      writer.edit(
        next => {
          const value = changedHealth({current: instanceNumber(next.current), max: instanceNumber(next.max)}, delta)
          if (value !== null) next.current = String(value)
        },
        {immediate: true}
      ),
    ...issue(writer, view),
  }
}
