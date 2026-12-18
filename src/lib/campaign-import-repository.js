// Grava uma importação de NPCs e criaturas já validada (campaign-import.js).
// Fichas (NPC com ficha e criaturas) entram num único insert; NPCs sem ficha
// entram num segundo insert, seguido das anotações do mestre.
const checked = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}

export async function saveCampaignImport(client, campaignId, {rows = [], narratives = []}) {
  const summary = {sheets: 0, creatures: 0, narratives: 0, notesError: ''}
  if (rows.length) {
    const created = await checked(
      client
        .from('campaign_characters')
        .insert(rows.map(row => ({...row, campaign_id: campaignId})))
        .select('id,kind')
    )
    summary.sheets = (created ?? []).filter(row => row.kind === 'npc').length
    summary.creatures = (created ?? []).filter(row => row.kind === 'creature').length
  }
  if (narratives.length) {
    const created =
      (await checked(
        client
          .from('narrative_npcs')
          .insert(narratives.map(item => ({campaign_id: campaignId, name: item.name})))
          .select('id,name')
      )) ?? []
    summary.narratives = created.length
    // O retorno segue a ordem do insert; o nome confirma o par antes de gravar as anotações.
    const notes = created.flatMap((row, index) => {
      const source = narratives[index]
      return source && source.name === row.name && (source.description || source.notes)
        ? [{npc_id: row.id, campaign_id: campaignId, description: source.description, notes: source.notes}]
        : []
    })
    if (notes.length)
      try {
        await checked(client.from('narrative_npc_notes').insert(notes).select('npc_id'))
      } catch (cause) {
        summary.notesError = cause?.message ?? 'erro desconhecido'
      }
  }
  return summary
}

export function importSummaryText(summary) {
  const parts = [
    summary.sheets && `${summary.sheets} NPC${summary.sheets === 1 ? '' : 's'} com ficha`,
    summary.narratives && `${summary.narratives} NPC${summary.narratives === 1 ? '' : 's'} sem ficha`,
    summary.creatures && `${summary.creatures} criatura${summary.creatures === 1 ? '' : 's'}`,
  ].filter(Boolean)
  const text = parts.length ? `Importado: ${parts.join(', ')}.` : 'Nada foi importado.'
  return summary.notesError
    ? `${text} As anotações dos NPCs sem ficha não foram salvas (${summary.notesError}); adicione pelo editor.`
    : text
}
