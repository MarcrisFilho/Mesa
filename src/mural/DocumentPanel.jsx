import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {ArrowLeft, MapPin, Trash2, X} from 'lucide-react'
import {deliveryOf, publicPages} from '../domain/mural-documents.js'
import {DOC_KIND} from '../domain/mural-state.js'
import {Cropper} from './Cropper.jsx'
import {Check, Choice, Field} from './Fields.jsx'
import {holdDocument} from './held.js'
import {ACCEPT, readFile, savePages, sweepImages} from './ingest.js'
import {evidenceSize} from './looks.js'
import {EvidenceFace, Picture} from './nodes.jsx'
import {DOC_COLUMNS, asPage, audienceText, check, liveDeliveries, takeBack} from './publish.js'
import {useMural, useMuralContext} from './context.js'

const list = text =>
  [
    ...new Set(
      text
        .split(',')
        .map(part => part.trim())
        .filter(Boolean)
    ),
  ].slice(0, 40)
const ORIGIN = {crop: 'recorte', censored: 'com tarja'}
const pageTitle = page =>
  [page.label || `Página ${page.position}`, page.side === 'back' && 'verso', ORIGIN[page.origin]]
    .filter(Boolean)
    .join(', ')

// Quem vê e quem baixa valem na hora: antes de ir para a mesa ficam guardados no documento;
// depois, mudam a entrega que os jogadores já têm.
function useDelivery(doc, onPatch, fail) {
  const {client, store} = useMuralContext()
  const deliveries = useMural(s => s.deliveries)
  const open = useMemo(() => liveDeliveries({deliveries}, doc.id), [deliveries, doc.id])
  const [draft, setDraft] = useState(null)
  const turn = useRef(0)
  const now = open[0]
    ? {
        title: open[0].title,
        description: open[0].description,
        audience: open[0].master.audience,
        readers: open[0].master.readers,
        download: Boolean(open[0].download),
        movers: open[0].master.movers ?? null,
      }
    : deliveryOf(doc)
  const change = async (patch, base = doc) => {
    const mine = ++turn.current
    const preset = {...base.preset, ...patch}
    for (const key of Object.keys(preset)) if (preset[key] === null) delete preset[key]
    const next = deliveryOf(base, preset)
    const wire = {}
    for (const key of Object.keys(patch)) {
      const name = key === 'fixed' ? 'movers' : key
      if (name in next) wire[name] = next[name]
    }
    if (next.audience === 'all') delete wire.readers
    setDraft(old => ({...old, ...wire}))
    try {
      onPatch(check(await client.from('case_documents').update({preset}).eq('id', doc.id).select(DOC_COLUMNS).single()))
      if (Object.keys(wire).length)
        for (const d of liveDeliveries(store.getState(), doc.id))
          await store.rpc('case_update_delivery', {p_delivery: d.id, p_patch: wire})
      if (open.length) await store.sync()
    } catch (error) {
      fail(error)
      await store.sync()
    } finally {
      if (mine === turn.current) setDraft(null)
    }
  }
  return {open, value: {...now, ...draft}, change}
}

function Audience({value, change}) {
  const members = useMural(s => s.members)
  const all = value.audience === 'all'
  const toggle = id => {
    const readers = all ? [] : value.readers
    const next = readers.includes(id) ? readers.filter(r => r !== id) : [...readers, id]
    void change({audience: 'some', readers: next})
  }
  return (
    <fieldset className="drawer-who">
      <legend>Quem vê</legend>
      <div>
        <button type="button" aria-pressed={all} onClick={() => change({audience: 'all', readers: null})}>
          Todos
        </button>
        {members
          .filter(m => !m.master)
          .map(player => (
            <button
              type="button"
              key={player.id}
              aria-pressed={!all && value.readers.includes(player.id)}
              onClick={() => toggle(player.id)}
            >
              {player.name}
            </button>
          ))}
      </div>
      {!all && <p className="mural-small">{audienceText(members, value)}.</p>}
    </fieldset>
  )
}

export function DocumentPanel({doc, folders, load, fail, onPatch, onPut, onLocate, onClose, onLeave}) {
  const context = useMuralContext()
  const {client, campaignId, store} = context
  const {open, value, change} = useDelivery(doc, onPatch, fail)
  const [pages, setPages] = useState(null)
  const [version, setVersion] = useState(doc.version)
  const [cropping, setCropping] = useState(null)
  const [writing, setWriting] = useState(null)
  const [busy, setBusy] = useState('')
  const [deleting, setDeleting] = useState(false)
  const picker = useRef(null),
    newVersion = useRef(false),
    report = useRef(fail)
  report.current = fail
  const read = useCallback(
    () =>
      client
        .from('case_pages')
        .select('*')
        .eq('document_id', doc.id)
        .order('version')
        .order('position')
        .then(check)
        .then(
          rows => {
            setPages(rows)
            // Documento novo, sem nada: já abre a folha para escrever.
            if (!rows.length) setWriting(old => old ?? {body: '', side: 'front'})
          },
          error => report.current(error)
        ),
    [client, doc.id]
  )
  useEffect(() => void read(), [read])
  useEffect(() => setVersion(doc.version), [doc.version])

  const save = patch =>
    client
      .from('case_documents')
      .update(patch)
      .eq('id', doc.id)
      .select(DOC_COLUMNS)
      .single()
      .then(check)
      .then(row => {
        onPatch(row)
        return row
      }, fail)
  // Um nome só. O título à parte para os jogadores existe, mas é opcional.
  const rename = async title => {
    const row = await save({title})
    if (row && open.length && !doc.preset?.title) await change({title: null}, row)
  }
  const add = async (entries, fresh = false) => {
    try {
      const saved = await savePages(client, campaignId, doc.id, entries, {
        newVersion: fresh,
        onProgress: (n, all) => setBusy(`Página ${n} de ${all}`),
      })
      await Promise.all([read(), load()])
      return saved
    } finally {
      setBusy('')
    }
  }
  const choose = fresh => {
    newVersion.current = fresh
    picker.current.click()
  }
  const addFiles = async files => {
    const sources = []
    try {
      for (const file of files) sources.push(await readFile(file))
      if (!sources.length) return
      await add(
        sources.flatMap(source => source.pages),
        newVersion.current
      )
      setWriting(null)
    } catch (error) {
      fail(error)
    } finally {
      for (const source of sources) void source.close()
    }
  }
  const saveCrop = async made => {
    const saved = await add([made])
    // Quem já tinha escolhido as páginas à mão também troca a original pela coberta.
    const chosen = doc.preset?.pages
    if (chosen && cropping.id in chosen && saved?.[0]) {
      const {[cropping.id]: _, ...rest} = chosen
      await change({pages: {...rest, [saved[0].id]: false}})
    }
    if (open.length) store.notify('A página nova está guardada. Marque-a em Páginas para os jogadores verem.')
    setCropping(null)
  }
  const remove = async () => {
    try {
      if (open.length && !(await takeBack(context, doc.id))) return
      check(await client.rpc('case_delete_document', {p_document: doc.id}))
      sweepImages(client)
      onClose()
      await Promise.all([load(), store.sync()])
    } catch (error) {
      setDeleting(false)
      fail(error)
    }
  }
  const removePage = page =>
    client
      .rpc('case_delete_page', {p_page: page.id})
      .then(check)
      .then(() => {
        sweepImages(client)
        return Promise.all([read(), load()])
      })
      .catch(fail)

  const shown = (pages ?? []).filter(page => page.version === version)
  const planned = new Map(
    publicPages(
      (pages ?? []).filter(page => page.version === doc.version),
      doc.preset
    ).map(({page, text}) => [page.id, text])
  )
  const given = open[0] && new Map(open[0].pages.map(page => [page.source, page]))
  const going = page => (given ? given.has(page.id) : planned.has(page.id))
  const pick = async (page, on) => {
    const next = new Map(given ? [...given].map(([id, p]) => [id, Boolean(p.text)]) : planned)
    if (on) next.set(page.id, !page.asset_id)
    else next.delete(page.id)
    if (!next.size) return store.notify('Precisa ir ao menos uma página. Para tirar tudo, recolha da mesa.', 'warn')
    try {
      for (const d of open) {
        const there = d.pages.find(p => p.source === page.id)
        if (on === Boolean(there)) continue
        await store.rpc('case_update_delivery', {
          p_delivery: d.id,
          p_patch: on
            ? {add_pages: [{page: page.id, text: !page.asset_id, label: page.label}]}
            : {remove_pages: [there.id]},
        })
      }
      await change({pages: Object.fromEntries(next)})
    } catch (error) {
      fail(error)
    }
  }

  const faces = shown.filter(going).map(page => ({
    id: page.id,
    side: page.side,
    asset: page.asset_id,
    preview: page.preview_asset_id,
    w: page.width,
    h: page.height,
    excerpt: page.asset_id ? '' : page.body.slice(0, 420),
  }))
  const size = faces[0] && evidenceSize(doc.kind, faces[0])
  return (
    <section
      className="mural-archive"
      aria-label={`Configurações de ${doc.title}`}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || cropping) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <header className="drawer-top">
        <div className="drawer-title">
          <button className="mural-button" onClick={onClose} autoFocus>
            <ArrowLeft aria-hidden="true" /> Acervo
          </button>
          {onLeave && (
            <button className="mural-icon" aria-label="Fechar o acervo" onClick={onLeave}>
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </header>
      <div className="drawer-body">
        {size && (
          <div className="drawer-face" {...holdDocument(doc)}>
            <div style={{width: size.w, height: size.h}}>
              <EvidenceFace
                delivery={{kind: doc.kind, title: value.title, description: value.description, pages: faces}}
                page={faces[0]}
                w={size.w}
                h={size.h}
              />
            </div>
          </div>
        )}
        <Field label="Título" value={doc.title} limit={160} onSave={title => title && rename(title)} />
        {writing && (
          <form
            className="mural-write"
            onSubmit={event => {
              event.preventDefault()
              add([writing]).then(() => setWriting(null), fail)
            }}
          >
            <textarea
              rows={9}
              maxLength={60000}
              value={writing.body}
              aria-label="Texto da página"
              placeholder="Escreva a carta, o relatório, o bilhete…"
              onChange={event => setWriting({...writing, body: event.target.value})}
            />
            {shown.length > 0 && (
              <Check
                label="É o verso da página anterior"
                checked={writing.side === 'back'}
                onChange={back => setWriting({...writing, side: back ? 'back' : 'front'})}
              />
            )}
            <div className="mural-row">
              <button className="mural-button is-kraft" disabled={!writing.body.trim()}>
                Guardar texto
              </button>
              {shown.length > 0 ? (
                <button type="button" className="mural-button" onClick={() => setWriting(null)}>
                  Cancelar
                </button>
              ) : (
                <button type="button" className="mural-button" disabled={Boolean(busy)} onClick={() => choose(false)}>
                  Usar um arquivo
                </button>
              )}
            </div>
          </form>
        )}
        <Audience value={value} change={change} />
        <Check label="Podem baixar" checked={value.download} onChange={download => change({download})} />
        {open.length ? (
          <div className="mural-row">
            {onLocate && (
              <button className="mural-button" onClick={onLocate}>
                <MapPin aria-hidden="true" /> Ver na mesa
              </button>
            )}
            <button className="mural-button is-danger" onClick={() => takeBack(context, doc.id)}>
              Recolher da mesa
            </button>
          </div>
        ) : (
          <button
            className="mural-button is-red is-wide"
            disabled={!planned.size || doc.status === 'archived'}
            onClick={onPut}
          >
            Pôr na mesa
          </button>
        )}

        <details>
          <summary>Páginas{shown.length > 0 && ` (${shown.length})`}</summary>
          {doc.version > 1 && (
            <Choice
              label="Versão"
              value={String(version)}
              options={Array.from({length: doc.version}, (_, n) => [
                String(n + 1),
                `Versão ${n + 1}${n + 1 === doc.version ? ', atual' : ''}`,
              ])}
              onChange={next => setVersion(Number(next))}
            />
          )}
          <ul className="mural-pages">
            {shown.map(page => (
              <li key={page.id}>
                <span className="mural-file-thumb">
                  {page.asset_id ? (
                    <Picture page={asPage(page)} width={120} alt="" />
                  ) : (
                    <i>{page.body.slice(0, 120)}</i>
                  )}
                </span>
                <span>
                  <Check label={pageTitle(page)} checked={going(page)} onChange={on => void pick(page, on)} />
                  {!given && going(page) && page.asset_id && page.body && (
                    <Check
                      label="Levar o texto junto"
                      checked={Boolean(planned.get(page.id))}
                      onChange={text => change({pages: {...Object.fromEntries(planned), [page.id]: text}})}
                    />
                  )}
                  <button className="mural-button" onClick={() => setCropping(page)}>
                    Recortar ou cobrir
                  </button>
                </span>
                <button
                  className="mural-icon"
                  aria-label={`Apagar ${pageTitle(page)}`}
                  onClick={() => removePage(page)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mural-small">
            Só as páginas marcadas vão para os jogadores. A recortada ou com tarja entra no lugar da original.
          </p>
          <div className="mural-row">
            <button className="mural-button" disabled={Boolean(busy)} onClick={() => choose(false)}>
              Acrescentar arquivo
            </button>
            <button className="mural-button" onClick={() => setWriting({body: '', side: 'front'})}>
              Escrever página
            </button>
            <button className="mural-button" disabled={Boolean(busy) || !shown.length} onClick={() => choose(true)}>
              Nova versão
            </button>
          </div>
        </details>
        <details>
          <summary>O que o jogador lê</summary>
          <Field
            label="Título diferente para os jogadores"
            value={value.title === doc.title ? '' : value.title}
            placeholder={doc.title}
            limit={160}
            onSave={title => change({title: title || null})}
          />
          <Field
            label="Descrição"
            value={value.description}
            multiline
            limit={2000}
            onSave={description => change({description})}
          />
          <Choice label="Aparência" value={doc.kind} options={DOC_KIND} onChange={kind => save({kind})} />
          {['audio', 'video'].includes(doc.kind) && (
            <p className="mural-small">
              Áudio e vídeo entram como imagem de capa e transcrição. Tocar o arquivo aqui ainda não é possível.
            </p>
          )}
          <Check
            label="Jogadores podem mover o cartão"
            checked={!value.movers}
            onChange={on => change({fixed: on ? null : true})}
          />
        </details>
        <details>
          <summary>Só para você</summary>
          <Field
            label="Nota secreta"
            value={doc.master_note}
            multiline
            limit={10000}
            onSave={master_note => save({master_note})}
          />
          <Choice
            label="Pasta"
            value={doc.folder_id ?? ''}
            options={[['', 'Sem pasta'], ...folders.map(f => [f.id, f.name])]}
            onChange={id => save({folder_id: id || null})}
          />
          <Field label="Resumo" value={doc.summary} multiline limit={4000} onSave={summary => save({summary})} />
          <Field
            label="Etiquetas, separadas por vírgula"
            value={doc.tags.join(', ')}
            limit={1000}
            onSave={text => save({tags: list(text)})}
          />
          <Field
            label="Personagens, separados por vírgula"
            value={doc.characters.join(', ')}
            limit={1000}
            onSave={text => save({characters: list(text)})}
          />
          <Field label="Local" value={doc.location} limit={120} onSave={location => save({location})} />
          <Field label="Sessão" value={doc.session_label} limit={80} onSave={session_label => save({session_label})} />
          <Field label="Categoria" value={doc.category} limit={80} onSave={category => save({category})} />
        </details>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept={ACCEPT}
          onChange={event => {
            const files = [...event.target.files]
            event.target.value = ''
            void addFiles(files)
          }}
        />
        {busy && <p role="status">{busy}</p>}
        <div className="mural-row drawer-end">
          <button
            className="mural-button"
            disabled={open.length > 0}
            title={open.length ? 'Recolha da mesa antes de arquivar' : undefined}
            onClick={() => save({status: doc.status === 'archived' ? 'active' : 'archived'})}
          >
            {doc.status === 'archived' ? 'Restaurar' : 'Arquivar'}
          </button>
          {deleting ? (
            <>
              <button className="mural-button is-danger" onClick={remove}>
                Apagar de vez
              </button>
              <button className="mural-button" onClick={() => setDeleting(false)}>
                Manter
              </button>
            </>
          ) : (
            <button className="mural-button is-danger" onClick={() => setDeleting(true)}>
              Apagar
            </button>
          )}
        </div>
        {deleting && (
          <p className="mural-small">
            Apaga todas as páginas e versões, sem volta.{open.length > 0 && ' Os jogadores perdem o documento na hora.'}
          </p>
        )}
      </div>
      {cropping && <Cropper page={cropping} onClose={() => setCropping(null)} onSave={saveCrop} />}
    </section>
  )
}
