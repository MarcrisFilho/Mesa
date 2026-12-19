import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {FilePlus2, FolderPlus, Search, Trash2, Upload} from 'lucide-react'
import {DOC_KIND, fold} from '../domain/mural-state.js'
import {Dialog} from './Dialog.jsx'
import {DocumentPanel} from './DocumentPanel.jsx'
import {Field} from './Fields.jsx'
import {ACCEPT, readFile, savePages, sweepImages} from './ingest.js'
import {Picture} from './nodes.jsx'
import {useMural, useMuralContext} from './context.js'

export const DOC_COLUMNS =
  'id,folder_id,kind,title,summary,master_note,location,characters,session_label,category,tags,status,version,updated_at'
export const check = ({data, error}) => {
  if (error) throw error
  return data
}
export const asPage = page =>
  page && {asset: page.asset_id, preview: page.preview_asset_id, w: page.width, h: page.height}
const SHELVES = ['all', 'secret', 'loose', 'archived']
const NO_FILTER = {text: '', kind: '', location: '', character: '', session: '', category: ''}

export default function Archive({onClose}) {
  return (
    <Dialog title="Acervo do mestre" onClose={onClose} className="mural-archive-dialog">
      <ArchiveBody />
    </Dialog>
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

export function ArchiveBody() {
  const {client, campaignId, store} = useMuralContext()
  const {docs, folders, covers, loading, load, setData} = useArchive()
  const deliveries = useMural(s => s.deliveries)
  const [folder, setFolder] = useState('all')
  const [filters, setFilters] = useState(NO_FILTER)
  const [selected, setSelected] = useState(null)
  const [progress, setProgress] = useState('')
  const [dragging, setDragging] = useState(false)
  const picker = useRef(null)
  const hits = useTextHits(filters.text.trim())
  const sent = useMemo(
    () => new Set([...deliveries.values()].filter(d => d.master && !d.master.revoked).map(d => d.master.document)),
    [deliveries]
  )
  const inside = useMemo(() => {
    if (SHELVES.includes(folder)) return null
    const ids = new Set([folder])
    for (let size = 0; size !== ids.size;) {
      size = ids.size
      for (const f of folders) if (ids.has(f.parent_id)) ids.add(f.id)
    }
    return ids
  }, [folder, folders])

  const needle = fold(filters.text.trim())
  const rows = docs.filter(
    doc =>
      (folder === 'archived') === (doc.status === 'archived') &&
      (!inside || inside.has(doc.folder_id)) &&
      !(folder === 'loose' && doc.folder_id) &&
      !(folder === 'secret' && sent.has(doc.id)) &&
      (!filters.kind || doc.kind === filters.kind) &&
      (!filters.location || doc.location === filters.location) &&
      (!filters.session || doc.session_label === filters.session) &&
      (!filters.category || doc.category === filters.category) &&
      (!filters.character || doc.characters.includes(filters.character)) &&
      (!needle ||
        hits?.has(doc.id) ||
        fold(
          [doc.title, doc.summary, doc.location, doc.category, doc.session_label, ...doc.tags, ...doc.characters].join(
            ' '
          )
        ).includes(needle))
  )
  const active = docs.filter(doc => doc.status === 'active')
  const fail = error => store.notify(error.message, 'error')

  const create = async (title, kind) => {
    const row = check(
      await client
        .from('case_documents')
        .insert({campaign_id: campaignId, title: title.slice(0, 160), kind, ...(inside && {folder_id: folder})})
        .select(DOC_COLUMNS)
        .single()
    )
    setData(old => ({...old, docs: [row, ...old.docs]}))
    return row
  }
  const importFiles = async files => {
    for (const [n, file] of [...files].entries()) {
      const tag = files.length > 1 ? `${n + 1} de ${files.length}: ` : ''
      let source, doc
      try {
        setProgress(`${tag}lendo ${file.name}…`)
        source = await readFile(file)
        doc = await create(
          file.name.replace(/\.\w+$/, '') || 'Sem título',
          file.type.startsWith('image/') ? 'photo' : 'document'
        )
        await savePages(client, campaignId, doc.id, source.pages, {
          onProgress: (done, all) => setProgress(`${tag}${file.name}, página ${done} de ${all}`),
        })
        setSelected(doc.id)
      } catch (error) {
        fail(error)
        // Documento criado pela metade não fica no acervo.
        if (doc) await client.rpc('case_delete_document', {p_document: doc.id}).then(() => sweepImages(client))
      } finally {
        void source?.close()
      }
    }
    setProgress('')
    await load()
  }

  const values = key =>
    [...new Set(docs.flatMap(doc => doc[key]).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .map(value => [value, value])
  const filter = (key, label, options) =>
    options.length > 0 && (
      <select
        key={key}
        aria-label={label}
        value={filters[key]}
        onChange={event => setFilters({...filters, [key]: event.target.value})}
      >
        <option value="">{label}</option>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    )
  const shelf = (id, label, count, depth = 0) => (
    <button style={{paddingLeft: 10 + depth * 14}} aria-current={folder === id} onClick={() => setFolder(id)}>
      {label} <small>{count}</small>
    </button>
  )
  const tree = (parent, depth = 0) =>
    folders
      .filter(f => (f.parent_id ?? null) === parent)
      .map(f => (
        <li key={f.id}>
          {shelf(f.id, f.name, active.filter(d => d.folder_id === f.id).length, depth)}
          {depth < 6 && <ul>{tree(f.id, depth + 1)}</ul>}
        </li>
      ))
  const doc = docs.find(d => d.id === selected)

  return (
    <div
      className={'mural-archive' + (dragging ? ' is-dropping' : '') + (doc ? ' has-doc' : '')}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={event => !event.currentTarget.contains(event.relatedTarget) && setDragging(false)}
      onDrop={event => {
        event.preventDefault()
        setDragging(false)
        if (!progress) void importFiles(event.dataTransfer.files)
      }}
    >
      <nav className="mural-shelves" aria-label="Coleções">
        <h3>Coleções</h3>
        <ul>
          <li>{shelf('all', 'Tudo', active.length)}</li>
          <li>{shelf('secret', 'Ainda secretos', active.filter(d => !sent.has(d.id)).length)}</li>
          <li>{shelf('loose', 'Sem pasta', active.filter(d => !d.folder_id).length)}</li>
          <li>{shelf('archived', 'Arquivados', docs.length - active.length)}</li>
        </ul>
        <h3>Pastas</h3>
        <ul>{tree(null)}</ul>
        <FolderTools
          folder={inside ? folders.find(f => f.id === folder) : null}
          load={load}
          fail={fail}
          reset={() => setFolder('all')}
        />
      </nav>
      <section className="mural-docs" aria-label="Documentos">
        <div className="mural-row">
          <button className="mural-button is-kraft" disabled={Boolean(progress)} onClick={() => picker.current.click()}>
            <Upload aria-hidden="true" /> Importar arquivos
          </button>
          <button
            className="mural-button"
            onClick={() => create('Documento sem título', 'document').then(row => setSelected(row.id), fail)}
          >
            <FilePlus2 aria-hidden="true" /> Escrever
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
              void importFiles(files)
            }}
          />
        </div>
        <label className="mural-search">
          <Search aria-hidden="true" />
          <input
            data-focus
            value={filters.text}
            placeholder="Título, etiqueta ou texto"
            aria-label="Buscar no acervo"
            onChange={event => setFilters({...filters, text: event.target.value})}
          />
        </label>
        <div className="mural-filters">
          {filter(
            'kind',
            'Tipo',
            [...new Set(docs.map(d => d.kind))].map(kind => [kind, DOC_KIND[kind]])
          )}
          {filter('location', 'Local', values('location'))}
          {filter('character', 'Personagem', values('characters'))}
          {filter('session', 'Sessão', values('session_label'))}
          {filter('category', 'Categoria', values('category'))}
        </div>
        {progress && <p role="status">{progress}</p>}
        <ul className="mural-file-list">
          {rows.slice(0, 200).map(row => {
            const cover = covers.get(row.id)
            return (
              <li key={row.id}>
                <button className="mural-file" aria-current={selected === row.id} onClick={() => setSelected(row.id)}>
                  <span className="mural-file-thumb">
                    {cover?.asset_id ? <Picture page={asPage(cover)} width={64} alt="" /> : <i>{row.title}</i>}
                  </span>
                  <span>
                    <b>{row.title}</b>
                    <small>{[DOC_KIND[row.kind], row.location, row.session_label].filter(Boolean).join(', ')}</small>
                    <small className={sent.has(row.id) ? 'is-sent' : ''}>
                      {sent.has(row.id) ? 'Entregue' : 'Secreto'}
                    </small>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {rows.length > 200 && (
          <p className="mural-small">Mostrando 200 de {rows.length}. Use a busca para chegar ao resto.</p>
        )}
        {!rows.length && (
          <div className="mural-none">
            <p>
              {loading
                ? 'Abrindo o acervo…'
                : docs.length
                  ? 'Nada com esse filtro.'
                  : 'Arraste fotos, PDFs ou textos para cá.'}
            </p>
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
      </section>
      {doc ? (
        <DocumentPanel
          key={doc.id}
          doc={doc}
          folders={folders}
          load={load}
          fail={fail}
          onPatch={row => setData(old => ({...old, docs: old.docs.map(d => (d.id === row.id ? row : d))}))}
          onClose={() => setSelected(null)}
        />
      ) : (
        <p className="mural-none mural-doc-panel">Escolha um documento para ver as páginas e conferir a entrega.</p>
      )}
    </div>
  )
}

function FolderTools({folder, load, fail, reset}) {
  const {client, campaignId} = useMuralContext()
  const [name, setName] = useState('')
  const run = request => Promise.resolve(request).then(check).then(load, fail)
  const label = folder ? 'Nova subpasta' : 'Nova pasta'
  return (
    <div className="mural-folder-tools">
      <form
        onSubmit={event => {
          event.preventDefault()
          if (!name.trim()) return
          void run(
            client
              .from('case_folders')
              .insert({campaign_id: campaignId, name: name.trim(), parent_id: folder?.id ?? null})
          )
          setName('')
        }}
      >
        <input
          value={name}
          maxLength={80}
          aria-label={label}
          placeholder={label}
          onChange={event => setName(event.target.value)}
        />
        <button className="mural-icon" aria-label="Criar pasta">
          <FolderPlus aria-hidden="true" />
        </button>
      </form>
      {folder && (
        <>
          <Field
            label="Nome da pasta"
            value={folder.name}
            limit={80}
            onSave={value => value && run(client.from('case_folders').update({name: value}).eq('id', folder.id))}
          />
          <button
            className="mural-button"
            onClick={() => {
              reset()
              void run(client.from('case_folders').delete().eq('id', folder.id))
            }}
          >
            <Trash2 aria-hidden="true" /> Desfazer pasta
          </button>
          <p className="mural-small">O que está dentro continua no acervo.</p>
        </>
      )}
    </div>
  )
}
