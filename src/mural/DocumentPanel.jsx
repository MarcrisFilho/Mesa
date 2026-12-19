import {useCallback, useEffect, useRef, useState} from 'react'
import {Pin, Trash2} from 'lucide-react'
import {DOC_KIND} from '../domain/mural-state.js'
import {DOC_COLUMNS, asPage, check} from './Archive.jsx'
import {Cropper} from './Cropper.jsx'
import {Deliver, Sent, pageTitle} from './Deliver.jsx'
import {Check, Choice, Field} from './Fields.jsx'
import {ACCEPT, readFile, savePages, sweepImages} from './ingest.js'
import {Picture} from './nodes.jsx'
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

export function DocumentPanel({doc, folders, load, fail, onPatch, onClose}) {
  const {client, campaignId, store, ui} = useMuralContext()
  const deliveries = useMural(s => s.deliveries)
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
        .then(setPages, error => report.current(error)),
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
      .then(onPatch, fail)
  const add = async (entries, fresh = false) => {
    try {
      await savePages(client, campaignId, doc.id, entries, {
        newVersion: fresh,
        onProgress: (n, all) => setBusy(`Página ${n} de ${all}`),
      })
    } finally {
      setBusy('')
    }
    await Promise.all([read(), load()])
  }
  const choose = fresh => {
    newVersion.current = fresh
    picker.current.click()
  }
  const addFiles = async files => {
    const open = []
    try {
      for (const file of files) open.push(await readFile(file))
      if (open.length)
        await add(
          open.flatMap(source => source.pages),
          newVersion.current
        )
    } catch (error) {
      fail(error)
    } finally {
      for (const source of open) void source.close()
    }
  }
  const remove = async () => {
    try {
      check(await client.rpc('case_delete_document', {p_document: doc.id}))
      sweepImages(client)
      onClose()
      await Promise.all([load(), store.sync()])
    } catch (error) {
      setDeleting(false)
      fail(error)
    }
  }

  const shown = (pages ?? []).filter(page => page.version === version)
  const live = [...deliveries.values()].filter(d => d.master?.document === doc.id && !d.master.revoked)
  return (
    <section className="mural-doc-panel" aria-label={doc.title}>
      <button className="mural-button only-small" onClick={onClose}>
        Voltar à lista
      </button>
      <Field label="Título no acervo" value={doc.title} limit={160} onSave={title => title && save({title})} />
      <Choice label="Tipo de evidência" value={doc.kind} options={DOC_KIND} onChange={kind => save({kind})} />
      {['audio', 'video'].includes(doc.kind) && (
        <p className="mural-small">
          Áudio e vídeo entram como imagem de capa e transcrição. Tocar o arquivo aqui ainda não é possível.
        </p>
      )}
      <h3>Páginas</h3>
      {doc.version > 1 && (
        <Choice
          label="Versão"
          value={String(version)}
          options={Array.from({length: doc.version}, (_, n) => [
            String(n + 1),
            `Versão ${n + 1}${n + 1 === doc.version ? ', atual' : ''}`,
          ])}
          onChange={value => setVersion(Number(value))}
        />
      )}
      <ul className="mural-pages">
        {shown.map(page => (
          <li key={page.id}>
            <span className="mural-file-thumb">
              {page.asset_id ? <Picture page={asPage(page)} width={120} alt="" /> : <i>{page.body.slice(0, 120)}</i>}
            </span>
            <span>
              <small>{pageTitle(page)}</small>
              <button className="mural-button" onClick={() => setCropping(page)}>
                Recortar ou cobrir
              </button>
            </span>
            <button
              className="mural-icon"
              aria-label={`Apagar ${pageTitle(page)}`}
              onClick={() =>
                client
                  .rpc('case_delete_page', {p_page: page.id})
                  .then(check)
                  .then(() => {
                    sweepImages(client)
                    return read()
                  })
                  .catch(fail)
              }
            >
              <Trash2 aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {pages && !shown.length && <p className="mural-small">Sem páginas. Escreva um texto ou acrescente um arquivo.</p>}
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
      </div>
      {busy && <p role="status">{busy}</p>}
      {writing && (
        <form
          className="mural-write"
          onSubmit={event => {
            event.preventDefault()
            add([writing]).then(() => setWriting(null), fail)
          }}
        >
          <textarea
            autoFocus
            rows={9}
            maxLength={60000}
            value={writing.body}
            aria-label="Texto da página"
            placeholder="Transcrição, carta, relatório…"
            onChange={event => setWriting({...writing, body: event.target.value})}
          />
          <Check
            label="É o verso da página anterior"
            checked={writing.side === 'back'}
            onChange={back => setWriting({...writing, side: back ? 'back' : 'front'})}
          />
          <div className="mural-row">
            <button className="mural-button is-kraft" disabled={!writing.body.trim()}>
              Guardar página
            </button>
            <button type="button" className="mural-button" onClick={() => setWriting(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      <details>
        <summary>Organização e notas do mestre</summary>
        <Choice
          label="Pasta"
          value={doc.folder_id ?? ''}
          options={[['', 'Sem pasta'], ...folders.map(f => [f.id, f.name])]}
          onChange={id => save({folder_id: id || null})}
        />
        <Field label="Local" value={doc.location} limit={120} onSave={location => save({location})} />
        <Field
          label="Personagens, separados por vírgula"
          value={doc.characters.join(', ')}
          limit={1000}
          onSave={text => save({characters: list(text)})}
        />
        <Field label="Sessão" value={doc.session_label} limit={80} onSave={session_label => save({session_label})} />
        <Field label="Categoria" value={doc.category} limit={80} onSave={category => save({category})} />
        <Field
          label="Etiquetas, separadas por vírgula"
          value={doc.tags.join(', ')}
          limit={1000}
          onSave={text => save({tags: list(text)})}
        />
        <Field
          label="Resumo para você"
          value={doc.summary}
          multiline
          limit={4000}
          onSave={summary => save({summary})}
        />
        <Field
          label="Nota secreta"
          value={doc.master_note}
          multiline
          limit={10000}
          onSave={master_note => save({master_note})}
        />
      </details>
      <Sent doc={doc} />
      {live.length > 0 && ui.pinDelivery && (
        <button
          className="mural-button"
          onClick={() => {
            if (ui.pinDelivery(live[0].id)) store.notify('Outro cartão da mesma pista foi para o mural.')
          }}
        >
          <Pin aria-hidden="true" /> Pôr outro cartão no mural
        </button>
      )}
      {pages && <Deliver key={`${version}:${shown.length}`} doc={doc} pages={shown} />}
      <div className="mural-row mural-doc-end">
        <button
          className="mural-button"
          onClick={() => save({status: doc.status === 'archived' ? 'active' : 'archived'})}
        >
          {doc.status === 'archived' ? 'Restaurar' : 'Arquivar'}
        </button>
        {deleting ? (
          <>
            <button className="mural-button is-danger" disabled={live.length > 0} onClick={remove}>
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
          {live.length
            ? 'Este documento ainda está aberto para jogadores. Revogue as entregas antes de apagar.'
            : 'Apagar leva junto todas as páginas e versões, sem volta.'}
        </p>
      )}
      {cropping && (
        <Cropper
          page={cropping}
          onClose={() => setCropping(null)}
          onSave={async made => {
            await add([made])
            setCropping(null)
          }}
        />
      )}
    </section>
  )
}
