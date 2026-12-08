import {useCallback, useEffect, useRef, useState} from 'react'
import {Settings2, UserRound} from 'lucide-react'
import {uploadPortrait, removePortrait} from '../../lib/portrait-storage'
import ImageUploadEditor from '../ImageUploadEditor'
import PrivateImage from '../PrivateImage'
import {usePrivateAssets} from '../usePrivateAssets.js'
import {useAuth} from '../../context/AuthContext'
import {invalidatePrivateAsset} from '../../lib/private-image-cache'
import {moduleValue} from './Fields'
export default function CharacterPortrait({
  client,
  target,
  mediaScope = 'personal',
  selectedId,
  committedId,
  editable,
  change,
}) {
  const {user} = useAuth()
  const [assets, setAssets] = useState([]),
    [uploadedAsset, setUploadedAsset] = useState(null),
    [previewBlob, setPreviewBlob] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const frame = useRef(null)
  const [large, setLarge] = useState(false)
  useEffect(() => {
    const node = frame.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const {width, height} = entry.contentRect
      setLarge(width > 180 || height > 240)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const selectedAssets = usePrivateAssets(client, user?.id, [selectedId])
  const lock = useRef(false),
    [column, id] = Object.entries(target)[0]
  const load = useCallback(async () => {
    const {data, error} = await client
      .from('media_assets')
      .select('id,object_path,byte_size,created_at,slot')
      .eq(column, id)
      .eq('slot', 'portrait')
      .order('created_at', {ascending: false})
    if (error) throw error
    setAssets(data ?? [])
  }, [client, column, id])
  async function run(action) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const select = (id, immediate = false) =>
    change(d => moduleValue(d.sheet_data, 'mesa_editor_v1', {portrait_asset_id: id}), {immediate})
  async function uploadPrepared(prepared) {
    if (lock.current) throw new Error('Aguarde a operação atual.')
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const asset = await uploadPortrait(client, target, prepared)
      setUploadedAsset(asset)
      setPreviewBlob(prepared.blob)
      select(asset.id, true)
      await load()
    } catch (e) {
      setError(e.message)
      throw e
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const selected = selectedAssets[selectedId] ?? (uploadedAsset?.id === selectedId ? uploadedAsset : null)
  return (
    <section className="character-portrait">
      <div className="portrait-frame" ref={frame}>
        <PrivateImage
          asset={selected}
          mediaScope={mediaScope}
          persistentMedia={column === 'character_id' ? {kind: 'portrait', id} : undefined}
          variant={large ? 'full' : 'portrait'}
          pendingBlob={uploadedAsset?.id === selectedId ? previewBlob : null}
          onPreviewLoaded={() => setPreviewBlob(null)}
          alt="Retrato do personagem"
          fallback={
            <>
              <UserRound size={54} strokeWidth={1} />
              <span>Sem retrato</span>
            </>
          }
        />
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {editable && (
        <details
          className="portrait-settings section-settings"
          onToggle={event => {
            if (event.currentTarget.open) void load().catch(e => setError(e.message))
          }}
        >
          <summary aria-label="Configurar retrato" title="Configurar retrato">
            <Settings2 size={16} aria-hidden="true" />
          </summary>
          <div className="section-settings-content">
            <ImageUploadEditor profile="portrait" label="Enviar retrato" disabled={busy} onConfirm={uploadPrepared} />
            <div className="portrait-library">
              <button type="button" className="btn btn-outline" onClick={() => select('')}>
                Desvincular retrato
              </button>
              {assets.map(a => (
                <div className="portrait-entry" key={a.id}>
                  <small>
                    {new Date(a.created_at).toLocaleDateString()} · {Math.ceil(a.byte_size / 1024)} KiB
                    {selectedId === a.id ? ' · selecionado' : ''}
                  </small>
                  <div className="btn-row">
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => select(a.id)}>
                      Selecionar
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy}
                      onClick={() => {
                        if (a.id === committedId || a.id === selectedId)
                          return setError('Desvincule o retrato e salve a ficha antes de remover o arquivo.')
                        if (window.confirm('Remover permanentemente este arquivo de retrato?'))
                          run(async () => {
                            await removePortrait(client, a)
                            invalidatePrivateAsset(a)
                          })
                      }}
                    >
                      Remover arquivo
                    </button>
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => run(async () => {})}>
                Recarregar retratos
              </button>
            </div>
          </div>
        </details>
      )}
    </section>
  )
}
