// Anotações da cena: gravação compatível com os grants do banco.
/**
 * Grava a nota sem upsert: o upsert do PostgREST reescreve também scene_id, e o
 * banco só libera UPDATE no texto. Atualiza primeiro; se ainda não existe, insere.
 */
export async function saveSceneNote(client, sceneId, body) {
  const updated = await client.from('tabletop_scene_notes').update({body}).eq('scene_id', sceneId).select('scene_id')
  if (updated.error) return updated
  if (updated.data?.length) return {error: null}
  const inserted = await client.from('tabletop_scene_notes').insert({scene_id: sceneId, body})
  // Outra aba criou a nota no meio do caminho: agora é só atualizar.
  if (inserted.error?.code === '23505')
    return client.from('tabletop_scene_notes').update({body}).eq('scene_id', sceneId)
  return inserted
}
