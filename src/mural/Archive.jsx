import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {ArrowLeft, Folder, FolderPlus, MapPin, PenLine, Plus, Search, Settings, Trash2, X} from 'lucide-react'
import {deliveryOf} from '../domain/mural-documents.js'
import {fold} from '../domain/mural-state.js'
import {DocumentPanel} from './DocumentPanel.jsx'
import {Field} from './Fields.jsx'
import {DOC_TYPE, heldDocument, holdDocument} from './held.js'
import {ACCEPT} from './ingest.js'
import {Picture} from './nodes.jsx'
import {
  DOC_COLUMNS,
  asPage,
  audienceText,
  check,
  importToArchive,
  liveDeliveries,
  putOnTable,
  takeBack,
} from './publish.js'
import {memberName, useMural, useMuralContext} from './context.js'
import './drawer.css'

// Gaveta ao lado do mural: a mesa continua à vista, para o mestre arrastar até ela.
export default function Archive({first, onClose}) {
  return (
    <aside
      className="mural-drawer"
      aria-label="Acervo do mestre"
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.stopPropagation()
        onClose()
      }}
    >
      <ArchiveBody first={first} onClose={onClose} />
    </aside>
  )
}

function useArchive() {
  const {client, campaignId, store} = useMuralContext()
  const [data, setData] = useState({docs: [], folders: [], covers: new Map(), loading: true})
  const load = useCallback(async () => {
    try {
      const [docs, folders, covers] = (
        await Promise.all([
          client
            .from('case_documents')
            .select(DOC_COLUMNS)
            .eq('campaign_id', campaignId)
            .order('updated_at', {ascending: false})
            .limit(1000),
          client.from('case_folders').select('id,parent_id,name').eq('campaign_id', campaignId).order('name'),
          client
            .from('case_pages')
            .select('document_id,version,asset_id,preview_asset_id,width,height')
            .eq('campaign_id', campaignId)
            .eq('position', 1),
        ])
      ).map(check)
      const first = new Map()
      for (const page of covers)
        if ((first.get(page.document_id)?.version ?? 0) < page.version) first.set(page.document_id, page)
      setData({docs, folders, covers: first, loading: false})
    } catch (error) {
      setData(old => ({...old, loading: false}))
      store.notify(error.message, 'error')
    }
  }, [client, campaignId, store])
  useEffect(() => void load(), [load])
  return {...data, load, setData}
}

// O texto das páginas só é procurado no servidor, e depois de três letras.
function useTextHits(text) {
  const {client, campaignId} = useMuralContext()
  const [hits, setHits] = useState(null)
  useEffect(() => {
    setHits(null)
    if (text.length < 3) return undefined
    let stale = false
    const timer = setTimeout(async () => {
      const {data} = await client
        .from('case_pages')
        .select('document_id')
        .eq('campaign_id', campaignId)
        .ilike('body', `%${text.replace(/[%_\\]/g, '\\$&')}%`)
        .limit(200)
      if (!stale) setHits(new Set((data ?? []).map(row => row.document_id)))
    }, 350)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [text, client, campaignId])
  return hits
}

const PLAYERS = 'players'
const coversTable = () => window.innerWidth <= 760

export function ArchiveBody({first = null, onClose}) {
  const context = useMuralContext()
  const {client, campaignId, store, ui} = context
  const {docs, folders, covers, loading, load, setData} = useArchive()
  const {deliveries, members, busy} = useMural(s => ({deliveries: s.deliveries, members: s.members, busy: s.busy}))
  const [folder, setFolder] = useState(null)
  const [show, setShow] = useState('all')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState(first)
  const [dropping, setDropping] = useState('')
  const [naming, setNaming] = useState(false)
  const [sending, setSending] = useState('')
  const picker = useRef(null)
  const hits = useTextHits(text.trim())
  useEffect(() => {
    if (first) setSelected(first)
  }, [first])

  const live = useMemo(() => {
    const map = new Map()
    for (const d of deliveries.values()) if (d.master && !d.master.revoked) map.set(d.master.document, d)
    return map
  }, [deliveries])
  // Um jogador pôs algo na mesa com a gaveta aberta: aparece aqui também.
  const tried = useRef(new Set())
  useEffect(() => {
    if (loading) return
    const known = new Set(docs.map(doc => doc.id))
    const fresh = [...live.keys()].filter(id => !known.has(id) && !tried.current.has(id))
    if (!fresh.length) return
    for (const id of fresh) tried.current.add(id)
    void load()
  }, [live, docs, loading, load])

  const needle = fold(text.trim())
  const active = docs.filter(doc => doc.status === 'active')
  const archived = docs.length - active.length
  const matches = doc =>
    !needle ||
    hits?.has(doc.id) ||
    fold(
      [doc.title, doc.summary, doc.location, doc.category, doc.session_label, ...doc.tags, ...doc.characters].join(' ')
    ).includes(needle)
  // Como num explorador de arquivos: o que está em pasta aparece dentro dela. Busca e
  // separação por situação olham o acervo inteiro.
  const browsing = !needle && show === 'all'
  const here = folders.find(f => f.id === folder)
  const inPlace = doc => {
    if (!browsing) return true
    if (folder === PLAYERS) return Boolean(doc.author_id) && !doc.folder_id
    return folder ? doc.folder_id === folder : !doc.folder_id && !doc.author_id
  }
  const rows = docs.filter(
    doc =>
      (show === 'archived') === (doc.status === 'archived') &&
      (show !== 'on' || live.has(doc.id)) &&
      (show !== 'off' || !live.has(doc.id)) &&
      matches(doc) &&
      inPlace(doc)
  )
  const tiles = browsing && folder !== PLAYERS ? folders.filter(f => (f.parent_id ?? null) === folder) : []
  const sentByPlayers = active.filter(doc => doc.author_id && !doc.folder_id).length
  const showPlayers = browsing && folder === null && sentByPlayers > 0
  const fail = error => store.notify(error.message, 'error')
  const patch = row => setData(old => ({...old, docs: old.docs.map(d => (d.id === row.id ? {...d, ...row} : d))}))
  const run = request => Promise.resolve(request).then(check).then(load, fail)
  const importFiles = files => void importToArchive(context, files, here?.id, load)

  const put = async doc => {
    setSending(doc.id)
    const card = await putOnTable(context, doc)
    setSending('')
    if (!card || !ui.locate) return
    // Na tela pequena a gaveta cobre a mesa: sai da frente para mostrar o resultado.
    if (coversTable()) onClose?.()
    requestAnimationFrame(() => ui.locate(card))
  }
  const locate = doc => {
    const state = store.getState()
    const ids = new Set(liveDeliveries(state, doc.id).map(d => d.id))
    const card = [...state.items.values()].find(item => item.kind === 'evidence' && ids.has(item.delivery))
    if (!card) return void put(doc)
    if (coversTable()) onClose?.()
    ui.select(new Set([card.id]))
    ui.locate(card.id)
  }
  const write = () =>
    Promise.resolve(
      client
        .from('case_documents')
        .insert({campaign_id: campaignId, title: 'Sem título', kind: 'letter', ...(here && {folder_id: here.id})})
        .select(DOC_COLUMNS)
        .single()
    )
      .then(check)
      .then(row => {
        setData(old => ({...old, docs: [row, ...old.docs]}))
        setSelected(row.id)
      }, fail)
  const createFolder = event => {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name').trim()
    setNaming(false)
    if (name) void run(client.from('case_folders').insert({campaign_id: campaignId, name, parent_id: here?.id ?? null}))
  }
  // Soltar um documento na pasta guarda nela.
  const target = (key, into) => ({
    onDragOver: event => {
      if (!event.dataTransfer.types.includes(DOC_TYPE)) return
      event.preventDefault()
      event.stopPropagation()
      setDropping(key)
    },
    onDragLeave: () => setDropping(''),
    onDrop: event => {
      const doc = heldDocument(event)
      if (!doc) return
      event.preventDefault()
      event.stopPropagation()
      setDropping('')
      void run(client.from('case_documents').update({folder_id: into}).eq('id', doc.id))
    },
  })

  const doc = docs.find(d => d.id === selected)
  if (doc)
    return (
      <DocumentPanel
        key={doc.id}
        doc={doc}
        folders={folders}
        load={load}
        fail={fail}
        onPatch={patch}
        onPut={() => put(doc)}
        onLocate={ui.locate && (() => locate(doc))}
        onClose={() => setSelected(null)}
        onLeave={onClose}
      />
    )

  const tab = (id, label) => (
    <button aria-pressed={show === id} onClick={() => setShow(id)}>
      {label}
    </button>
  )
  const empty = loading
    ? 'Abrindo o acervo…'
    : !docs.length
      ? 'Solte fotos, PDFs ou textos aqui. Eles ficam guardados só para você até irem para a mesa.'
      : browsing
        ? 'Solte arquivos aqui para guardar.'
        : 'Nada por aqui.'
  return (
    <div
      className={'mural-archive' + (dropping === 'files' ? ' is-dropping' : '')}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDropping('files')
      }}
      onDragLeave={event => !event.currentTarget.contains(event.relatedTarget) && setDropping('')}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDropping('')
        importFiles(event.dataTransfer.files)
      }}
    >
      <header className="drawer-top">
        <div className="drawer-title">
          <h2>Acervo do mestre</h2>
          {onClose && (
            <button className="mural-icon" aria-label="Fechar o acervo" onClick={onClose}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="mural-small">
          {ui.locate ? 'Arraste para a mesa.' : 'Use “Pôr na mesa” para mostrar aos jogadores.'} Todos veem e podem
          baixar, a não ser que você mude.
        </p>
        <div className="drawer-actions">
          <button className="mural-button is-kraft" disabled={Boolean(busy)} onClick={() => picker.current.click()}>
            <Plus aria-hidden="true" /> Adicionar arquivos
          </button>
          <button className="mural-icon" aria-label="Escrever documento" title="Escrever documento" onClick={write}>
            <PenLine aria-hidden="true" />
          </button>
          <button
            className="mural-icon"
            aria-label="Nova pasta"
            title="Nova pasta"
            aria-expanded={naming}
            onClick={() => setNaming(!naming)}
          >
            <FolderPlus aria-hidden="true" />
          </button>
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept={ACCEPT}
            data-testid="mural-import"
            onChange={event => {
              const files = [...event.target.files]
              event.target.value = ''
              importFiles(files)
            }}
          />
        </div>
        {naming && (
          <form className="drawer-naming" onSubmit={createFolder}>
            <input name="name" autoFocus maxLength={80} aria-label="Nome da pasta" placeholder="Nome da pasta" />
            <button className="mural-button">Criar</button>
          </form>
        )}
        <label className="mural-search">
          <Search aria-hidden="true" />
          <input
            value={text}
            placeholder="Buscar por nome ou texto"
            aria-label="Buscar no acervo"
            onChange={event => setText(event.target.value)}
          />
        </label>
        <div className="drawer-tabs" role="group" aria-label="Mostrar">
          {tab('all', 'Tudo')}
          {tab('off', 'Fora da mesa')}
          {tab('on', 'Na mesa')}
          {(archived > 0 || show === 'archived') && tab('archived', 'Arquivados')}
        </div>
        {busy && !ui.locate && <p role="status">{busy}</p>}
      </header>

      <div className="drawer-body">
        {browsing && folder !== null && (
          <div className="drawer-folder-head">
            <button
              className={'mural-button' + (dropping === 'up' ? ' is-target' : '')}
              onClick={() => setFolder(here?.parent_id ?? null)}
              {...(here && target('up', here.parent_id ?? null))}
            >
              <ArrowLeft aria-hidden="true" /> Voltar
            </button>
            {here ? (
              <>
                <Field
                  key={here.id}
                  label="Pasta"
                  value={here.name}
                  limit={80}
                  onSave={name => name && run(client.from('case_folders').update({name}).eq('id', here.id))}
                />
                <button
                  className="mural-icon"
                  aria-label="Desfazer pasta"
                  title="Desfazer a pasta. O que está dentro continua no acervo."
                  onClick={() => {
                    setFolder(here.parent_id ?? null)
                    void run(client.from('case_folders').delete().eq('id', here.id))
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </>
            ) : (
              <h3>Dos jogadores</h3>
            )}
          </div>
        )}
        {(tiles.length > 0 || showPlayers) && (
          <ul className="drawer-folders">
            {tiles.map(f => (
              <li key={f.id}>
                <button
                  className={dropping === f.id ? 'is-target' : ''}
                  onClick={() => setFolder(f.id)}
                  {...target(f.id, f.id)}
                >
                  <Folder aria-hidden="true" />
                  <span>{f.name}</span>
                  <small>{active.filter(d => d.folder_id === f.id).length}</small>
                </button>
              </li>
            ))}
            {showPlayers && (
              <li>
                <button onClick={() => setFolder(PLAYERS)}>
                  <Folder aria-hidden="true" />
                  <span>Dos jogadores</span>
                  <small>{sentByPlayers}</small>
                </button>
              </li>
            )}
          </ul>
        )}
        <ul className="drawer-docs">
          {rows.slice(0, 200).map(row => {
            const cover = covers.get(row.id),
              open = live.get(row.id),
              state = open ? open.master : deliveryOf(row)
            return (
              <li key={row.id} className={open ? 'is-live' : ''}>
                <button
                  className="drawer-paper"
                  aria-label={`${row.title}, abrir configurações`}
                  onClick={() => setSelected(row.id)}
                  {...holdDocument(row)}
                >
                  {cover?.asset_id ? <Picture page={asPage(cover)} width={240} alt="" /> : <i>{row.title}</i>}
                  {open && <em>Na mesa</em>}
                </button>
                <b title={row.title}>{row.title}</b>
                {row.author_id && <small>De {memberName(members, row.author_id)}</small>}
                {state.audience !== 'all' && <small className="is-some">{audienceText(members, state)}</small>}
                <div className="drawer-doc-actions">
                  {open && ui.locate ? (
                    <button className="mural-button" onClick={() => locate(row)}>
                      <MapPin aria-hidden="true" /> Ver no mural
                    </button>
                  ) : (
                    <button
                      className="mural-button"
                      disabled={sending === row.id || (!open && row.status === 'archived')}
                      onClick={() => (open ? takeBack(context, row.id) : put(row))}
                    >
                      {open ? 'Recolher' : 'Pôr na mesa'}
                    </button>
                  )}
                  <button
                    className="mural-button"
                    aria-label={`Editar e gerenciar acesso de ${row.title}`}
                    title="Editar e gerenciar acesso"
                    onClick={() => setSelected(row.id)}
                  >
                    <Settings aria-hidden="true" /> Editar
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
        {rows.length > 200 && (
          <p className="mural-small">Mostrando 200 de {rows.length}. Use a busca para chegar ao resto.</p>
        )}
        {!rows.length && !tiles.length && !showPlayers && (
          <div className="mural-none">
            <p>{empty}</p>
            {!loading && !docs.length && (
              <button
                className="mural-button"
                onClick={async () => {
                  try {
                    const total = check(await client.rpc('case_import_clues', {p_campaign: campaignId}))
                    store.notify(
                      total ? `${total} pistas copiadas para o acervo.` : 'Nenhuma pista antiga para copiar.'
                    )
                    await load()
                  } catch (error) {
                    fail(error)
                  }
                }}
              >
                Copiar as pistas da campanha
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
