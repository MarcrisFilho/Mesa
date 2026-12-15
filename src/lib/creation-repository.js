export class CreationConflict extends Error {
  constructor() {
    super('A Criação mudou, foi removida ou seu acesso foi revogado. O rascunho foi preservado.')
    this.name = 'CreationConflict'
  }
}
export function creationRepository(client) {
  const checked = async q => {
    const {data, error} = await q
    if (error) throw error
    return data
  }
  const listSummaries = () =>
    checked(
      client
        .from('creations')
        .select('id,campaign_id,name:document->>name,type:document->>type,element:document->>element')
        .order('updated_at', {ascending: false})
    )
  const shareSummaries = () =>
    checked(
      client
        .from('creation_shares')
        .select('id,campaign_id,status,name:snapshot->>name')
        .order('created_at', {ascending: false})
    )
  return {
    listSummaries,
    shareSummaries,
    load: id => checked(client.from('creations').select('*').eq('id', id).single()),
    create: payload => checked(client.from('creations').insert(payload).select('*').single()),
    // Importação em lote: um único insert (tudo ou nada) que devolve só o resumo da lista.
    createMany: payloads =>
      checked(
        client
          .from('creations')
          .insert(payloads)
          .select('id,campaign_id,name:document->>name,type:document->>type,element:document->>element')
      ),
    async save(row, document, visibility) {
      const data = await checked(
        client
          .from('creations')
          .update({document, visibility})
          .eq('id', row.id)
          .eq('revision', row.revision)
          .select('*')
          .maybeSingle()
      )
      if (!data) throw new CreationConflict()
      return data
    },
    async remove(row) {
      const data = await checked(
        client.from('creations').delete().eq('id', row.id).eq('revision', row.revision).select('id').maybeSingle()
      )
      if (!data) throw new CreationConflict()
    },
    offer: (creation_id, campaign_id) =>
      checked(client.from('creation_shares').insert({creation_id, campaign_id}).select('*').single()),
    decision: async (row, status) => {
      const data = await checked(
        client
          .from('creation_shares')
          .update({status})
          .eq('id', row.id)
          .eq('status', 'pending')
          .select('*')
          .maybeSingle()
      )
      if (!data) throw new CreationConflict()
      return data
    },
    incorporate: (campaign_id, source_share_id) =>
      checked(
        client
          .from('creations')
          .insert({campaign_id, source_share_id, document: {}, visibility: 'private'})
          .select('*')
          .single()
      ),
  }
}
