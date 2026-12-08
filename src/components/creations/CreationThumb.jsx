import {useEffect, useRef, useState} from 'react'
import PrivateImage, {useNearImage} from '../PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {latestAsset, peekLatestAsset} from '../../lib/private-image-cache'

export default function CreationThumb({client, id, name, campaignId}) {
  const {user} = useAuth(),
    marker = useRef(null),
    visible = useNearImage(marker, true)
  const [resolved, setResolved] = useState(null)
  const identity = [user?.id, id].join(':')
  const fallback = <span aria-hidden="true">{name?.slice(0, 1)?.toLocaleUpperCase() || '◇'}</span>
  useEffect(() => {
    if (!visible) return
    let active = true
    void latestAsset(client, user?.id, 'creation_id', id, 'image')
      .then(asset => {
        if (active) setResolved({identity, asset})
      })
      .catch(() => {
        if (active) setResolved({identity, asset: null})
      })
    return () => {
      active = false
    }
  }, [client, id, user?.id, identity, visible])
  const asset = resolved?.identity === identity ? resolved.asset : peekLatestAsset(user?.id, 'creation_id', id, 'image')
  return (
    <span className="creation-thumb" ref={marker}>
      {visible ? (
        <PrivateImage
          asset={asset}
          compact
          mediaScope={(campaignId ? 'campaign:' + campaignId + ':' : '') + 'creation:' + id}
          variant="creation"
          alt=""
          decoding="async"
          fallback={fallback}
        />
      ) : (
        fallback
      )}
    </span>
  )
}
