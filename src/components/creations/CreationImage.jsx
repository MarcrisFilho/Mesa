import {useEffect, useState} from 'react'
import ImageUploadEditor from '../ImageUploadEditor'
import PrivateImage from '../PrivateImage'
import {loadCreationImages, uploadCreationImage, removeCreationImage} from '../../lib/creation-images'
import {invalidatePrivateAsset} from '../../lib/private-image-cache'
import {equipmentImageType} from '../../lib/private-image-policy'

export default function CreationImage({client, row, editable}) {
  const [assets, setAssets] = useState([]),
    [uploadedAsset, setUploadedAsset] = useState(null),
    [previewBlob, setPreviewBlob] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function load() {
    try {
      setAssets(await loadCreationImages(client, row.id))
    } catch (cause) {
      setError(cause.message)
    }
  }
  useEffect(() => {
    void load()
  }, [row.id])
  async function upload(prepared) {
    setBusy(true)
    setError('')
    try {
      const uploaded = await uploadCreationImage(client, row.id, prepared, {prepared: true})
      invalidatePrivateAsset(assets[0], {column: 'creation_id', id: row.id, slot: 'image'})
      setUploadedAsset(uploaded)
      setPreviewBlob(prepared.blob)
      setAssets(previous => [uploaded, ...previous.filter(item => item.id !== uploaded.id)])
      await load()
    } catch (cause) {
      setError(cause.message)
      throw cause
    } finally {
      setBusy(false)
    }
  }
  async function remove(asset) {
    if (!window.confirm('Remover esta imagem? A Criação continuará salva.')) return
    setBusy(true)
    setError('')
    try {
      await removeCreationImage(client, asset)
      invalidatePrivateAsset(asset, {column: 'creation_id', id: row.id, slot: 'image'})
      await load()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }
  const privateCreation =
    row.campaign_id && row.visibility === 'private' && ['npc', 'creature'].includes(row.document.type)
  const kind = equipmentImageType(row.document.type) ? 'equipment' : privateCreation ? 'privateCreation' : null
  const persistentMedia = kind ? {kind, id: row.id, campaignId: row.campaign_id} : undefined
  return (
    <section className="creation-image">
      <div className="creation-image-frame">
        <PrivateImage
          asset={assets[0]}
          mediaScope={(row.campaign_id ? 'campaign:' + row.campaign_id + ':' : '') + 'creation:' + row.id}
          persistentMedia={persistentMedia}
          pendingBlob={uploadedAsset?.id === assets[0]?.id ? previewBlob : null}
          onPreviewLoaded={() => setPreviewBlob(null)}
          alt={'Imagem de ' + row.document.name}
          fallback={<span>Sem imagem</span>}
        />
      </div>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {editable && (
        <>
          <ImageUploadEditor profile="creation" label="Selecionar imagem" disabled={busy} onConfirm={upload} />
          <details>
            <summary>Imagens anteriores ({assets.length})</summary>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={load}>
              Recarregar imagens
            </button>
            {assets.map(asset => (
              <div className="creation-image-entry" key={asset.id}>
                <span>
                  {asset.id === assets[0]?.id ? 'Imagem atual' : 'Imagem anterior'} ·{' '}
                  {Math.ceil(asset.byte_size / 1024)} KiB
                </span>
                <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void remove(asset)}>
                  Remover arquivo
                </button>
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  )
}
