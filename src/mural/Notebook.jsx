import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {X} from 'lucide-react'
import {canEdit} from '../domain/mural-state.js'
import {Dialog} from './Dialog.jsx'
import {memberName, useMural, useMuralContext} from './context.js'
import {textLook} from './looks.js'
import {TextFormat} from './TextFormat.jsx'

const EASE = 'cubic-bezier(.2,.8,.25,1)'

// O caderno aberto. Sai do lugar dele no pano, cresce e a capa vira; ao fechar, faz o caminho de volta.
export default function Notebook({id, onClose}) {
  const {store, prefs} = useMuralContext()
  const {item, members, edit} = useMural(s => {
    const row = s.items.get(id)
    return {item: row, members: s.members, edit: Boolean(row) && !s.viewing && canEdit(s, row, 'edit')}
  })
  const saved = {title: item?.data.title ?? '', text: item?.data.text ?? ''}
  const [draft, setDraft] = useState({})
  const pending = useRef(draft)
  pending.current = draft
  const box = useRef(null),
    cover = useRef(null),
    leaving = useRef(false),
    done = useRef(onClose)
  done.current = onClose

  const save = useCallback(() => {
    const now = store.getState().items.get(id)?.data
    const {title, text} = pending.current
    const data = {}
    if (title !== undefined && title.trim() !== (now?.title ?? '')) data.title = title.trim()
    if (text !== undefined && text !== (now?.text ?? '')) data.text = text
    if (now && Object.keys(data).length) void store.commit([store.set_('item', id, {data})])
    setDraft({})
  }, [store, id])
  // Fechar a janela do mural com o caderno aberto também guarda.
  useEffect(() => () => save(), [save])

  const play = useCallback(
    back => {
      const card = document.querySelector(`[data-item="${id}"]`)?.getBoundingClientRect(),
        page = box.current?.getBoundingClientRect()
      if (!prefs.animations || matchMedia('(prefers-reduced-motion: reduce)').matches || !page?.width) return null
      const from = card?.width
        ? `translate(${card.left - page.left}px, ${card.top - page.top}px) scale(${card.width / page.width}, ${card.height / page.height})`
        : 'translateY(40px) scale(.9)'
      const direction = back ? 'reverse' : 'normal'
      cover.current.animate(
        [
          {visibility: 'visible', transform: 'rotateY(0)', opacity: 1},
          {visibility: 'visible', transform: 'rotateY(0)', opacity: 1, offset: 0.35, easing: 'ease-in-out'},
          {visibility: 'visible', transform: 'rotateY(-105deg)', opacity: 1, offset: 0.9},
          {visibility: 'visible', transform: 'rotateY(-125deg)', opacity: 0},
        ],
        {duration: back ? 420 : 760, direction, fill: back ? 'forwards' : 'none'}
      )
      return box.current.animate([{transform: from}, {transform: 'none', offset: 0.6}, {transform: 'none'}], {
        duration: back ? 420 : 760,
        easing: EASE,
        direction,
        fill: back ? 'forwards' : 'none',
      })
    },
    [id, prefs.animations]
  )
  useLayoutEffect(() => void play(false), [play])

  const close = () => {
    if (leaving.current) return
    leaving.current = true
    save()
    const exit = play(true)
    if (!exit) return done.current()
    // Aba em segundo plano congela animações: o relógio garante que o caderno fecha.
    const end = () => done.current()
    exit.finished.then(end, end)
    setTimeout(end, 700)
  }
  const gone = !item
  useEffect(() => {
    if (gone) done.current()
  }, [gone])
  if (gone) return null

  const title = draft.title ?? saved.title,
    text = draft.text ?? saved.text
  return (
    <Dialog title={`Caderno: ${title || 'Sem título'}`} className="mural-notebook" bare onClose={close}>
      <div ref={box} className={`mural-notebook-book is-${item.data.color ?? 'kraft'}`}>
        <div className="mural-notebook-page">
          <header>
            <input
              className="mural-notebook-title"
              aria-label="Título do caderno"
              placeholder="Título"
              maxLength={160}
              value={title}
              readOnly={!edit}
              data-focus={edit && !saved.title ? '' : undefined}
              onChange={event => setDraft(old => ({...old, title: event.target.value}))}
              onBlur={save}
              onKeyDown={event => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                box.current.querySelector('textarea').focus()
              }}
            />
            <button className="mural-icon" aria-label="Fechar o caderno" onClick={close}>
              <X aria-hidden="true" />
            </button>
          </header>
          {edit && <TextFormat item={item} className="mural-format is-notebook" />}
          <textarea
            aria-label="Texto do caderno"
            style={textLook(item.data)}
            placeholder={edit ? 'Escreva aqui. No mural, só o título aparece.' : 'Nada escrito ainda.'}
            maxLength={15000}
            value={text}
            readOnly={!edit}
            data-focus={saved.title ? '' : undefined}
            onChange={event => setDraft(old => ({...old, text: event.target.value}))}
            onBlur={save}
          />
          <footer>
            <span>De {memberName(members, item.author)}</span>
            <span>{edit ? 'Guarda sozinho ao fechar.' : 'Só quem criou ou o mestre pode escrever aqui.'}</span>
          </footer>
        </div>
        <div ref={cover} className="mural-notebook-cover" aria-hidden="true">
          <span>{title || 'Sem título'}</span>
        </div>
      </div>
    </Dialog>
  )
}
