import {useEffect, useState} from 'react'
import {isAssetId} from '../domain/rules/character-token.js'
import {assetsById, peekAssetById} from '../lib/private-image-cache.js'

export function usePrivateAssets(client, userId, ids) {
  const key = [...new Set(ids.filter(isAssetId))].sort().join(',')
  const [loaded, setLoaded] = useState(null)
  useEffect(() => {
    if (!key || !userId) return
    let alive = true
    void assetsById(client, userId, key.split(','))
      .then(images => {
        if (alive) setLoaded({key, userId, images})
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [client, userId, key])
  if (!key) return {}
  if (loaded?.key === key && loaded.userId === userId) return loaded.images
  return Object.fromEntries(key.split(',').map(id => [id, peekAssetById(userId, id)]))
}
