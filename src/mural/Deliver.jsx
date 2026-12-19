import {useState} from 'react'
import {DOC_KIND} from '../domain/mural-state.js'
import {bounds, freePlace, round} from '../domain/mural-geometry.js'
import {Check, Choice, Field} from './Fields.jsx'
import {evidenceSize} from './looks.js'
import {EvidenceFace} from './nodes.jsx'
import {memberName, useMural, useMuralContext} from './context.js'

const ORIGIN = {crop: 'recorte', censored: 'com tarja'}
export const pageTitle = page =>
  [page.label || `Página ${page.position}`, page.side === 'back' && 'verso', ORIGIN[page.origin]]
    .filter(Boolean)
    .join(', ')
// Os mesmos campos que o servidor manda ao jogador.
const asSeen = page => ({
  id: page.id,
  side: page.side,
  asset: page.asset_id,
  preview: page.preview_asset_id,
  w: page.width,
  h: page.height,
  excerpt: page.asset_id ? '' : page.body.slice(0, 420),
})

// Centro da câmera quando o mural está aberto; senão, ao lado do que já existe.
function freeSpot(items, size, middle) {
  if (middle) return freePlace(items.values(), size, middle)
  const cards = [...items.values()].filter(item => item.kind === 'evidence'),
    box = bounds(cards)
  return box ? {x: round(box.x + box.w + 60), y: round(box.y + ((cards.length * 47) % 400))} : {x: 0, y: 0}
}

export function Deliver({doc, pages}) {
  const {store, ui} = useMuralContext()
  const {members, items} = useMural(s => ({members: s.members, items: s.items}))
  const players = members.filter(m => !m.master)
  // página -> leva o texto junto?
  const [chosen, setChosen] = useState(() => new Map(pages.slice(0, 1).map(p => [p.id, !p.asset_id])))
  const [title, setTitle] = useState(doc.title)
  const [description, setDescription] = useState('')
  const [audience, setAudience] = useState('some')
  const [readers, setReaders] = useState([])
  const [download, setDownload] = useState(false)
  const [move, setMove] = useState('all')
  const [pin, setPin] = useState(true)
  const [state, setState] = useState({})
  // O id nasce antes do envio: se a rede cair no meio, repetir não revela duas vezes.
  const [id, setId] = useState(() => crypto.randomUUID())
  if (!pages.length) return null

  const picked = pages.filter(p => chosen.has(p.id))
  const preview = {kind: doc.kind, title, description, pages: picked.map(asSeen)}
  const size = evidenceSize(doc.kind, preview.pages[0])
  const who =
    audience === 'all'
      ? `todos (${players.length})`
      : readers.map(reader => memberName(members, reader).split(' ')[0]).join(', ')
  const pick = (page, on) => {
    const next = new Map(chosen)
    if (on) next.set(page.id, !page.asset_id)
    else next.delete(page.id)
    setChosen(next)
  }
  const send = async () => {
    setState({busy: true})
    try {
      const place = {
        id: crypto.randomUUID(),
        ...freeSpot(items, size, ui.middle?.()),
        ...size,
        rot: round((Math.random() - 0.5) * 5),
        z: Math.max(0, ...[...items.values()].map(item => item.z)) + 1,
      }
      await store.rpc('case_deliver', {
        p_document: doc.id,
        p_delivery: id,
        p_spec: {
          title,
          description,
          audience,
          readers: audience === 'some' ? readers : [],
          download,
          ...(move !== 'all' && {movers: move === 'none' ? [] : readers}),
          pages: picked.map(p => ({page: p.id, text: chosen.get(p.id), label: p.label})),
          ...(pin && {place}),
        },
      })
      await store.sync()
      setId(crypto.randomUUID())
      setState({done: `Revelado para ${who}.`})
    } catch (error) {
      setState({error: error.message})
    }
  }
  return (
    <section className="mural-deliver" aria-label="Conferir entrega">
      <h3>Conferir entrega</h3>
      <p className="mural-small">É isto que chega ao jogador. O resto do documento não sai do acervo.</p>
      <div className="mural-deliver-view">
        {picked.length ? (
          <div style={{width: size.w, height: size.h}}>
            <EvidenceFace delivery={preview} page={preview.pages[0]} w={size.w} h={size.h} />
          </div>
        ) : (
          <p>Escolha ao menos uma página.</p>
        )}
      </div>
      <p className="mural-small">
        {DOC_KIND[doc.kind]}. Vai: {picked.map(pageTitle).join('; ') || 'nada'}.{description && ` “${description}”`}
      </p>
      <fieldset>
        <legend>O que vai</legend>
        {pages.map(page => (
          <div key={page.id}>
            <Check label={pageTitle(page)} checked={chosen.has(page.id)} onChange={on => pick(page, on)} />
            {chosen.has(page.id) && page.asset_id && page.body && (
              <Check
                label="Levar também o texto desta página"
                checked={chosen.get(page.id)}
                onChange={value => setChosen(new Map(chosen).set(page.id, value))}
              />
            )}
          </div>
        ))}
      </fieldset>
      <Field label="Título que o jogador vê" value={title} limit={160} onSave={value => value && setTitle(value)} />
      <Field
        label="Descrição que o jogador vê"
        value={description}
        multiline
        rows={2}
        limit={2000}
        onSave={setDescription}
      />
      <fieldset>
        <legend>Quem pode abrir</legend>
        <Check
          label="Todos os jogadores"
          checked={audience === 'all'}
          onChange={value => setAudience(value ? 'all' : 'some')}
        />
        {audience === 'some' && <Readers players={players} value={readers} onChange={setReaders} />}
      </fieldset>
      <Choice
        label="Quem pode mover o cartão"
        value={audience === 'all' && move === 'some' ? 'all' : move}
        options={[
          ['all', 'Quem puder mexer no mural'],
          ...(audience === 'some' ? [['some', 'Só quem recebeu']] : []),
          ['none', 'Só o mestre'],
        ]}
        onChange={setMove}
      />
      <Check label="Fixar no mural ao revelar" checked={pin} onChange={setPin} />
      <Check label="Permitir baixar" checked={download} onChange={setDownload} />
      <button
        className="mural-button is-red is-wide"
        disabled={state.busy || !picked.length || (audience === 'some' && !readers.length)}
        onClick={send}
      >
        {state.busy ? 'Revelando…' : who ? `Revelar para ${who}` : 'Escolha quem recebe'}
      </button>
      <p role="status">{state.error || state.done}</p>
    </section>
  )
}
const Readers = ({players, value, onChange}) =>
  players.map(player => (
    <Check
      key={player.id}
      label={player.name}
      checked={value.includes(player.id)}
      onChange={on => onChange(on ? [...value, player.id] : value.filter(id => id !== player.id))}
    />
  ))

export function Sent({doc}) {
  const {store} = useMuralContext()
  const {deliveries, members} = useMural(s => ({deliveries: s.deliveries, members: s.members}))
  const [open, setOpen] = useState(null)
  const rows = [...deliveries.values()].filter(d => d.master?.document === doc.id)
  if (!rows.length) return null
  const patch = (id, change) =>
    store
      .rpc('case_update_delivery', {p_delivery: id, p_patch: change})
      .then(() => store.sync())
      .catch(error => store.notify(error.message, 'error'))
  return (
    <section className="mural-near">
      <h3>Já entregue</h3>
      {rows.map(d => {
        const {audience, readers, revoked, version} = d.master
        const names = audience === 'all' ? 'todos' : readers.map(id => memberName(members, id)).join(', ') || 'ninguém'
        return (
          <div className={'mural-sent' + (revoked ? ' is-off' : '')} key={d.id}>
            <b>{d.title}</b>
            <small>
              {revoked ? 'Revogada' : `Aberta para ${names}`}, versão {version}, {d.pages.length} pág.
            </small>
            <div className="mural-row">
              <button
                className="mural-button"
                aria-expanded={open === d.id}
                onClick={() => setOpen(open === d.id ? null : d.id)}
              >
                Ajustar
              </button>
              <button
                className={'mural-button' + (revoked ? '' : ' is-danger')}
                onClick={() => patch(d.id, {revoked: !revoked})}
              >
                {revoked ? 'Liberar de novo' : 'Revogar'}
              </button>
            </div>
            {open === d.id && (
              <>
                <Field label="Título" value={d.title} limit={160} onSave={title => title && patch(d.id, {title})} />
                <Field
                  label="Descrição"
                  value={d.description}
                  multiline
                  limit={2000}
                  onSave={description => patch(d.id, {description})}
                />
                <Check
                  label="Todos os jogadores"
                  checked={audience === 'all'}
                  onChange={all => patch(d.id, all ? {audience: 'all'} : {audience: 'some', readers: []})}
                />
                {audience === 'some' && (
                  <Readers
                    players={members.filter(m => !m.master)}
                    value={readers}
                    onChange={next => patch(d.id, {readers: next})}
                  />
                )}
                <Check
                  label="Permitir baixar"
                  checked={Boolean(d.download)}
                  onChange={download => patch(d.id, {download})}
                />
              </>
            )}
          </div>
        )
      })}
    </section>
  )
}
