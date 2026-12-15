import {useEffect, useMemo, useRef, useState} from 'react'
import {Feather, ImageIcon, Lock, Pencil, Trash2, UserRound} from 'lucide-react'
import ImageUploadEditor from '../ImageUploadEditor'
import PrivateImage from '../PrivateImage'
import {Modal} from '../UI'
import CastCard, {CastPortrait} from './CastCard'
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
import {
  narrativeNpcFields,
  narrativeNpcNotesFields,
  narrativeNpcNotesQuery,
  narrativeNpcsQuery,
} from '../../lib/mesa-queries.js'
import {fetchCached} from '../../lib/query-cache.js'
import './narrative-npcs.css'

const blank = {
  name: '',
  description: '',
  notes: '',
  portrait: null,
  token: null,
  usePortrait: false,
  removePortrait: false,
  removeToken: false,
}
const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}
const npcScope = (campaignId, id) => 'campaign:' + campaignId + ':npc:' + id

function useBlobUrl(blob) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : ''), [blob])
  useEffect(() => () => url && URL.revokeObjectURL(url), [url])
  return url
}

// NPCs sem ficha: nome, retrato, token e anotações do mestre.
export default function NarrativeNpcPanel({campaignId, scope, createRequest, onCount}) {
  const {user} = useAuth(),
    [rows, setRows] = useState([]),
    [images, setImages] = useState({}),
    [notes, setNotes] = useState({}),
    [notesReady, setNotesReady] = useState(null),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState(null)
  const [previews, setPreviews] = useState({})
  const [draft, setDraft] = useState(blank),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const lock = useRef(false),
    lastCreate = useRef(createRequest)
  const portraitPreview = useBlobUrl(draft.portrait?.blob),
    tokenPreview = useBlobUrl(draft.token?.blob)

  async function readNotes(fresh) {
    try {
      const list = await fetchCached(narrativeNpcNotesQuery(supabase, scope, campaignId), {fresh})
      setNotes(Object.fromEntries((list ?? []).map(row => [row.npc_id, row])))
      setNotesReady(true)
    } catch {
      // Migração ainda não aplicada: a lista continua funcionando sem anotações.
      setNotesReady(false)
    }
  }
  async function load() {
    const list = await fetchCached(narrativeNpcsQuery(supabase, scope, campaignId), {fresh: true})
    setRows(list ?? [])
    const ids = (list ?? []).flatMap(row => [row.portrait_asset_id, row.token_asset_id]).filter(Boolean)
    setImages(ids.length ? await assetsById(supabase, user.id, ids) : {})
    await readNotes(true)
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
    fetchCached(narrativeNpcNotesQuery(supabase, scope, campaignId))
      .then(list => {
        if (!alive) return
        setNotes(Object.fromEntries((list ?? []).map(row => [row.npc_id, row])))
        setNotesReady(true)
      })
      .catch(() => {
        if (alive) setNotesReady(false)
      })
    return () => {
      alive = false
    }
  }, [campaignId, scope, user.id])
  useEffect(() => {
    onCount?.(rows.length)
  }, [rows.length, onCount])
  function begin(row = null) {
    setEditing(row)
    setDraft({
      ...blank,
      name: row?.name ?? '',
      description: (row && notes[row.id]?.description) ?? '',
      notes: (row && notes[row.id]?.notes) ?? '',
    })
    setError('')
    setNotice('')
    setOpen(true)
  }
  useEffect(() => {
    if (createRequest !== lastCreate.current) {
      lastCreate.current = createRequest
      begin()
    }
    // begin lê o estado atual; o pedido de criação é o único gatilho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest])
  function cancel() {
    if (busy) return
    setOpen(false)
    setEditing(null)
    setDraft(blank)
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
  async function saveNotes(npcId) {
    if (!notesReady) return
    const description = draft.description.trim(),
      text = draft.notes
    const current = notes[npcId]
    if ((current?.description ?? '') === description && (current?.notes ?? '') === text) return
    const saved = current
      ? await result(
          supabase
            .from('narrative_npc_notes')
            .update({description, notes: text})
            .eq('npc_id', npcId)
            .eq('revision', current.revision)
            .select(narrativeNpcNotesFields)
            .maybeSingle()
        )
      : await result(
          supabase
            .from('narrative_npc_notes')
            .insert({npc_id: npcId, campaign_id: campaignId, description, notes: text})
            .select(narrativeNpcNotesFields)
            .single()
        )
    if (!saved) throw new Error('As anotações foram alteradas em outra sessão. Recarregue antes de salvar.')
    setNotes(old => ({...old, [npcId]: saved}))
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
      await saveNotes(row.id)
      if (Object.hasOwn(patch, 'portrait_asset_id')) invalidatePrivateAsset(images[editing?.portrait_asset_id])
      if (Object.hasOwn(patch, 'token_asset_id')) invalidatePrivateAsset(images[editing?.token_asset_id])
      await load()
      lock.current = false
      setBusy(false)
      setOpen(false)
      setEditing(null)
      setDraft(blank)
      setNotice(created ? `“${row.name}” entrou na campanha.` : `“${row.name}” atualizado.`)
    } catch (cause) {
      if (created) {
        await load().catch(() => {})
        setEditing(row)
        setDraft(value => ({...value, name: row.name, portrait: null, token: null}))
        setNotice('O NPC foi criado, mas nem tudo foi salvo. Confira as imagens e as anotações e salve de novo.')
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
  const showPortrait = draft.portrait || (editing?.portrait_asset_id && !draft.removePortrait)
  const showToken = draft.usePortrait ? showPortrait : draft.token || (editing?.token_asset_id && !draft.removeToken)
  const scopeFor = editing ? npcScope(campaignId, editing.id) : ''
  return (
    <div className="cast-npc-list">
      {error && !open && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && !open && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {rows.length ? (
        rows.map(row => {
          const description = notes[row.id]?.description
          return (
            <CastCard
              key={row.id}
              tone="narrative"
              title={row.name}
              portrait={
                <CastPortrait
                  asset={images[row.portrait_asset_id]}
                  mediaScope={npcScope(campaignId, row.id)}
                  name={row.name}
                  token={row.token_asset_id !== row.portrait_asset_id ? images[row.token_asset_id] : null}
                  pendingBlob={previews[row.portrait_asset_id]}
                  onPreviewLoaded={() => setPreviews(old => ({...old, [row.portrait_asset_id]: null}))}
                />
              }
              meta={
                description ? (
                  <p className="cast-description">{description}</p>
                ) : (
                  <span className="cast-muted">Sem descrição</span>
                )
              }
              actions={
                <>
                  <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => begin(row)}>
                    <Pencil size={13} aria-hidden="true" /> Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm cast-icon-btn"
                    disabled={busy}
                    title={`Excluir ${row.name}`}
                    aria-label={`Excluir ${row.name}`}
                    onClick={() => void remove(row)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </>
              }
            />
          )
        })
      ) : (
        <div className="cast-empty">
          <Feather size={22} strokeWidth={1.5} aria-hidden="true" />
          <p>Figurantes, contatos e testemunhas. Só nome, imagens e suas anotações.</p>
        </div>
      )}
      {open && (
        <Modal onClose={cancel} ariaLabel={editing ? 'Editar NPC sem ficha' : 'Criar NPC sem ficha'}>
          <form className="edit-dialog cast-npc-dialog" onSubmit={save}>
            <header className="cast-dialog-head">
              <div>
                <div className="eyebrow">NPC SEM FICHA</div>
                <h2>{editing ? 'Editar NPC' : 'Novo NPC'}</h2>
              </div>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>
                Fechar
              </button>
            </header>
            {error && (
              <p className="notice notice-error" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}
            <div className="cast-npc-form">
              <div className="cast-npc-media">
                <div className="cast-npc-slot">
                  <span className="cast-npc-slot-label">Perfil</span>
                  <div className="cast-npc-frame cast-npc-frame-portrait">
                    {draft.portrait ? (
                      <img src={portraitPreview} alt="" />
                    ) : showPortrait ? (
                      <PrivateImage
                        asset={images[editing.portrait_asset_id]}
                        mediaScope={scopeFor}
                        persistentMedia={{kind: 'npc', id: editing.id, campaignId, slot: 'portrait'}}
                        variant="portrait"
                        alt={'Foto de ' + editing.name}
                        fallback={<UserRound aria-hidden="true" />}
                      />
                    ) : (
                      <UserRound size={34} strokeWidth={1.2} aria-hidden="true" />
                    )}
                  </div>
                  <ImageUploadEditor
                    profile="portrait"
                    label={showPortrait ? 'Trocar foto' : 'Escolher foto'}
                    disabled={busy}
                    onConfirm={prepared => setDraft(value => ({...value, portrait: prepared, removePortrait: false}))}
                  />
                  {showPortrait && (
                    <button
                      type="button"
                      className="cast-link-btn"
                      disabled={busy}
                      onClick={() =>
                        setDraft(value => ({
                          ...value,
                          portrait: null,
                          removePortrait: Boolean(editing?.portrait_asset_id),
                          usePortrait: false,
                        }))
                      }
                    >
                      Remover foto
                    </button>
                  )}
                </div>
                <div className="cast-npc-slot">
                  <span className="cast-npc-slot-label">Token</span>
                  <div className="cast-npc-frame cast-npc-frame-token">
                    {draft.usePortrait && draft.portrait ? (
                      <img src={portraitPreview} alt="" />
                    ) : draft.token ? (
                      <img src={tokenPreview} alt="" />
                    ) : showToken && editing ? (
                      <PrivateImage
                        asset={images[draft.usePortrait ? editing.portrait_asset_id : editing.token_asset_id]}
                        mediaScope={scopeFor}
                        persistentMedia={{kind: 'npc', id: editing.id, campaignId, slot: 'token'}}
                        variant="token"
                        alt={'Token de ' + editing.name}
                        fallback={<ImageIcon aria-hidden="true" />}
                      />
                    ) : (
                      <ImageIcon size={28} strokeWidth={1.2} aria-hidden="true" />
                    )}
                  </div>
                  <ImageUploadEditor
                    profile="token"
                    label={showToken ? 'Trocar token' : 'Escolher token'}
                    disabled={busy || draft.usePortrait}
                    onConfirm={prepared =>
                      setDraft(value => ({...value, token: prepared, removeToken: false, usePortrait: false}))
                    }
                  />
                  {showToken && !draft.usePortrait && (
                    <button
                      type="button"
                      className="cast-link-btn"
                      disabled={busy}
                      onClick={() =>
                        setDraft(value => ({
                          ...value,
                          token: null,
                          removeToken: Boolean(editing?.token_asset_id),
                          usePortrait: false,
                        }))
                      }
                    >
                      Remover token
                    </button>
                  )}
                </div>
                {showPortrait && (
                  <label className="cast-npc-check">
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
                    />
                    Usar a foto de perfil como token
                  </label>
                )}
              </div>
              <div className="cast-npc-fields">
                <label>
                  Nome
                  <input
                    className="form-control"
                    required
                    maxLength={90}
                    autoFocus
                    placeholder="Ex.: Dona Cida, a dona da pensão"
                    value={draft.name}
                    onChange={event => setDraft(value => ({...value, name: event.target.value}))}
                  />
                </label>
                <label>
                  <span className="cast-private-label">
                    Descrição <small>opcional</small>
                  </span>
                  <textarea
                    className="form-control"
                    rows={3}
                    maxLength={4000}
                    disabled={notesReady === false}
                    placeholder="Aparência, jeito de falar, onde costuma estar…"
                    value={draft.description}
                    onChange={event => setDraft(value => ({...value, description: event.target.value}))}
                  />
                </label>
                <label>
                  <span className="cast-private-label">
                    Notas do mestre <small>opcional</small>
                    <span className="cast-private">
                      <Lock size={11} aria-hidden="true" /> só você vê
                    </span>
                  </span>
                  <textarea
                    className="form-control"
                    rows={4}
                    maxLength={20000}
                    disabled={notesReady === false}
                    placeholder="Segredos, ganchos, o que ele sabe…"
                    value={draft.notes}
                    onChange={event => setDraft(value => ({...value, notes: event.target.value}))}
                  />
                </label>
                {notesReady === false && (
                  <small className="cast-muted" role="status">
                    Descrição e notas ficam disponíveis depois que a atualização do banco for aplicada.
                  </small>
                )}
              </div>
            </div>
            <div className="btn-row cast-dialog-actions">
              <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-accent" disabled={busy || !draft.name.trim()}>
                {busy ? 'Salvando…' : editing ? 'Salvar NPC' : 'Criar NPC'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
