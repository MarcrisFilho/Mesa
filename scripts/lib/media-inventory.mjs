export const bucket = 'mesa-images'
export const assetFields =
  'id,uploaded_by,character_id,campaign_character_id,campaign_id,creation_id,slot,visibility,mime_type,byte_size,object_path,created_at'
export const uuidPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
export const uuid = new RegExp(`^${uuidPattern}$`, 'i')
export const objectPath = new RegExp(`^${uuidPattern}/${uuidPattern}\\.(?:png|jpg|webp)$`, 'i')

const sources = {
  tabletop_scenes: 'id,campaign_id,status,width,height,map_asset_id,cover_asset_id',
  tabletop_tokens: 'id,scene_id,image_asset_id,automatic_image_asset_id',
  tabletop_team_status: 'link_id,campaign_id,portrait_asset_id',
  narrative_npcs: 'id,campaign_id,portrait_asset_id,token_asset_id',
  campaign_clues: 'id,campaign_id,media_asset_id',
  clue_revelations: 'id,campaign_id,media_asset_id',
  campaign_deletion_jobs: 'id,campaign_id,status',
  campaign_deletion_files: 'id,job_id,source_asset_id,source_path,target_asset_id,target_path,copied_at,deleted_at',
  characters: 'id,sheet_data',
  campaign_characters: 'id,campaign_id,sheet_data',
  creations: 'id,campaign_id,document',
  creation_shares: 'id,campaign_id,snapshot',
  content_instances: 'id,character_id,campaign_character_id,data',
  progression_events: 'id,snapshot',
  campaign_events: 'id,payload',
  tabletop_events: 'id,payload',
  legacy_character_backups:
    'id,original_row,copied_row,original_instances,copied_instances,original_assets,copied_assets,original_progression,copied_progression',
}
const historical = new Set([
  'legacy_character_backups',
  'progression_events',
  'campaign_deletion_files',
  'campaign_events',
  'tabletop_events',
  'creation_shares',
])
const checked = async (request, label) => {
  const {data, error} = await request
  if (error) throw Error(label)
  return data
}

async function pages(build, label, key = 'id') {
  const rows = []
  for (let page = 0; page < 4; page++) {
    const received =
      (await checked(
        build()
          .order(key)
          .range(page * 150, page * 150 + 149),
        label
      )) ?? []
    rows.push(...received)
    if (received.length < 150) return rows
  }
  throw Error(label + ' ultrapassou o limite de 600 linhas')
}

function storageObject(row, path) {
  return {
    path,
    bytes: Number.isSafeInteger(row.metadata?.size) ? row.metadata.size : null,
    mime: row.metadata?.mimetype ?? null,
    etag: typeof row.metadata?.eTag === 'string' ? row.metadata.eTag : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
async function listObjects(client) {
  const storage = client.storage.from(bucket),
    objects = []
  // The Storage listing is metadata-only. Prefixes correspond to uploader IDs.
  const list = prefix => storage.list(prefix, {limit: 300, sortBy: {column: 'name', order: 'asc'}})
  const root = await checked(list(''), 'lista do bucket')
  if (root.length === 300) throw Error('Lista do bucket excede o limite')
  for (const entry of root) {
    if (entry.id) {
      objects.push(storageObject(entry, entry.name))
      continue
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(entry.name) || ['.', '..'].includes(entry.name))
      throw Error('Prefixo Storage não suportado')
    const rows = await checked(list(entry.name), 'lista de prefixo')
    if (rows.length === 300 || rows.some(row => !row.id)) throw Error('Prefixo Storage incompleto ou aninhado')
    for (const row of rows) objects.push(storageObject(row, `${entry.name}/${row.name}`))
  }
  return objects
}

export async function collectInventory(client) {
  const objects = await listObjects(client)
  const assets = await pages(() => client.from('media_assets').select(assetFields), 'catálogo de mídia')
  const thumbs = await pages(
    () => client.from('media_assets').select('id').not('thumbnail_data', 'is', null),
    'presença de miniaturas'
  )
  const rows = {},
    unavailable = []
  for (const [table, projection] of Object.entries(sources)) {
    try {
      rows[table] = await pages(
        () => client.from(table).select(projection),
        table,
        table === 'tabletop_team_status' ? 'link_id' : 'id'
      )
    } catch {
      unavailable.push(table)
    }
  }
  // A fila não faz parte do esquema público. Um token de serviço sem sessão de mestre
  // não representa nenhum proprietário no RPC pending_tabletop_images.
  return describeInventory({
    assets,
    objects,
    thumbs,
    rows,
    unavailable: [...unavailable, 'private.tabletop_image_cleanup'],
  })
}

function referenceIndex(rows, ids, paths) {
  const index = new Map(),
    idExpression = new RegExp(uuidPattern, 'gi'),
    pathExpression = new RegExp(`${uuidPattern}/${uuidPattern}\\.(?:png|jpg|webp)`, 'gi')
  const add = (key, ref) => {
    const hits = index.get(key) ?? []
    if (
      !hits.some(
        item => item.table === ref.table && item.row === ref.row && item.field === ref.field && item.match === ref.match
      )
    )
      hits.push(ref)
    index.set(key, hits)
  }
  function scan(value, ref) {
    if (typeof value === 'string') {
      for (const [path] of value.matchAll(pathExpression))
        if (paths.has(path.toLowerCase())) add(path.toLowerCase(), {...ref, match: 'path'})
      for (const [id] of value.matchAll(idExpression))
        if (ids.has(id.toLowerCase())) add(id.toLowerCase(), {...ref, match: 'id'})
    } else if (value && typeof value === 'object')
      for (const [key, child] of Object.entries(value))
        scan(child, {...ref, field: `${ref.field}.${/^[a-zA-Z0-9_]{1,60}$/.test(key) ? key : '[chave]'}`})
  }
  for (const [table, items] of Object.entries(rows))
    for (const row of items) {
      const id = row.id ?? row.link_id
      if (!uuid.test(id ?? '')) continue
      for (const [field, value] of Object.entries(row))
        if (!['id', 'link_id', 'campaign_id', 'character_id', 'campaign_character_id', 'job_id'].includes(field))
          scan(value, {table, row: id, field, historical: historical.has(table)})
    }
  return index
}

export function describeInventory({
  assets,
  objects,
  thumbs,
  rows,
  unavailable = [],
  queuedPaths = [],
  observedAt = new Date().toISOString(),
}) {
  const withThumb = new Set(thumbs.map(row => row.id)),
    metadata = new Map(assets.map(row => [row.object_path, row])),
    byPath = new Map(objects.map(row => [row.path, row]))
  const managedIds = new Set(assets.map(row => row.id.toLowerCase()))
  for (const file of objects)
    if (objectPath.test(file.path)) managedIds.add(file.path.split('/')[1].split('.')[0].toLowerCase())
  const indexes = referenceIndex(
    rows,
    managedIds,
    new Set([...byPath.keys()].filter(path => objectPath.test(path)).map(path => path.toLowerCase()))
  )
  const queued = new Set(queuedPaths),
    jobs = new Map((rows.campaign_deletion_jobs ?? []).map(row => [row.id, row]))
  const manifests = rows.campaign_deletion_files ?? []
  const latest = new Map()
  for (const row of [...assets].sort(
    (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id.localeCompare(a.id)
  ))
    if (row.campaign_id && row.slot === 'cover' && !latest.has(row.campaign_id)) latest.set(row.campaign_id, row.id)
  const inventory = [...new Set([...byPath.keys(), ...metadata.keys()])]
    .map(path => {
      const object = byPath.get(path),
        asset = metadata.get(path),
        id = asset?.id ?? (objectPath.test(path) ? path.split('/')[1].split('.')[0] : null)
      const refs = [
        ...(id ? (indexes.get(id.toLowerCase()) ?? []) : []),
        ...(indexes.get(path.toLowerCase()) ?? []),
      ].filter(ref => asset || ref.match === 'path')
      const direct = refs.some(ref => !ref.historical),
        archive = refs.some(ref => ref.historical)
      const manifest = manifests.find(row => row.source_path === path || row.target_path === path)
      const job = manifest && jobs.get(manifest.job_id)
      const deletionInProgress = Boolean(
        (job && job.status !== 'complete') ||
        (asset?.campaign_id &&
          [...jobs.values()].some(row => row.campaign_id === asset.campaign_id && row.status !== 'complete'))
      )
      const category = refs.some(ref => ref.table === 'tabletop_scenes' && ref.field === 'map_asset_id')
        ? 'map'
        : refs.some(ref => ['campaign_clues', 'clue_revelations'].includes(ref.table))
          ? 'clue'
          : asset?.slot === 'scene_cover'
            ? 'sceneCover'
            : asset?.slot === 'image'
              ? asset.creation_id
                ? 'creation'
                : 'other'
              : (asset?.slot ?? 'unregistered')
      const recent = Date.parse(observedAt) - Date.parse(object?.createdAt ?? asset?.created_at) < 7 * 86_400_000
      let classification, reason
      if (
        queued.has(path) ||
        (manifest && job?.status === 'cleanup' && manifest.source_path === path && !manifest.deleted_at)
      ) {
        classification = 'pendente de limpeza'
        reason = 'Caminho consta de fila ou manifesto em limpeza.'
      } else if (deletionInProgress) {
        classification = 'revisão manual'
        reason = 'Manifesto ou campanha com exclusão em andamento.'
      } else if (!object) {
        classification = 'revisão manual'
        reason = recent ? 'Reserva recente sem objeto.' : 'Registro sem objeto na listagem.'
      } else if (!asset) {
        classification =
          direct || recent || (id && assets.some(row => row.id === id))
            ? 'revisão manual'
            : archive || manifest
              ? 'histórico legítimo'
              : 'possível órfão'
        reason = direct
          ? 'Caminho literal aparece em uma referência ativa.'
          : recent
            ? 'Objeto recente sem registro; possível upload interrompido.'
            : archive || manifest
              ? 'Caminho consta em histórico ou manifesto.'
              : id && assets.some(row => row.id === id)
                ? 'Há registro do mesmo ID em outro caminho.'
                : 'Sem correspondência no catálogo ou nas fontes consultadas; fila privada pode conter o caminho.'
      } else if (object.bytes !== asset.byte_size || (object.mime && object.mime !== asset.mime_type)) {
        classification = 'revisão manual'
        reason = 'Tamanho ou MIME diverge do catálogo.'
      } else if (direct || latest.get(asset.campaign_id) === asset.id) {
        classification = 'ativo'
        reason = direct ? 'Referência de uso observada.' : 'Última capa registrada da campanha.'
      } else if (archive || asset.slot === 'cover') {
        classification = 'histórico legítimo'
        reason = archive ? 'Identificador presente em histórico ou snapshot.' : 'Capa anterior do mesmo acervo.'
      } else if (asset?.slot === 'token' || asset?.slot === 'portrait' || asset?.creation_id) {
        classification = 'reutilizável'
        reason = 'Ativo no catálogo do alvo; ausência de instância direta não elimina uso futuro.'
      } else {
        classification = 'revisão manual'
        reason = 'Imagem catalogada sem vínculo de uso observado.'
      }
      const hasThumbnail = withThumb.has(id),
        personalPortrait = category === 'portrait' && Boolean(asset?.character_id)
      const priority =
        category === 'map' && classification === 'ativo'
          ? 1
          : personalPortrait && !hasThumbnail
            ? 2
            : personalPortrait && asset?.mime_type === 'image/png' && asset.byte_size >= 512 * 1024
              ? 3
              : ['cover', 'sceneCover'].includes(category) && (!hasThumbnail || asset?.mime_type !== 'image/webp')
                ? 4
                : category === 'token' && asset?.mime_type === 'image/png' && asset.byte_size >= 128 * 1024
                  ? 5
                  : null
      const mapDimensions = (rows.tabletop_scenes ?? [])
        .filter(scene => scene.map_asset_id === id)
        .map(scene => ({scene: scene.id, width: scene.width, height: scene.height, status: scene.status}))
      return {
        path,
        asset,
        object,
        id,
        category,
        hasThumbnail,
        classification,
        reason,
        references: refs,
        mapDimensions,
        priority:
          object && asset && ['ativo', 'reutilizável', 'histórico legítimo'].includes(classification) ? priority : null,
      }
    })
    .sort(
      (a, b) =>
        (a.priority ?? 99) - (b.priority ?? 99) ||
        Number(b.mapDimensions.some(map => map.status === 'active')) -
          Number(a.mapDimensions.some(map => map.status === 'active')) ||
        Number(b.classification === 'ativo') - Number(a.classification === 'ativo') ||
        (b.object?.bytes ?? 0) - (a.object?.bytes ?? 0) ||
        a.path.localeCompare(b.path)
    )
  const groups = new Map()
  for (const item of inventory)
    if (item.object?.etag && item.object.bytes !== null) {
      const key = `${item.object.bytes}:${item.object.etag}`,
        group = groups.get(key) ?? []
      group.push(item)
      groups.set(key, group)
    }
  const contexts = items =>
    new Set(
      items.map(
        ({asset}) =>
          asset &&
          JSON.stringify([
            asset.uploaded_by,
            asset.visibility,
            asset.slot,
            asset.character_id,
            asset.campaign_character_id,
            asset.campaign_id,
            asset.creation_id,
          ])
      )
    )
  const duplicates = [...groups.values()]
    .filter(group => group.length > 1)
    .map(group => ({
      paths: group.map(row => row.path),
      bytes: group[0].object.bytes,
      sameContext: group.every(row => row.asset) && contexts(group).size === 1,
      strongHashConfirmed: false,
    }))
  return {
    version: 1,
    observedAt,
    bucket,
    unavailable,
    inventory,
    duplicates,
    summary: {
      physicalObjects: objects.length,
      physicalBytes: objects.reduce((sum, row) => sum + (row.bytes ?? 0), 0),
      unknownSizes: objects.filter(row => row.bytes === null).length,
      catalog: assets.length,
      withoutCatalog: objects.filter(row => !metadata.has(row.path)).length,
      personalPortraits: inventory.filter(row => row.asset?.character_id && row.category === 'portrait').length,
      personalWithoutThumbnail: inventory.filter(
        row => row.asset?.character_id && row.category === 'portrait' && !row.hasThumbnail
      ).length,
      png: objects.filter(row => row.mime === 'image/png').length,
      pngBytes: objects.filter(row => row.mime === 'image/png').reduce((sum, row) => sum + (row.bytes ?? 0), 0),
      duplicateCandidates: duplicates.reduce((sum, row) => sum + row.paths.length - 1, 0),
    },
  }
}
