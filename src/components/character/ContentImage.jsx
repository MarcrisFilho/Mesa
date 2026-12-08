import {useEffect, useRef, useState} from 'react'
import PrivateImage, {useNearImage} from '../PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {
  campaignMediaScope,
  expandedPrivateImagesEnabled,
  latestAsset,
  peekLatestAsset,
} from '../../lib/private-image-cache'
import {equipmentImageType} from '../../lib/private-image-policy'

export default function ContentImage({client, creationId, type}) {
  const {user} = useAuth(),
    marker = useRef(null),
    visible = useNearImage(marker, true)
  const [resolved, setResolved] = useState(null)
  const withCreation = expandedPrivateImagesEnabled() && equipmentImageType(type)
  const identity = [user?.id, creationId, withCreation].join(':')
  useEffect(() => {
    if (!creationId || !visible) return
    let active = true
    void latestAsset(client, user?.id, 'creation_id', creationId, 'image', {withCreation})
      .then(asset => {
        if (active) setResolved({identity, asset})
      })
      .catch(() => {
        if (active) setResolved({identity, asset: null})
      })
    return () => {
      active = false
    }
  }, [client, creationId, user?.id, identity, visible, withCreation])
  if (!creationId) return null
  const asset =
    resolved?.identity === identity
      ? resolved.asset
      : peekLatestAsset(user?.id, 'creation_id', creationId, 'image', {withCreation})
  const creation = asset?.creations
  const context = creation
    ? creation.campaign_id
      ? campaignMediaScope(creation.campaign_id, 'creation:' + creationId)
      : 'creation:' + creationId
    : undefined
  return (
    <div ref={marker}>
      {visible && asset && (
        <figure className="content-image">
          <PrivateImage
            asset={asset}
            mediaScope={context}
            persistentMedia={
              creation ? {kind: 'equipment', id: creationId, campaignId: creation.campaign_id} : undefined
            }
            variant="creation"
            alt="Imagem do modelo associado"
          />
          <figcaption>Imagem atual do modelo; mecânica congelada na instância.</figcaption>
        </figure>
      )}
    </div>
  )
}
