import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {useReactFlow, useViewportStore} from '@xyflow/react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  BookOpen,
  Copy,
  Group,
  Info,
  Lock,
  Spline,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react'
import {bounds} from '../domain/mural-geometry.js'
import {canEdit} from '../domain/mural-state.js'
import {useMural, useMuralContext} from './context.js'
import {FORMATTED} from './looks.js'
import {TextFormat} from './TextFormat.jsx'

const ARRANGE = [
  ['left', AlignStartVertical, 'Alinhar à esquerda'],
  ['center', AlignCenterVertical, 'Alinhar no centro'],
  ['right', AlignEndVertical, 'Alinhar à direita'],
  ['top', AlignStartHorizontal, 'Alinhar no topo'],
  ['middle', AlignCenterHorizontal, 'Alinhar no meio'],
  ['bottom', AlignEndHorizontal, 'Alinhar embaixo'],
  ['x', AlignHorizontalDistributeCenter, 'Distribuir na horizontal'],
  ['y', AlignVerticalDistributeCenter, 'Distribuir na vertical'],
]

// Ações que fazem sentido para a seleção atual, na barra e no menu de contexto.
function useSelectionActions() {
  const {ui} = useMuralContext()
  return useMural(s => {
    const items = [...ui.selection].map(id => s.items.get(id)).filter(Boolean)
    const all = action => items.length > 0 && items.every(item => canEdit(s, item, action))
    return {
      count: items.length,
      only: items.length === 1 ? items[0] : null,
      move: items.some(item => canEdit(s, item, 'move')),
      remove: items.some(item => canEdit(s, item, 'delete')),
      edit: items.length === 1 && canEdit(s, items[0], 'edit'),
      lock: all('lock'),
      locked: items.length > 0 && items.every(item => item.lock),
      grouped: items.some(item => item.group),
      create: s.role === 'master' || Boolean(s.rights.create),
      link: s.role === 'master' || Boolean(s.rights.link),
      master: s.role === 'master',
      viewing: Boolean(s.viewing),
    }
  })
}
const toggleLock = (ui, can) => ui.patch(ui.selection, {lock: can.locked ? 0 : can.master ? 2 : 1})

export function SelectionBar() {
  const {ui} = useMuralContext()
  const can = useSelectionActions()
  const flow = useReactFlow()
  const items = useMural(s => s.items)
  const [arrange, setArrange] = useState(false)
  useViewportStore(s => s.transform.join())
  const words = can.only && can.edit && FORMATTED.has(can.only.kind) && !can.only.data.folded
  // Escrevendo: só a formatação fica à vista, para não cobrir o texto com o resto.
  const typing = Boolean(ui.editing)
  if (!can.count || ui.tool.name !== 'select' || (typing && !(words && ui.editing === can.only.id))) return null
  const box = bounds([...ui.selection].map(id => items.get(id)).filter(Boolean))
  if (!box) return null
  const a = flow.flowToScreenPosition({x: box.x + box.w / 2, y: box.y}),
    b = flow.flowToScreenPosition({x: box.x, y: box.y + box.h})
  // Acima da seleção; sem espaço, embaixo; fora da tela, some.
  const above = a.y - 78 > 64,
    y = above ? a.y - 78 : b.y + 18
  if (b.y < 56 || a.y > window.innerHeight || a.x < 0 || a.x > window.innerWidth) return null
  const button = (label, Icon, onClick, props = {}) => (
    <button key={label} aria-label={label} title={label} onClick={onClick} {...props}>
      <Icon aria-hidden="true" />
    </button>
  )
  const place = {left: Math.min(window.innerWidth - 230, Math.max(230, a.x)), top: Math.min(window.innerHeight - 70, y)}
  if (typing)
    return (
      <div className="mural-bar is-format" role="toolbar" aria-label="Formatar texto" style={place}>
        <TextFormat item={can.only} />
      </div>
    )
  return (
    <div className="mural-bar" role="toolbar" aria-label="Ações da seleção" style={place}>
      {can.only?.delivery && button('Abrir no leitor (Enter)', BookOpen, () => ui.openItem(can.only.id))}
      {can.only?.data.folded && button('Abrir o caderno (Enter)', BookOpen, () => ui.openItem(can.only.id))}
      {can.only && button('Detalhes', Info, () => ui.showDetails())}
      {can.link &&
        (can.count === 1
          ? button('Puxar um fio daqui', Spline, () => ui.setTool('thread', {from: {id: can.only.id, at: undefined}}))
          : button('Ligar a primeira às demais', Spline, () => ui.connectMany(ui.selection)))}
      {can.create && button('Duplicar (Ctrl+D)', Copy, () => ui.duplicate(ui.selection))}
      {can.count > 1 && can.move && (
        <>
          {button('Alinhar e distribuir', AlignCenterVertical, () => setArrange(!arrange), {'aria-expanded': arrange})}
          {can.grouped
            ? button('Desagrupar (Ctrl+Shift+G)', Ungroup, () => ui.ungroup(ui.selection))
            : button('Agrupar (Ctrl+G)', Group, () => ui.group(ui.selection))}
        </>
      )}
      {can.lock && button(can.locked ? 'Destravar' : 'Travar', can.locked ? Unlock : Lock, () => toggleLock(ui, can))}
      {can.remove &&
        button('Retirar do mural (Delete)', Trash2, () => ui.remove(ui.selection), {className: 'is-danger'})}
      {words && <TextFormat item={can.only} className={'mural-bar-more mural-format' + (above ? ' is-up' : '')} />}
      {arrange && can.count > 1 && (
        <div className="mural-bar-more">
          {ARRANGE.filter(([mode]) => can.count > 2 || (mode !== 'x' && mode !== 'y')).map(([mode, Icon, label]) =>
            button(label, Icon, () => ui.arrange(ui.selection, mode))
          )}
        </div>
      )}
    </div>
  )
}

export function ItemMenu({menu, onClose}) {
  const {store, ui} = useMuralContext()
  const can = useSelectionActions()
  const ref = useRef(null)
  const [at, setAt] = useState({left: menu.x, top: menu.y})
  useLayoutEffect(() => {
    const box = ref.current.getBoundingClientRect()
    setAt({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8)),
    })
    const before = document.activeElement
    ref.current.querySelector('button')?.focus()
    return () => before?.isConnected && before.focus?.({preventScroll: true})
  }, [menu])
  useEffect(() => {
    const away = event => ref.current && !ref.current.contains(event.target) && onClose()
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('wheel', onClose, {passive: true})
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('wheel', onClose)
    }
  }, [onClose])

  let entries
  if (menu.link)
    entries = [
      ['Detalhes do fio', () => ui.showDetails()],
      [
        'Ver as duas pontas',
        () => {
          const row = store.getState().links.get(menu.link)
          if (row) ui.locate([row.from, row.to])
        },
      ],
      can.link && ['Remover fio', () => ui.removeLink(menu.link), 'Del'],
    ]
  else if (can.count)
    entries = [
      can.only && ['Abrir', () => ui.openItem(can.only.id), 'Enter'],
      can.only && ['Detalhes', () => ui.showDetails()],
      can.only && ['Comentar', () => ui.showDetails('comments'), 'C'],
      can.only && can.link && ['Puxar um fio', () => ui.setTool('thread', {from: {id: can.only.id}}), 'L'],
      can.count > 1 && can.link && ['Ligar a primeira às demais', () => ui.connectMany(ui.selection)],
      can.create && ['Duplicar', () => ui.duplicate(ui.selection), 'Ctrl+D'],
      can.count > 1 && can.move && ['Agrupar', () => ui.group(ui.selection), 'Ctrl+G'],
      can.grouped && can.move && ['Desagrupar', () => ui.ungroup(ui.selection), 'Ctrl+Shift+G'],
      can.move && ['Trazer para a frente', () => ui.layer(ui.selection, 'front'), ']'],
      can.move && ['Mandar para trás', () => ui.layer(ui.selection, 'back'), '['],
      can.lock && [can.locked ? 'Destravar' : 'Travar', () => toggleLock(ui, can)],
      ['Centralizar', () => ui.locate([...ui.selection], {mark: false})],
      can.remove && ['Retirar do mural', () => ui.remove(ui.selection), 'Del'],
    ]
  else {
    const place = name => () => {
      ui.setTool(name)
      requestAnimationFrame(() => ui.placeAt(menu.point))
    }
    entries = [
      can.create && ['Nova nota aqui', place('note'), 'N'],
      can.create && ['Caderno aqui', place('notebook'), 'B'],
      can.create && ['Pergunta aqui', place('question'), 'Q'],
      can.create && ['Hipótese aqui', place('hypothesis'), 'H'],
      can.create && ['Texto aqui', place('text'), 'T'],
      !can.viewing && ['Sinalizar este ponto', () => ui.ping(menu.point), 'P'],
      ['Mostrar o mural inteiro', ui.fitAll, '0'],
    ]
  }
  const move = event => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    event.stopPropagation()
    const all = [...ref.current.querySelectorAll('button')],
      n = all.indexOf(document.activeElement)
    all[(n + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
  }
  return (
    <div ref={ref} className="mural-menu" role="menu" style={at} onKeyDown={move}>
      {entries.filter(Boolean).map(([label, run, hint]) => (
        <button
          key={label}
          role="menuitem"
          onClick={() => {
            onClose()
            run()
          }}
        >
          {label}
          {hint && <kbd>{hint}</kbd>}
        </button>
      ))}
    </div>
  )
}
