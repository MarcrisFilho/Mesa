// Preferência privada de layout: uma linha por conta e ficha lógica (a RLS só devolve a própria).
import {writePreferences} from '../domain/sheet-layout/document.js'
import {cacheTime, currentQueryIdentity, guardedQuery, queryClient} from './query-cache.js'

export const sheetLayoutsEnabled = import.meta.env?.VITE_LAYOUT_FICHA === 'true'
// Depois disto a ficha abre na original; os layouts chegam quando chegarem.
export const LAYOUT_WAIT = 2500

export const sheetLayoutQuery = (client, scope, column, id) => ({
  queryKey: ['mesa', scope, 'sheet-layout', column, id],
  staleTime: cacheTime.sheet,
  retry: false,
  queryFn: guardedQuery(scope, async ({signal}) => {
    const query = client.from('sheet_layout_preferences').select('revision,document').eq(column, id)
    const {data, error} = await (query.abortSignal?.(signal) ?? query).maybeSingle()
    if (error) throw error
    return {revision: data?.revision ?? 0, document: data?.document ?? null}
  }),
})

// Nunca falha nem segura a ficha: no máximo ela abre na original.
export function prefetchSheetLayout(client, scope, column, id) {
  if (!sheetLayoutsEnabled) return null
  let timer
  const wait = new Promise(resolve => {
    timer = setTimeout(resolve, LAYOUT_WAIT)
  })
  return Promise.race([queryClient.prefetchQuery(sheetLayoutQuery(client, scope, column, id)), wait]).finally(() =>
    clearTimeout(timer)
  )
}

export async function saveSheetLayouts(client, {scope, column, id, revision, prefs}) {
  const {data, error} = await client.rpc('save_sheet_layout_preferences', {
    p_character: column === 'character_id' ? id : null,
    p_campaign_character: column === 'campaign_character_id' ? id : null,
    p_revision: revision,
    p_document: writePreferences(prefs),
  })
  if (error) throw error
  if (scope !== currentQueryIdentity()) throw new Error('A conta mudou antes de salvar.')
  queryClient.setQueryData(sheetLayoutQuery(client, scope, column, id).queryKey, data)
}
