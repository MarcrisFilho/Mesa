import {adaptSheet, prepareSheetSave} from '../../domain/character-sheet.js'
import {createCharacterRepository} from '../../lib/character-repository.js'
import {cacheKey, currentQueryIdentity, queryClient, setRevisionedRow} from '../../lib/query-cache.js'

export function makeDraft(row) {
  const adapted = adaptSheet(row.sheet_data)
  return {
    ...adapted,
    draft: adapted.sheet ? {name: row.name, concept: row.concept ?? row.notes ?? '', sheet_data: adapted.sheet} : null,
  }
}

// O gravador é um só por ficha em toda a sessão. A ficha aberta e o painel de combate usam estas
// mesmas opções, senão a segunda tela herdaria um gravador que não sabe salvar o que ela edita.
export function characterWriterOptions({client, table, row, campaignId, draft = makeDraft(row).draft}) {
  const scope = currentQueryIdentity()
  const target = table === 'characters' ? {character_id: row.id} : {campaign_character_id: row.id}
  return {
    row,
    draft,
    prepare: (snapshot, prior) => {
      const prepared = prepareSheetSave(snapshot, prior)
      return {
        name: prepared.name,
        sheet_data: prepared.sheet_data,
        [table === 'characters' ? 'concept' : 'notes']: prepared.concept,
      }
    },
    save: (prior, payload) => createCharacterRepository(client).save(table, prior, payload),
    load: () => createCharacterRepository(client).load(table, row.id),
    act: async op => {
      const {
        data,
        error: callError,
        response,
      } = await client.functions.invoke('game-action', {
        body: {command_id: op.command_id, ...target, resource: op.key, delta: op.delta, reason: op.reason},
      })
      if (callError) {
        // Mostra o motivo enviado pelo servidor, não o genérico "non-2xx".
        const payload = await (response ?? callError.context)?.json?.().catch(() => null)
        throw new Error(payload?.error ?? callError.message)
      }
      return data
    },
    adapt: saved => {
      const next = makeDraft(saved).draft
      if (!next) throw new Error('A ficha salva não pôde ser reaberta.')
      return next
    },
    onSaved: saved => {
      if (!scope || scope !== currentQueryIdentity()) return
      setRevisionedRow(cacheKey.sheet(scope, table, row.id), saved)
      if (table === 'characters')
        queryClient.setQueryData(cacheKey.library(scope, 'jogador'), old =>
          old
            ? {
                ...old,
                characters: old.characters.map(item =>
                  item.id === row.id && Number(saved.revision) >= Number(item.revision) ? saved : item
                ),
              }
            : undefined
        )
      if (campaignId)
        queryClient.setQueryData(cacheKey.campaignPart(scope, campaignId, 'entities'), old =>
          old?.map(item =>
            item.id === (row.linkId ?? row.id) && Number(saved.revision) >= Number(item.revision)
              ? {...item, name: saved.name, sheet_data: saved.sheet_data, revision: saved.revision}
              : item
          )
        )
    },
  }
}
