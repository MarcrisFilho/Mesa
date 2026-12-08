import {useEffect, useRef, useState} from 'react'
import {UserRound} from 'lucide-react'
import ImageUploadEditor from '../ImageUploadEditor'
import PrivateImage from '../PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {supabase} from '../../lib/supabase'
import {
  assetsById,
  campaignMediaScope,
  expandedPrivateImagesEnabled,
  invalidatePrivateAsset,
  revokePrivateImageContext,
} from '../../lib/private-image-cache'
import {uploadPrivateAsset} from '../../lib/image-upload.js'
import {narrativeNpcFields, narrativeNpcsQuery} from '../../lib/mesa-queries.js'
import {fetchCached} from '../../lib/query-cache.js'
import './narrative-npcs.css'

const blank = {name: '', portrait: null, token: null, usePortrait: false, removePortrait: false, removeToken: false}
const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}

export default function NarrativeNpcPanel({campaignId, scope, open, setOpen, createRequest}) {
  const {user} = useAuth(),
    [rows, setRows] = useState([]),
    [images, setImages] = useState({}),
    [editing, setEditing] = useState(null)
  const [previews, setPreviews] = useState({})
  const [draft, setDraft] = useState(blank),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const lock = useRef(false),
    lastCreate = useRef(createRequest)
  async function load() {
    const list = await fetchCached(narrativeNpcsQuery(supabase, scope, campaignId), {fresh: true})
    setRows(list ?? [])
    const ids = (list ?? []).flatMap(row => [row.portrait_asset_id, row.token_asset_id]).filter(Boolean)
    setImages(ids.length ? await assetsById(supabase, user.id, ids) : {})
  }
  useEffect(() => {
    let alive = true
    fetchCached(narrativeNpcsQuery(supabase, scope, campaignId))
      .then(async list => {
        if (!alive) return
        setRows(list ?? [])
        const ids = (list ?? []).flatMap(row => [row.portrait_asset_id, row.token_asset_id]).filter(Boolean)
        const found = ids.length ? await assetsById(supabase, user.id, ids) : {}
        if (alive) setImages(found)
      })
      .catch(cause => {
        if (alive) setError(cause.message)
      })
    return () => {
      alive = false
    }
  }, [campaignId, scope, user.id])
  function begin(row = null) {
    setEditing(row)
    setDraft({...blank, name: row?.name ?? ''})
    setError('')
    setNotice('')
    setOpen(true)
  }
  useEffect(() => {
    if (createRequest !== lastCreate.current) {
      lastCreate.current = createRequest
      begin()
    }
  }, [createRequest])
  function cancel() {
    setOpen(false)
    setEditing(null)
    setDraft(blank)
    setError('')
  }
  async function upload(slot, prepared) {
    const blob = prepared.blob
    const asset = await result(
      supabase
        .from('media_assets')
        .insert({campaign_id: campaignId, slot, visibility: 'private', mime_type: blob.type, byte_size: blob.size})
        .select('*')
        .single()
    )
    try {
      return await uploadPrivateAsset(supabase, asset, prepared)
    } catch {
      throw new Error('O envio da imagem não foi confirmado. A reserva foi mantida para conferência.')
    }
  }
  async function save(event) {
    event.preventDefault()
    if (lock.current) return
    const name = draft.name.trim()
    if (!name || name.length > 90) {
      setError('Informe um nome de até 90 caracteres.')
      return
    }
    lock.current = true
    setBusy(true)
    setError('')
    setNotice('')
    let row = editing,
      created = false
    try {
      if (!row) {
        row = await result(
          supabase.from('narrative_npcs').insert({campaign_id: campaignId, name}).select(narrativeNpcFields).single()
        )
        created = true
      }
      const patch = {}
      if (row.name !== name) patch.name = name
      if (draft.removePortrait) patch.portrait_asset_id = null
      if (draft.removeToken) patch.token_asset_id = null
      if (draft.portrait) {
        const asset = await upload('portrait', draft.portrait)
        patch.portrait_asset_id = asset.id
        setImages(old => ({...old, [asset.id]: asset}))
        setPreviews(old => ({...old, [asset.id]: draft.portrait.blob}))
      }
      if (draft.token) {
        const asset = await upload('token', draft.token)
        patch.token_asset_id = asset.id
        setImages(old => ({...old, [asset.id]: asset}))
        setPreviews(old => ({...old, [asset.id]: draft.token.blob}))
      }
      if (draft.usePortrait) {
        const portraitId = patch.portrait_asset_id ?? row.portrait_asset_id
        if (!portraitId) throw new Error('Selecione uma foto antes de reutilizá-la no token.')
        patch.token_asset_id = portraitId
      }
      if (Object.keys(patch).length) {
        const updated = await result(
          supabase
            .from('narrative_npcs')
            .update(patch)
            .eq('id', row.id)
            .eq('revision', row.revision)
            .select(narrativeNpcFields)
            .maybeSingle()
        )
        if (!updated) throw new Error('O NPC foi alterado em outra sessão. Recarregue antes de salvar.')
        row = updated
      }
      if (Object.hasOwn(patch, 'portrait_asset_id')) invalidatePrivateAsset(images[editing?.portrait_asset_id])
      if (Object.hasOwn(patch, 'token_asset_id')) invalidatePrivateAsset(images[editing?.token_asset_id])
      await load()
      cancel()
      setNotice(created ? 'NPC criado.' : 'NPC atualizado.')
    } catch (cause) {
      if (created) {
        await load().catch(() => {})
        setEditing(row)
        setDraft(value => ({...value, name: row.name, portrait: null, token: null}))
        setNotice(
          'O NPC foi criado sem concluir todas as imagens. Abra-o na lista para conferir antes de tentar novamente.'
        )
      }
      setError(cause.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function remove(row) {
    if (lock.current) return
    try {
      const tokens = await result(supabase.from('tabletop_tokens').select('id').eq('narrative_npc_id', row.id))
      if (
        !window.confirm(
          `Excluir “${row.name}” e ${tokens.length} token(s) vinculado(s)? As imagens permanecem reservadas para limpeza da campanha.`
        )
      )
        return
      lock.current = true
      setBusy(true)
      setError('')
      await result(supabase.from('narrative_npcs').delete().eq('id', row.id))
      if (expandedPrivateImagesEnabled()) revokePrivateImageContext(campaignMediaScope(campaignId, 'npc:' + row.id))
      await load()
      if (editing?.id === row.id) cancel()
      setNotice('NPC excluído da campanha.')
    } catch (cause) {
      setError(cause.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <section className="narrative-npcs" aria-label="NPCs simples">
      <div className="section-toolbar">
        <h2>NPCs simples da campanha</h2>
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {open && (
        <form className="narrative-npc-form" onSubmit={save}>
          <div className="section-toolbar">
            <h3>{editing ? 'Editar NPC' : 'Criar NPC'}</h3>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>
              Cancelar
            </button>
          </div>
          <label>
            Nome do NPC
            <input
              className="form-control"
              required
              maxLength={90}
              value={draft.name}
              onChange={event => setDraft(value => ({...value, name: event.target.value}))}
            />
          </label>
          <div className="narrative-npc-images">
            <div>
              <span>Foto de perfil</span>
              {editing?.portrait_asset_id && !draft.removePortrait && (
                <PrivateImage
                  asset={images[editing.portrait_asset_id]}
                  mediaScope={'campaign:' + campaignId + ':npc:' + editing.id}
                  persistentMedia={{kind: 'npc', id: editing.id, campaignId, slot: 'portrait'}}
                  variant="portrait"
                  pendingBlob={previews[editing.portrait_asset_id]}
                  onPreviewLoaded={() => setPreviews(old => ({...old, [editing.portrait_asset_id]: null}))}
                  alt={'Foto de ' + editing.name}
                  fallback={<UserRound aria-hidden="true" />}
                />
              )}
              <ImageUploadEditor
                profile="portrait"
                label={draft.portrait ? 'Trocar foto preparada' : 'Selecionar foto (opcional)'}
                disabled={busy}
                onConfirm={prepared => setDraft(value => ({...value, portrait: prepared, removePortrait: false}))}
              />
              {draft.portrait && <small>Foto preparada para envio.</small>}
              {editing?.portrait_asset_id && !draft.removePortrait && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    setDraft(value => ({...value, portrait: null, removePortrait: true, usePortrait: false}))
                  }
                >
                  Remover foto
                </button>
              )}
            </div>
            <div>
              <span>Token do tabletop</span>
              {editing?.token_asset_id && !draft.removeToken && (
                <PrivateImage
                  asset={images[editing.token_asset_id]}
                  mediaScope={'campaign:' + campaignId + ':npc:' + editing.id}
                  persistentMedia={{kind: 'npc', id: editing.id, campaignId, slot: 'token'}}
                  variant="token"
                  pendingBlob={previews[editing.token_asset_id]}
                  onPreviewLoaded={() => setPreviews(old => ({...old, [editing.token_asset_id]: null}))}
                  alt={'Token de ' + editing.name}
                  fallback={<UserRound aria-hidden="true" />}
                />
              )}
              <ImageUploadEditor
                profile="token"
                label={draft.token ? 'Trocar token preparado' : 'Selecionar token (opcional)'}
                disabled={busy || draft.usePortrait}
                onConfirm={prepared =>
                  setDraft(value => ({...value, token: prepared, removeToken: false, usePortrait: false}))
                }
              />
              {draft.token && <small>Token preparado para envio.</small>}
              {editing?.token_asset_id && !draft.removeToken && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setDraft(value => ({...value, token: null, removeToken: true, usePortrait: false}))}
                >
                  Remover token personalizado
                </button>
              )}
            </div>
          </div>
          {(draft.portrait || (editing?.portrait_asset_id && !draft.removePortrait)) && (
            <label className="narrative-npc-check">
              <input
                type="checkbox"
                checked={draft.usePortrait}
                onChange={event =>
                  setDraft(value => ({
                    ...value,
                    usePortrait: event.target.checked,
                    token: event.target.checked ? null : value.token,
                    removeToken: false,
                  }))
                }
              />{' '}
              Usar foto de perfil como token, sem duplicar arquivo
            </label>
          )}
          <div className="btn-row">
            <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-accent" disabled={busy || !draft.name.trim()}>
              {busy ? 'Salvando…' : editing ? 'Salvar NPC' : 'Criar NPC'}
            </button>
          </div>
        </form>
      )}
      {rows.length ? (
        <div className="entity-list">
          {rows.map(row => (
            <div className="entity-row narrative-npc-row" key={row.id}>
              <div className="narrative-npc-thumb">
                <PrivateImage
                  asset={images[row.portrait_asset_id]}
                  compact
                  mediaScope={'campaign:' + campaignId + ':npc:' + row.id}
                  variant="portrait"
                  loading="lazy"
                  pendingBlob={previews[row.portrait_asset_id]}
                  onPreviewLoaded={() => setPreviews(old => ({...old, [row.portrait_asset_id]: null}))}
                  alt=""
                  fallback={<UserRound aria-hidden="true" />}
                />
              </div>
              <div className="entity-info">
                <strong>{row.name}</strong>
                <div className="entity-sub">NPC narrativo · sem ficha de combate</div>
              </div>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => begin(row)}>
                Editar
              </button>
              <button type="button" className="btn btn-danger-outline" disabled={busy} onClick={() => void remove(row)}>
                Excluir
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="panel-placeholder">Nenhum NPC narrativo nesta campanha.</p>
      )}
    </section>
  )
}
