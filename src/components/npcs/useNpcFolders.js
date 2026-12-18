import {useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {supabase} from '../../lib/supabase'
import {queryClient} from '../../lib/query-cache.js'
import {campaignNpcFoldersQuery, npcFolderFields, npcFolderItemFields} from '../../lib/mesa-queries.js'
import {npcItemColumn} from '../../lib/npc-folders.js'

const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}

/** Pastas de NPCs: uma leitura em cache e gravações que atualizam o cache sem recarregar. */
export function useNpcFolders(campaignId, scope, onError) {
  const options = campaignNpcFoldersQuery(supabase, scope, campaignId)
  const query = useQuery(options, queryClient)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const folders = query.data?.folders ?? [],
    items = query.data?.items ?? []
  const patch = change =>
    queryClient.setQueryData(options.queryKey, current => change(current ?? {folders: [], items: []}))

  async function run(operation) {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    onError('')
    try {
      // Uma leitura em andamento não pode sobrescrever a gravação com dados antigos.
      await queryClient.cancelQueries({queryKey: options.queryKey, exact: true})
      await operation()
      return true
    } catch (cause) {
      onError(cause.message)
      void query.refetch()
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return {
    // Sem a migração das pastas, a lista continua funcionando como antes.
    ready: Boolean(query.data),
    busy,
    folders,
    items,
    create: (kind, name, parentId) =>
      run(async () => {
        const siblings = folders.filter(
          folder => folder.kind === kind && (folder.parent_id ?? null) === (parentId ?? null)
        )
        const created = await result(
          supabase
            .from('campaign_npc_folders')
            .insert({
              campaign_id: campaignId,
              parent_id: parentId ?? null,
              kind,
              name,
              sort_order: siblings.reduce((top, folder) => Math.max(top, folder.sort_order ?? 0), 0) + 1,
            })
            .select(npcFolderFields)
            .single()
        )
        patch(data => ({...data, folders: [...data.folders, created]}))
      }),
    rename: (folder, name) =>
      run(async () => {
        const updated = await result(
          supabase.from('campaign_npc_folders').update({name}).eq('id', folder.id).select(npcFolderFields).single()
        )
        patch(data => ({...data, folders: data.folders.map(item => (item.id === updated.id ? updated : item))}))
      }),
    remove: folder =>
      run(async () => {
        await result(supabase.from('campaign_npc_folders').delete().eq('id', folder.id))
        patch(data => ({
          folders: data.folders
            .filter(item => item.id !== folder.id)
            .map(item => (item.parent_id === folder.id ? {...item, parent_id: null} : item)),
          items: data.items.filter(item => item.folder_id !== folder.id),
        }))
      }),
    move: (entry, folderId) =>
      run(async () => {
        const column = npcItemColumn(entry.kind)
        const current = items.find(item => item[column] === entry.id)
        if ((current?.folder_id ?? null) === (folderId ?? null)) return
        const table = supabase.from('campaign_npc_folder_items')
        let saved = null
        if (!folderId) await result(table.delete().eq('id', current.id))
        else if (current)
          saved = await result(
            table.update({folder_id: folderId}).eq('id', current.id).select(npcFolderItemFields).single()
          )
        else
          saved = await result(
            table
              .insert({campaign_id: campaignId, folder_id: folderId, [column]: entry.id})
              .select(npcFolderItemFields)
              .single()
          )
        patch(data => ({
          ...data,
          items: [...data.items.filter(item => item[column] !== entry.id), ...(saved ? [saved] : [])],
        }))
      }),
  }
}
