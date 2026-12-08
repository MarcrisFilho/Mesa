import {
  cacheKey,
  cacheTime,
  currentQueryIdentity,
  fetchCached,
  guardedQuery,
  queryClient,
  setRevisionedRow,
} from './query-cache.js'
const sheetSaveFields = {
  characters: 'id,revision,updated_at,name,concept,sheet_data',
  campaign_characters: 'id,revision,updated_at,name,notes,sheet_data',
}
export class RevisionConflict extends Error {
  constructor() {
    super(
      'A ficha mudou em outra aba, foi removida ou seu acesso foi revogado. Seu rascunho foi preservado. Recarregue para comparar.'
    )
    this.name = 'RevisionConflict'
  }
}
export async function persistCharacterCreation(client, ownerId, draft, {verifyOnly = false} = {}) {
  const query = verifyOnly
    ? client
        .from('characters')
        .select('id')
        .eq('owner_id', ownerId)
        .contains('sheet_data', {modules: {creation_v1: {request_id: draft.sheet_data.modules.creation_v1.request_id}}})
        .maybeSingle()
    : client
        .from('characters')
        .insert({
          owner_id: ownerId,
          name: draft.name,
          concept: draft.concept,
          ruleset: draft.ruleset,
          sheet_data: draft.sheet_data,
        })
        .select('id')
        .single()
  const {data, error} = await query
  if (error) throw error
  if (!data)
    throw new Error(
      'Criação ainda não localizada. Nenhuma nova inserção foi feita. Confira a biblioteca antes de iniciar outra tentativa.'
    )
  return data.id
}
export function createCharacterRepository(client) {
  const checked = async query => {
    const result = await query
    if (result.error) throw result.error
    return result.data
  }
  const updateCache = (table, row, scope) => {
    if (!scope || scope !== currentQueryIdentity()) return
    if (table === 'characters' || table === 'campaign_characters')
      setRevisionedRow(cacheKey.sheet(scope, table, row.id), row)
    if (table === 'content_instances') {
      const [column, id] = row.character_id
        ? ['character_id', row.character_id]
        : ['campaign_character_id', row.campaign_character_id]
      const key = cacheKey.inventory(scope, column, id)
      void queryClient.cancelQueries({queryKey: key, exact: true})
      queryClient.setQueryData(key, old =>
        old?.map(item => (item.id === row.id && Number(item.revision) <= Number(row.revision) ? row : item))
      )
    }
  }
  return {
    acceptInstance: row => updateCache('content_instances', row, currentQueryIdentity()),
    load: async (table, id, signal) => {
      const scope = currentQueryIdentity()
      const row = await checked(
        signal
          ? client.from(table).select('*').eq('id', id).abortSignal(signal).single()
          : client.from(table).select('*').eq('id', id).single()
      )
      if (!signal) updateCache(table, row, scope)
      return row
    },
    async save(table, row, payload) {
      const scope = currentQueryIdentity()
      const fields = sheetSaveFields[table]
      const data = await checked(
        client
          .from(table)
          .update(payload)
          .eq('id', row.id)
          .eq('revision', row.revision)
          .select(fields ?? '*')
          .maybeSingle()
      )
      if (!data) throw new RevisionConflict()
      // The revision-checked write returns the authoritative editable fields.
      const saved = fields ? {...row, ...data} : data
      updateCache(table, saved, scope)
      return saved
    },
    async remove(table, row) {
      const scope = currentQueryIdentity()
      const data = await checked(
        client.from(table).delete().eq('id', row.id).eq('revision', row.revision).select('id').maybeSingle()
      )
      if (!data) throw new RevisionConflict()
      if (scope === currentQueryIdentity()) {
        if (table === 'characters' || table === 'campaign_characters')
          queryClient.removeQueries({queryKey: cacheKey.sheet(scope, table, row.id), exact: true})
        if (table === 'content_instances') {
          const [column, id] = row.character_id
            ? ['character_id', row.character_id]
            : ['campaign_character_id', row.campaign_character_id]
          const key = cacheKey.inventory(scope, column, id)
          void queryClient.cancelQueries({queryKey: key, exact: true})
          queryClient.setQueryData(key, old => old?.filter(item => item.id !== row.id))
        }
      }
    },
    list: (table, column, id, {fresh = false} = {}) => {
      const query = signal => {
        const request = client.from(table).select('*').eq(column, id).order('created_at', {ascending: true})
        return checked(signal && typeof request.abortSignal === 'function' ? request.abortSignal(signal) : request)
      }
      const scope = currentQueryIdentity()
      return table === 'content_instances' && scope
        ? fetchCached(
            {
              queryKey: cacheKey.inventory(scope, column, id),
              staleTime: cacheTime.inventory,
              queryFn: guardedQuery(scope, ({signal}) => query(signal)),
            },
            {fresh}
          )
        : query()
    },
    async insert(table, payload) {
      const scope = currentQueryIdentity(),
        data = await checked(client.from(table).insert(payload).select('*').single())
      if (scope === currentQueryIdentity() && table === 'content_instances') {
        const [column, id] = data.character_id
          ? ['character_id', data.character_id]
          : ['campaign_character_id', data.campaign_character_id]
        const key = cacheKey.inventory(scope, column, id)
        void queryClient.cancelQueries({queryKey: key, exact: true})
        queryClient.setQueryData(key, old => (old ? [...old.filter(item => item.id !== data.id), data] : undefined))
      }
      return data
    },
  }
}
