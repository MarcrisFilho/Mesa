const equipmentTypes = new Set(['item', 'weapon', 'equipment'])
const managers = new Set(['master', 'admin'])
const deniedStatus = new Set([401, 403, 404])

export function campaignMediaScope(id, area = '') {
  return area ? 'campaign:' + id + ':' + area : 'campaign:' + id
}

export function equipmentImageType(type) {
  return equipmentTypes.has(type)
}

// A categoria vem do componente que conhece o vínculo. O slot, por si só, não
// separa equipamento, mapa e pista nem comprova acesso naquele contexto.
export function privateImagePolicy({user, role, context, asset, scene, media, expanded}) {
  if (!user || !context || !asset?.id || !asset.object_path) return null
  const {id, object_path: path} = asset
  if (scene?.id && scene.campaignId && context === campaignMediaScope(scene.campaignId, 'scene:' + scene.id)) {
    const owner = expanded && scene.master && managers.has(role)
    if (!owner && !scene.shared) return null
    return {
      category: 'maps',
      expanded: Boolean(owner && !scene.shared),
      key: owner ? 'owner-map:' + role : '',
      sharedDiskKey: true,
      expectedId: scene.id,
      query: client => {
        const q = client
          .from('tabletop_scenes')
          .select(owner ? 'id,campaigns!inner(owner_id)' : 'id')
          .eq('id', scene.id)
          .eq('campaign_id', scene.campaignId)
          .eq('map_asset_id', id)
        return owner ? q.eq('campaigns.owner_id', user) : q.eq('status', 'active').eq('visibility', 'campaign')
      },
    }
  }
  if (!expanded || !media?.id) return null
  const category = {
    portrait: 'portraits',
    token: 'tokens',
    equipment: 'equipment',
    npc: 'npcs',
    privateCreation: 'creatures',
  }[media.kind]
  if (!category) return null
  const make = (query, expectedId = id) => ({
    category,
    expanded: true,
    key: JSON.stringify([role, media.kind, media.id, media.campaignId ?? null, media.slot ?? null]),
    query,
    expectedId,
  })
  const assetQuery = (client, projection = 'id') =>
    client.from('media_assets').select(projection).eq('id', id).eq('object_path', path)
  switch (media.kind) {
    case 'portrait':
    case 'token':
      if (context !== 'personal') return null
      return make(client =>
        assetQuery(client, 'id,characters!inner(owner_id)')
          .eq('character_id', media.id)
          .eq('characters.owner_id', user)
          .eq('slot', media.kind)
      )
    case 'equipment':
    case 'privateCreation': {
      if (
        context !==
        (media.campaignId ? campaignMediaScope(media.campaignId, 'creation:' + media.id) : 'creation:' + media.id)
      )
        return null
      const privateCreation = media.kind === 'privateCreation'
      if (privateCreation && (!media.campaignId || !managers.has(role))) return null
      return make(client => {
        const q = client
          .from('media_assets')
          .select('id,object_path,creations!inner(id)')
          .eq('creation_id', media.id)
          .eq('slot', 'image')
        if (privateCreation)
          q.eq('creations.visibility', 'private').in('creations.document->>type', ['npc', 'creature'])
        else q.in('creations.document->>type', [...equipmentTypes])
        return (
          media.campaignId ? q.eq('creations.campaign_id', media.campaignId) : q.is('creations.campaign_id', null)
        )
          .order('created_at', {ascending: false})
          .order('id', {ascending: false})
          .limit(1)
      })
    }
    case 'npc': {
      if (
        !managers.has(role) ||
        context !== campaignMediaScope(media.campaignId, 'npc:' + media.id) ||
        !['portrait', 'token'].includes(media.slot)
      )
        return null
      const field = media.slot === 'portrait' ? 'portrait_asset_id' : 'token_asset_id'
      const policy = make(
        client =>
          client
            .from('narrative_npcs')
            .select('id,campaigns!inner(owner_id)')
            .eq('id', media.id)
            .eq('campaign_id', media.campaignId)
            .eq('campaigns.owner_id', user)
            .eq(field, id),
        media.id
      )
      return {...policy, sharedDiskKey: true}
    }
  }
}

export async function checkPrivateImagePolicy(policy, client, asset, signal) {
  const {data, error, status} = await policy.query(client).abortSignal(signal).maybeSingle()
  if (signal.aborted) return 'unavailable'
  if (error) return deniedStatus.has(Number(status)) || error.code === '42501' ? 'denied' : 'unavailable'
  return data?.id === policy.expectedId &&
    (!Object.hasOwn(data, 'object_path') || data.object_path === asset.object_path)
    ? 'allowed'
    : 'denied'
}

// Uma lista atual, lida sob RLS, distingue navegação de remoção real.
export function obsoleteSceneImages(previous, next, {master}) {
  const byId = new Map(next.map(scene => [scene.id, scene]))
  return previous.flatMap(scene => {
    const row = byId.get(scene.id)
    const visible = row && (master || (row.status === 'active' && row.visibility === 'campaign'))
    return ['map_asset_id', 'cover_asset_id'].flatMap(field =>
      scene[field] && (!visible || scene[field] !== row[field])
        ? [{context: campaignMediaScope(scene.campaign_id, 'scene:' + scene.id), id: scene[field]}]
        : []
    )
  })
}
