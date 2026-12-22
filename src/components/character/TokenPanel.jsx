import {useEffect, useRef, useState} from 'react'
import {Eye, Trash2, Upload} from 'lucide-react'
import './character-token-variants.css'
import ImageUploadEditor from '../ImageUploadEditor.jsx'
import PrivateImage from '../PrivateImage.jsx'
import ScopedCharacterTokenImage from './ScopedCharacterTokenImage.jsx'
import TokenVisibility from './TokenVisibility.jsx'
import {uploadCharacterToken} from '../../lib/portrait-storage.js'
import {
  availableLegacyTokenKeys,
  manageCharacterTokenVariant,
  uploadCharacterTokenVariant,
} from '../../lib/character-token-variants.js'
import {tokenDefaultId, tokenGallery, tokenImageId, isDown, legacyTokenKey} from '../../domain/rules/character-token.js'
import {useAuth} from '../../context/AuthContext.jsx'
import {assetsById, expandedPrivateImagesEnabled, peekAssetById} from '../../lib/private-image-cache.js'

export default function TokenPanel({
  client,
  target,
  mediaScope,
  sheet,
  canEdit,
  allowNew = canEdit,
  onSetting,
  onRename,
  link,
  master = false,
  catalogue,
}) {
  const {user} = useAuth(),
    [column, id] = Object.entries(target)[0]
  const [assets, setAssets] = useState([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState(null),
    [feedback, setFeedback] = useState(''),
    [name, setName] = useState(''),
    [previewVariant, setPreviewVariant] = useState(null),
    [pendingVisibility, setPendingVisibility] = useState(null),
    [imageRevision, setImageRevision] = useState({})
  const operation = useRef(false)
  const {rows, error: catalogueError, version, refresh} = catalogue
  // Tokens guardados na campanha entram na mesma grade dos tokens da ficha.
  const variants = rows?.filter(row => row.kind === 'variant') ?? [],
    selectedVariants = variants.filter(row => row.active)
  const loadedKeys = availableLegacyTokenKeys(rows)
  const availableKeys = link && !master ? loadedKeys : undefined
  // O mestre vê todos os tokens, mas a mesa só usa os que não estão escondidos.
  const usableKeys = link && (!master || rows?.length) ? loadedKeys : undefined
  const state = sheet.modules?.token_state_v1 ?? {},
    all = tokenGallery(sheet),
    gallery = availableKeys ? tokenGallery(sheet, availableKeys) : all
  const defaultId = tokenDefaultId(sheet, availableKeys),
    usable = usableKeys ? tokenGallery(sheet, usableKeys) : gallery,
    activeId = usable.some(item => item.id === state.active_id) ? state.active_id : tokenDefaultId(sheet, usableKeys)
  const downAvailable = !availableKeys || availableKeys.has('down'),
    combatAvailable = !availableKeys || availableKeys.has('combat')
  const activeAssetId = tokenImageId(sheet, null, usableKeys)
  const armed =
    state.in_combat === true &&
    (!usableKeys || usableKeys.has('combat')) &&
    Boolean(all.some(item => item.id === 'armed') || state.armed_asset_id)
  const activeVariant = link && !isDown(sheet) && !armed ? selectedVariants[0] : null
  const canAdd = allowNew || Boolean(link && rows && canEdit)
  const ids = [
    ...new Set(
      [
        ...gallery.map(item => item.asset_id),
        activeAssetId,
        combatAvailable && state.armed_asset_id,
        downAvailable && state.down_asset_id,
      ].filter(Boolean)
    ),
  ]
    .sort()
    .join(',')
  useEffect(() => {
    let alive = true
    if (!ids) return
    void assetsById(client, user.id, ids.split(','))
      .then(rows => {
        if (alive) setAssets(Object.values(rows).filter(Boolean))
      })
      .catch(cause => {
        if (alive) setError(cause.message)
      })
    return () => {
      alive = false
    }
  }, [client, user.id, ids])
  useEffect(() => {
    setPendingVisibility(null)
  }, [version])
  useEffect(() => {
    if (!preview && !previewVariant) return
    const close = event => {
      if (event.key === 'Escape') closePreview()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [preview, previewVariant])
  function closePreview() {
    setPreview(null)
    setPreviewVariant(null)
  }
  async function save(field, value) {
    setError('')
    try {
      await onSetting(field, value)
    } catch (cause) {
      setError(cause.message)
    }
  }
  async function upload(prepared, entry = null, slot = null) {
    setBusy(true)
    setError('')
    setFeedback('Enviando imagem…')
    try {
      const asset = await uploadCharacterToken(client, target, prepared)
      setAssets(rows => [asset, ...rows])
      if (slot) await onSetting(slot, asset.id)
      else
        await onSetting(
          'gallery',
          entry
            ? all.map(item => (item.id === entry.id ? {...item, asset_id: asset.id} : item))
            : [...all, {id: crypto.randomUUID(), name: name.trim(), asset_id: asset.id}]
        )
      if (!entry && !slot) setName('')
      setFeedback('Token salvo na ficha.')
    } catch (cause) {
      setError(cause.message)
      setFeedback('')
      throw cause
    } finally {
      setBusy(false)
    }
  }
  async function runCampaign(task) {
    if (operation.current) return false
    operation.current = true
    setBusy(true)
    setError('')
    setFeedback('')
    try {
      await task()
      refresh()
      return true
    } catch (cause) {
      setPendingVisibility(null)
      setError(cause.message || 'Não foi possível atualizar o token.')
      return false
    } finally {
      operation.current = false
      setBusy(false)
    }
  }
  const mutate = (row, action, value) =>
    runCampaign(() => manageCharacterTokenVariant(client, row.link_id ?? link, row, action, value))
  function setVisible(row, visible) {
    setPendingVisibility({key: row.id ?? row.legacy_key, visible})
    void mutate(row, 'availability', visible)
  }
  async function chooseSheetToken(item) {
    // Trocar o token ativo da ficha já libera o da campanha no servidor. Se ele não muda, libera aqui.
    if (state.active_id !== item.id) {
      await save('active_id', item.id)
      if (selectedVariants.length) refresh()
    } else
      await runCampaign(async () => {
        for (const row of selectedVariants) await manageCharacterTokenVariant(client, row.link_id, row, 'reset')
      })
  }
  async function uploadVariant(prepared, row = null) {
    let failure
    const saved = await runCampaign(async () => {
      try {
        await uploadCharacterTokenVariant(client, row?.link_id ?? link, row, prepared, row?.name ?? name.trim())
      } catch (cause) {
        failure = cause
        throw cause
      }
    })
    // O editor de imagem continua aberto quando o envio falha.
    if (!saved) throw failure ?? new Error('Aguarde a alteração anterior terminar.')
    if (row) setImageRevision(previous => ({...previous, [row.id]: (previous[row.id] ?? 0) + 1}))
    else {
      setName('')
      setFeedback(
        master ? 'Token adicionado. Ele começa escondido do jogador até você deixar visível.' : 'Token adicionado.'
      )
    }
  }
  const variantImage = (row, alt) => (
    <ScopedCharacterTokenImage
      client={client}
      user={user.id}
      variant={row.id}
      revision={imageRevision[row.id] ?? 0}
      retain
      alt={alt}
      pending={<span>Carregando imagem…</span>}
      fallback={<span>Imagem indisponível</span>}
    />
  )
  const visibility = (row, label) => {
    if (!master || !row) return null
    const key = row.id ?? row.legacy_key
    return (
      <TokenVisibility
        name={label}
        visible={pendingVisibility?.key === key ? pendingVisibility.visible : row.available}
        disabled={busy}
        onChange={visible => setVisible(row, visible)}
      />
    )
  }
  const sheetRow = key => rows?.find(row => row.legacy_key === key)
  const previewRow = variants.find(row => row.id === previewVariant)
  const activeAsset = assets.find(asset => asset.id === activeAssetId) ?? peekAssetById(user.id, activeAssetId)
  const downAsset =
    downAvailable && (assets.find(row => row.id === state.down_asset_id) ?? peekAssetById(user.id, state.down_asset_id))
  return (
    <section className="sheet-section token-panel">
      <div className="token-gallery-head">
        <div>
          <span className="eyebrow">IDENTIDADE VISUAL</span>
          <h2>Tokens</h2>
          <p>Escolha livremente entre os tokens da sua galeria.</p>
        </div>
        <div className="token-active">
          <div className="token-active-image">
            {activeVariant ? (
              variantImage(activeVariant, 'Token ativo')
            ) : (
              <PrivateImage
                asset={activeAsset}
                compact
                mediaScope={mediaScope}
                variant="token"
                alt="Token ativo"
                fallback={<span>Sem imagem</span>}
              />
            )}
          </div>
          <div>
            <strong>Em uso</strong>
            <p>
              {isDown(sheet)
                ? 'Caído / Morrendo'
                : (activeVariant?.name ?? gallery.find(item => item.id === activeId)?.name ?? 'Sem token')}
            </p>
          </div>
        </div>
      </div>
      {canAdd && (
        <div className="character-token-add">
          <label>
            Nome do novo token{' '}
            <input
              aria-label="Nome do novo token"
              maxLength={80}
              value={name}
              onChange={event => setName(event.target.value)}
            />
          </label>
          <ImageUploadEditor
            profile="token"
            label={
              <>
                <Upload size={15} /> Adicionar token
              </>
            }
            disabled={busy || !name.trim()}
            onConfirm={prepared => (allowNew ? upload(prepared) : uploadVariant(prepared))}
          />
        </div>
      )}
      {feedback && (
        <p className="token-feedback" role="status">
          {feedback}
        </p>
      )}
      {(error || catalogueError) && (
        <p className="notice notice-error" role="alert">
          {error || catalogueError}
        </p>
      )}
      {canEdit && (
        <div className="btn-row">
          <label className="sheet-check">
            <input
              type="checkbox"
              checked={state.in_combat === true}
              disabled={busy}
              onChange={event => void save('in_combat', event.target.checked)}
            />{' '}
            Em combate
          </label>
          {combatAvailable && !all.some(entry => entry.id === 'armed') && (
            <ImageUploadEditor
              profile="token"
              label={state.armed_asset_id ? 'Trocar token de combate' : 'Adicionar token de combate'}
              disabled={busy}
              onConfirm={prepared => upload(prepared, null, 'armed_asset_id')}
            />
          )}
        </div>
      )}
      <div className="token-variants">
        {gallery.map(item => {
          const asset = assets.find(row => row.id === item.asset_id) ?? peekAssetById(user.id, item.asset_id)
          const hidden = usableKeys ? !usableKeys.has(legacyTokenKey(item.id)) : false
          return (
            <article
              className={`token-variant ${activeId === item.id && !activeVariant && !isDown(sheet) ? 'is-selected' : ''}`}
              key={item.id}
            >
              <div className="token-variant-image">
                <PrivateImage
                  asset={asset}
                  compact
                  mediaScope={mediaScope}
                  variant="tokenCard"
                  alt={`Token ${item.name}`}
                  fallback={<span>Imagem indisponível</span>}
                />
              </div>
              <div className="token-variant-content">
                <div>
                  <strong>{item.name}</strong>
                  {defaultId === item.id && <span className="token-selected-label">Padrão</span>}
                </div>
                {visibility(sheetRow(legacyTokenKey(item.id)), item.name)}
                {canEdit && (
                  <>
                    <label>
                      Nome
                      {onRename ? (
                        <input
                          maxLength={80}
                          value={item.name}
                          onChange={event => onRename(item.id, event.target.value)}
                        />
                      ) : (
                        <input
                          maxLength={80}
                          defaultValue={item.name}
                          key={item.id + item.name}
                          onBlur={event => {
                            const name = event.target.value.trim()
                            if (name && name !== item.name)
                              void save(
                                'gallery',
                                all.map(row => (row.id === item.id ? {...row, name} : row))
                              )
                          }}
                        />
                      )}
                    </label>
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy || hidden || isDown(sheet) || (activeId === item.id && !selectedVariants.length)}
                        title={hidden ? 'Deixe o token visível para usar' : undefined}
                        onClick={() => void chooseSheetToken(item)}
                      >
                        Usar
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy || defaultId === item.id}
                        onClick={() => void save('default_id', item.id)}
                      >
                        Definir padrão
                      </button>
                      <ImageUploadEditor
                        profile="token"
                        label="Trocar imagem"
                        disabled={busy}
                        onConfirm={prepared => upload(prepared, item)}
                      />
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy}
                        onClick={() => setPreview(asset)}
                      >
                        <Eye size={15} /> Ver
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm('Excluir este token da ficha?'))
                            void save(
                              'gallery',
                              all.filter(row => row.id !== item.id)
                            )
                        }}
                      >
                        <Trash2 size={15} /> Excluir
                      </button>
                    </div>
                  </>
                )}
              </div>
            </article>
          )
        })}
        {variants.map(row => (
          <article className={`token-variant ${row.active && !isDown(sheet) ? 'is-selected' : ''}`} key={row.id}>
            <div className="token-variant-image">{variantImage(row, `Token ${row.name}`)}</div>
            <div className="token-variant-content">
              <div>
                <strong>{row.name}</strong>
                {!link && <span className="token-selected-label">{row.campaign_name}</span>}
              </div>
              {visibility(row, row.name)}
              {row.editable && (
                <label>
                  Nome
                  <input
                    maxLength={80}
                    defaultValue={row.name}
                    key={row.name}
                    onBlur={event => {
                      const value = event.target.value.trim()
                      if (value && value !== row.name) void mutate(row, 'rename', value)
                      else event.target.value = row.name
                    }}
                  />
                </label>
              )}
              <div className="btn-row">
                {row.active && !gallery.length ? (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => void mutate(row, 'reset')}
                  >
                    Parar de usar
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy || row.active}
                    onClick={() => void mutate(row, 'select')}
                  >
                    Usar
                  </button>
                )}
                {row.editable && (
                  <ImageUploadEditor
                    profile="token"
                    label="Trocar imagem"
                    disabled={busy}
                    onConfirm={prepared => uploadVariant(prepared, row)}
                  />
                )}
                <button type="button" className="btn btn-outline" onClick={() => setPreviewVariant(row.id)}>
                  <Eye size={15} /> Ver
                </button>
                {row.editable && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Excluir o token “${row.name}”?`)) void mutate(row, 'delete')
                    }}
                  >
                    <Trash2 size={15} /> Excluir
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
      {downAvailable && (
        <div className="token-variants">
          <article className="token-variant">
            <div className="token-variant-image">
              <PrivateImage
                asset={downAsset}
                compact
                mediaScope={mediaScope}
                variant="tokenCard"
                alt="Token Caído / Morrendo"
                fallback={<span>Usa o token ativo</span>}
              />
            </div>
            <div className="token-variant-content">
              <strong>Caído / Morrendo</strong>
              {visibility(sheetRow('down'), 'Caído / Morrendo')}
              <p>Ativado automaticamente quando PV ou SAN chegar a zero. Ao recuperar, volta ao último token usado.</p>
              {canEdit && (
                <div className="btn-row">
                  <ImageUploadEditor
                    profile="token"
                    label={state.down_asset_id ? 'Trocar imagem' : 'Adicionar imagem'}
                    disabled={busy}
                    onConfirm={prepared => upload(prepared, null, 'down_asset_id')}
                  />
                  {column === 'character_id' && downAsset && expandedPrivateImagesEnabled() && (
                    <button type="button" className="btn btn-outline" onClick={() => setPreview(downAsset)}>
                      <Eye size={15} /> Ver
                    </button>
                  )}
                  {state.down_asset_id && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('Remover a imagem de token caído?')) void save('down_asset_id', null)
                      }}
                    >
                      <Trash2 size={15} /> Remover
                    </button>
                  )}
                </div>
              )}
            </div>
          </article>
        </div>
      )}
      {(previewRow || (preview && ids.split(',').includes(preview.id))) && (
        <div className="token-preview-backdrop" role="presentation" onClick={closePreview}>
          <div
            className="token-preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Prévia do token"
            onClick={event => event.stopPropagation()}
          >
            <button type="button" className="icon-action" aria-label="Fechar prévia" onClick={closePreview}>
              ×
            </button>
            {previewRow ? (
              variantImage(previewRow, 'Prévia do token')
            ) : (
              <PrivateImage
                asset={preview}
                mediaScope={mediaScope}
                persistentMedia={column === 'character_id' ? {kind: 'token', id} : undefined}
                alt="Prévia do token"
                fallback={<span>Imagem indisponível</span>}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
