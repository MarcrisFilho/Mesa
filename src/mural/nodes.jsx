import {memo, useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {AudioLines, Lock, MessageSquare, Video} from 'lucide-react'
import {KIND_LABEL, itemTitle} from '../domain/mural-state.js'
import {strokePath} from '../domain/mural-geometry.js'
import {HYPOTHESIS_STATES, INK, SYMBOLS, evidenceLook, textLook} from './looks.js'
import {memberColor, memberName, useMural, useMuralContext} from './context.js'
import {usePageImage} from './images.js'

export function Picture({page, width, alt, rect, height}) {
  const {images, detail} = useMuralContext()
  const pixels = Math.max(width, height ?? 0) * detail * (globalThis.devicePixelRatio || 1)
  const src = usePageImage(images, page, rect ? pixels / Math.max(0.12, Math.min(rect[2], rect[3]) * 1.4) : pixels)
  if (!src) return <span className="mural-undeveloped" aria-hidden="true" />
  if (!rect) return <img src={src} alt={alt} draggable="false" decoding="async" />
  const [x, y, w, h] = rect
  return (
    <span className="mural-crop-window">
      <img
        src={src}
        alt={alt}
        draggable="false"
        decoding="async"
        style={{width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%`}}
      />
    </span>
  )
}

function Access({delivery}) {
  const members = useMural(s => s.members),
    info = delivery?.master
  if (!info) return delivery?.reserved ? <span className="mural-access">Reservada</span> : null
  if (info.revoked) return <span className="mural-access is-off">Revogada</span>
  if (info.audience === 'all') return null
  return (
    <span className="mural-access is-some">
      {info.readers.length ? info.readers.map(id => memberName(members, id).split(' ')[0]).join(', ') : 'Só você'}
    </span>
  )
}

// Rosto do cartão. A conferência de entrega do mestre usa este mesmo componente, com os
// mesmos campos que o jogador recebe.
export function EvidenceFace({delivery, page, w, h, title}) {
  const look = evidenceLook(delivery.kind),
    stack = delivery.pages.length,
    text = page && !page.asset
  return (
    <div className={`mural-evidence is-${text ? 'typed' : look}${stack > 1 ? ' has-more' : ''}`}>
      {look === 'photo' && !text && <i className="mural-tape" aria-hidden="true" />}
      {(look !== 'photo' || text) && stack > 1 && <i className="mural-clip" aria-hidden="true" />}
      {text ? (
        <div className="mural-typed">
          <b>{delivery.title}</b>
          <p>{page.excerpt || delivery.description}</p>
        </div>
      ) : (
        <div className="mural-image">
          <Picture page={page} width={w} height={h} alt="" />
          {delivery.kind === 'audio' && <AudioLines aria-hidden="true" />}
          {delivery.kind === 'video' && <Video aria-hidden="true" />}
        </div>
      )}
      {!text && <div className="mural-caption">{title || delivery.title}</div>}
      {page?.side === 'back' && <span className="mural-side">Verso</span>}
      {stack > 1 && <span className="mural-count">{stack} páginas</span>}
    </div>
  )
}
function Evidence({item}) {
  const delivery = useMural(s => s.deliveries.get(item.delivery))
  if (!delivery) return null
  const page = delivery.pages.find(p => p.id === item.page) ?? delivery.pages[0]
  return (
    <>
      <EvidenceFace delivery={delivery} page={page} w={item.w} h={item.h} title={item.data.title} />
      <Access delivery={delivery} />
    </>
  )
}

function Crop({item}) {
  const delivery = useMural(s => s.deliveries.get(item.delivery))
  const page = delivery?.pages.find(p => p.id === item.page)
  if (!delivery) return null
  return (
    <div className="mural-crop">
      <div className="mural-image">
        {page?.asset ? (
          <Picture page={page} rect={item.data.rect ?? [0, 0, 1, 1]} width={item.w} height={item.h} alt="" />
        ) : (
          <p className="mural-quote">{item.data.quote || 'Trecho'}</p>
        )}
      </div>
      <div className="mural-crop-source">
        {item.data.title ? <b>{item.data.title}</b> : null}
        {delivery.title}
        {delivery.pages.length > 1 && page ? `, pág. ${delivery.pages.indexOf(page) + 1}` : ''}
      </div>
    </div>
  )
}

// Edição no próprio papel. Grava ao sair ou com Ctrl+Enter; Esc desiste.
function EditableText({item, placeholder, className = '', limit = 6000}) {
  const {store, ui} = useMuralContext()
  const editing = ui.editing === item.id
  const [draft, setDraft] = useState('')
  const field = useRef(null),
    open = useRef(false)
  const text = item.data.text ?? ''
  const style = textLook(item.data, item.kind)
  useEffect(() => {
    if (editing && !open.current) {
      open.current = true
      setDraft(text)
      requestAnimationFrame(() => {
        field.current?.focus()
        field.current?.select()
      })
    }
    if (!editing) open.current = false
  }, [editing, text])
  if (!editing)
    return (
      <p className={'mural-text ' + className} style={style}>
        {text || <em>{placeholder}</em>}
      </p>
    )
  const finish = save => {
    if (!open.current) return
    open.current = false
    ui.setEditing(null)
    if (save) void store.commit([store.set_('item', item.id, {data: {text: draft.trim() || null}})])
  }
  return (
    <textarea
      ref={field}
      className={'mural-text nodrag nowheel nopan ' + className}
      style={style}
      value={draft}
      maxLength={limit}
      placeholder={placeholder}
      aria-label={KIND_LABEL[item.kind]}
      onChange={event => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') finish(false)
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) finish(true)
      }}
    />
  )
}

function Signature({item}) {
  const members = useMural(s => s.members)
  return <span className="mural-signature">{memberName(members, item.author).split(' ')[0]}</span>
}

// Caderno fechado: só a etiqueta aparece. O texto mora dentro, em Notebook.jsx.
function Notebook({item}) {
  return (
    <div className={`mural-book is-${item.data.color ?? 'kraft'}`}>
      <span className="mural-book-label">{item.data.title || 'Sem título'}</span>
      <Signature item={item} />
    </div>
  )
}

function Shape({item}) {
  const {shape = 'rect', color = 'red', width = 4, dir = [0, 0, 1, 1]} = item.data
  const ink = INK[color] ?? INK.red
  if (SYMBOLS[shape]) {
    const Icon = SYMBOLS[shape][0]
    return (
      <span className="mural-symbol" style={{color: ink}}>
        <Icon strokeWidth={1.6} aria-hidden="true" />
      </span>
    )
  }
  const {w, h} = item,
    pad = width / 2 + 2
  const common = {fill: 'none', stroke: ink, strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round'}
  let body
  if (shape === 'circle')
    body = (
      <ellipse
        cx={w / 2}
        cy={h / 2}
        rx={w / 2 - pad}
        ry={h / 2 - pad}
        transform={`rotate(-2 ${w / 2} ${h / 2})`}
        {...common}
      />
    )
  else if (shape === 'arrow') {
    const [x1, y1, x2, y2] = [dir[0] * w, dir[1] * h, dir[2] * w, dir[3] * h]
    const a = Math.atan2(y2 - y1, x2 - x1),
      head = 10 + width * 3
    const wing = turn => `${x2 - head * Math.cos(a + turn)} ${y2 - head * Math.sin(a + turn)}`
    body = <path d={`M${x1} ${y1}L${x2} ${y2}M${wing(0.5)}L${x2} ${y2}L${wing(-0.5)}`} {...common} />
  } else
    body = (
      <rect x={pad} y={pad} width={Math.max(1, w - pad * 2)} height={Math.max(1, h - pad * 2)} rx="2" {...common} />
    )
  return (
    <svg className="mural-chalk" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {body}
    </svg>
  )
}
function Stroke({item}) {
  const {points = [], color = 'red', width = 4, marker} = item.data
  return (
    <svg
      className={'mural-chalk' + (marker ? ' is-marker' : '')}
      width={item.w}
      height={item.h}
      viewBox={`0 0 ${item.w} ${item.h}`}
      aria-hidden="true"
    >
      <path
        d={strokePath(points, item.w, item.h)}
        fill="none"
        stroke={INK[color] ?? INK.red}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function ItemBody({item}) {
  switch (item.kind) {
    case 'evidence':
      return <Evidence item={item} />
    case 'crop':
      return <Crop item={item} />
    case 'note':
      if (item.data.folded) return <Notebook item={item} />
      return (
        <div className={`mural-note is-${item.data.color ?? 'kraft'}`}>
          <EditableText item={item} placeholder="Escreva a nota" className={item.data.typed ? 'is-typed' : ''} />
          <Signature item={item} />
        </div>
      )
    case 'question':
      return (
        <div className="mural-question">
          <span aria-hidden="true">?</span>
          <EditableText item={item} placeholder="O que falta saber?" />
          <Signature item={item} />
        </div>
      )
    case 'hypothesis':
      return (
        <div className={`mural-hypothesis is-${item.data.state ?? 'open'}`}>
          <header>
            <b>Hipótese</b>
            <span>{HYPOTHESIS_STATES[item.data.state] ?? HYPOTHESIS_STATES.open}</span>
          </header>
          <EditableText item={item} placeholder="E se…" />
          <Signature item={item} />
        </div>
      )
    case 'text':
      return (
        <div
          className={'mural-free' + (item.data.chalk ? ' is-chalk' : '')}
          style={{color: INK[item.data.color] ?? INK.paper, fontSize: item.data.size ?? 30}}
        >
          <EditableText item={item} placeholder={item.data.chalk ? 'Escreva com giz' : 'Texto'} limit={600} />
        </div>
      )
    case 'region':
      return (
        <div className="mural-region" style={{'--ink': INK[item.data.color] ?? INK.kraft}}>
          <div className="mural-region-title">
            <EditableText item={item} placeholder="Nome da região" limit={80} />
          </div>
        </div>
      )
    case 'timeline':
      return (
        <div className="mural-timeline">
          <b>{item.data.title || 'Linha do tempo'}</b>
          <ol>
            {(item.data.events ?? []).map((event, n) => (
              <li key={n}>
                <span>{event.when}</span>
                <p>{event.text}</p>
              </li>
            ))}
          </ol>
          {!item.data.events?.length && <em>Acrescente acontecimentos no painel ao lado.</em>}
        </div>
      )
    case 'shape':
      return <Shape item={item} />
    case 'stroke':
      return <Stroke item={item} />
    default:
      return null
  }
}

// Mural cheio visto de longe: um papel de 30 px não precisa de fita, sombra nem letra.
function Lite({item}) {
  const {store, images} = useMuralContext()
  const delivery = item.delivery && store.getState().deliveries.get(item.delivery)
  const page = delivery && (delivery.pages.find(p => p.id === item.page) ?? delivery.pages[0])
  const src = useSyncExternalStore(images.subscribe, () =>
    page?.asset ? images.thumbnail(page.preview ?? page.asset) : ''
  )
  return (
    <div className={`mural-lite is-${item.kind}${item.data.folded ? ' is-folded' : ''}`}>
      {src && <img src={src} alt="" draggable="false" decoding="async" />}
    </div>
  )
}
const LOOSE = new Set(['region', 'shape', 'stroke', 'text'])

export const ItemNode = memo(function ItemNode({data, selected}) {
  const {item, deliveryTitle, talk} = data
  const {ui, store, lite} = useMuralContext()
  const remote = useMural(s => s.remote?.has(item.id) && s.members)
  const label = `${item.data.folded ? 'Caderno' : KIND_LABEL[item.kind]}: ${deliveryTitle || itemTitle(item, store.getState().deliveries)}`
  return (
    <div
      className={`mural-item is-${item.kind}${selected ? ' is-selected' : ''}${item.private ? ' is-private' : ''}`}
      style={{
        transform: item.rot || data.rot ? `rotate(${data.rot ?? item.rot}deg)` : undefined,
        '--remote': remote ? memberColor(remote, item.by ?? item.author) : undefined,
      }}
      tabIndex={0}
      role="button"
      aria-label={label + (selected ? ', selecionado' : '')}
      data-item={item.id}
      onFocus={event => {
        if (event.target === event.currentTarget && event.currentTarget.matches(':focus-visible')) ui.focusItem(item.id)
      }}
    >
      {lite && !LOOSE.has(item.kind) ? <Lite item={item} /> : <ItemBody item={item} />}
      {!lite && (item.lock > 0 || item.private || talk > 0) && (
        <span className="mural-badges">
          {item.lock > 0 && <Lock size={13} aria-label={item.lock === 2 ? 'Travado pelo mestre' : 'Travado'} />}
          {item.private && <span title="Só você vê">Pessoal</span>}
          {talk > 0 && (
            <span title={`${talk} comentário(s) em aberto`}>
              <MessageSquare size={12} aria-hidden="true" /> {talk}
            </span>
          )}
        </span>
      )}
    </div>
  )
})
