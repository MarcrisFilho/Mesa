// Grava uma importação já validada (campaign-import.js) numa única chamada.
// O banco aplica tudo numa transação: se algo falhar, nada fica pela metade.
export async function saveCampaignImport(client, campaignId, plan) {
  const payload = {
    creations: plan.creations ?? [],
    // Ritual oficial vai só como referência; o banco monta o texto a partir do catálogo.
    characters: (plan.characters ?? []).map(row => ({
      ...row,
      instances: row.instances.map(({data, ...item}) => (item.ritual ? item : {...item, data})),
    })),
    narratives: plan.narratives ?? [],
  }
  const {data, error} = await client.rpc('import_campaign_entities', {p_campaign: campaignId, p_payload: payload})
  if (error) throw error
  return {sheets: 0, creatures: 0, narratives: 0, creations: 0, imagesIgnored: 0, ...data}
}

const count = (value, one, many) => value > 0 && `${value} ${value === 1 ? one : many}`
export function importSummaryText(summary) {
  const parts = [
    count(summary.sheets, 'NPC com ficha', 'NPCs com ficha'),
    count(summary.narratives, 'NPC sem ficha', 'NPCs sem ficha'),
    count(summary.creatures, 'criatura', 'criaturas'),
    count(summary.creations, 'criação homebrew', 'criações homebrew'),
  ].filter(Boolean)
  const text = parts.length ? `Importado: ${parts.join(', ')}.` : 'Nada foi importado.'
  const ignored = summary.imagesIgnored
  return ignored > 0 ? `${text} Imagens ignoradas, por não serem desta campanha: ${ignored}.` : text
}
