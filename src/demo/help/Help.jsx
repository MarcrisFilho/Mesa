import {useEffect, useMemo, useRef, useState} from 'react'
import {Crosshair, List, Search, X} from 'lucide-react'
import {Modal} from '../../components/UI.jsx'
import {useDemo} from '../context.js'
import {currentStep} from '../guide/engine.js'
import {CONTROLS, INTERACTIVE, describe, findControl, unavailableText} from './catalog.js'

const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// Controle tocado, inclusive um botão desligado, que não recebe eventos.
function controlAt(event) {
  const {target, clientX, clientY} = event
  if (!(target instanceof Element)) return null
  const off = [...target.querySelectorAll(':disabled')].filter(element => {
    const box = element.getBoundingClientRect()
    return clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom
  })
  return off.at(-1) ?? target.closest(INTERACTIVE)
}

// "O que faz?": com a ajuda ligada, o primeiro clique, toque ou Enter explica o controle sem
// executar. Controles só explicativos (arquivos, exclusões, links de fora) passam sempre por aqui.
export default function HelpLayer({module, armed, onArm, onClose}) {
  const {guide, perform, case: state} = useDemo()
  const [shown, setShown] = useState(null),
    [listing, setListing] = useState(false)
  const held = useRef(false)
  const live = useRef({})
  useEffect(() => {
    live.current = {armed, module}
  })
  const open = armed || shown || listing
  const touring = Boolean(currentStep(guide)) && !guide.finished
  // A ajuda segura a etapa em andamento e a solta ao fechar.
  useEffect(() => {
    if (open && touring && !guide.paused && !held.current) {
      held.current = true
      void perform('guide.pause')
    } else if (!open && held.current) {
      held.current = false
      if (guide.paused) void perform('guide.resume')
    }
  }, [open, touring, guide.paused, perform])

  useEffect(() => {
    const explain = element => {
      setShown({...describe(element), element, off: Boolean(element.disabled)})
      onArm(false)
    }
    const outside = target => !(target instanceof Element) || target.closest('[data-demo-help]')
    const stop = event => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const pointer = event => {
      if (outside(event.target)) return
      if (live.current.armed) {
        // Deixa rolar com o dedo: só o clique é explicado.
        if (event.type !== 'click') return event.stopImmediatePropagation()
        stop(event)
        const element = controlAt(event)
        if (element) explain(element)
        return
      }
      if (event.type !== 'click' || !event.isTrusted) return
      const element = event.target.closest(INTERACTIVE)
      const control = element && findControl(element)
      if (control?.mode === 'explain') {
        stop(event)
        explain(element)
      }
    }
    const key = event => {
      if (!live.current.armed || outside(event.target)) return
      if (event.key === 'Escape') {
        stop(event)
        onClose()
      } else if (['Enter', ' '].includes(event.key)) {
        const element = event.target.closest?.(INTERACTIVE)
        if (!element) return
        stop(event)
        explain(element)
      }
    }
    const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']
    for (const type of types) window.addEventListener(type, pointer, true)
    window.addEventListener('keydown', key, true)
    return () => {
      for (const type of types) window.removeEventListener(type, pointer, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [onArm, onClose])
  useEffect(() => {
    document.documentElement.classList.toggle('demo-help-armed', armed)
    return () => document.documentElement.classList.remove('demo-help-armed')
  }, [armed])

  const close = () => {
    const back = shown?.element
    setShown(null)
    onClose()
    if (back?.isConnected) back.focus?.({preventScroll: true})
  }
  const tryIt = () => {
    const {element} = shown
    setShown(null)
    onClose()
    // Depois que o diálogo fecha e a etapa volta a valer.
    setTimeout(() => {
      element.focus?.({preventScroll: true})
      element.click()
    }, 80)
  }
  const locate = control => {
    setListing(false)
    onClose()
    const element = control.find()
    element?.scrollIntoView({block: 'center', inline: 'center'})
    element?.focus?.({preventScroll: true})
    element?.classList.add('demo-located')
    setTimeout(() => element?.classList.remove('demo-located'), 2600)
  }
  return (
    <>
      {armed && (
        <div className="demo-help-strip" role="status" data-demo-help>
          <p>Escolha um controle. Ele será explicado sem ser usado.</p>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setListing(true)
              onArm(false)
            }}
          >
            <List size={16} aria-hidden="true" /> Ver a lista
          </button>
          <button type="button" className="demo-icon-button" aria-label="Desligar a ajuda" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {shown && (
        <Modal onClose={close} ariaLabel={'O que faz: ' + shown.label} className="demo-dialog">
          <div className="demo-explain" data-demo-help>
            <p className="demo-kicker">O que faz?</p>
            <h2>{shown.label}</h2>
            <p>{shown.does}</p>
            <dl>
              {shown.effect && (
                <>
                  <dt>Efeito</dt>
                  <dd>{shown.effect}</dd>
                </>
              )}
              {shown.needs && (
                <>
                  <dt>Quando funciona</dt>
                  <dd>{shown.needs}</dd>
                </>
              )}
              {shown.keys && (
                <>
                  <dt>Pelo teclado</dt>
                  <dd>{shown.keys}</dd>
                </>
              )}
            </dl>
            {shown.off && <p className="demo-hint">Este controle está desligado agora.</p>}
            {shown.mode === 'explain' && <p className="demo-hint">Nesta demo ele é só explicado, não executado.</p>}
            <div className="btn-row">
              {shown.mode === 'do' && !shown.off && (
                <button type="button" className="btn btn-accent" onClick={tryIt}>
                  Experimentar
                </button>
              )}
              <button type="button" className="btn btn-outline" onClick={close}>
                Fechar
              </button>
            </div>
          </div>
        </Modal>
      )}
      {listing && (
        <ControlList
          module={module}
          state={state}
          onLocate={locate}
          onClose={() => {
            setListing(false)
            onClose()
          }}
        />
      )}
    </>
  )
}

const ROLE = {player: 'Jogador', master: 'Mestre', any: 'Jogador e mestre'}
const MODULE = {ficha: 'Ficha', tabletop: 'Tabletop', mural: 'Mural', guia: 'Guia da demo'}

function ControlList({module, state, onLocate, onClose}) {
  const [text, setText] = useState(''),
    [area, setArea] = useState(module)
  const found = useMemo(() => {
    const words = fold(text).split(/\s+/).filter(Boolean)
    return CONTROLS.filter(
      control =>
        (area === 'todas' || control.module === area) &&
        words.every(word => fold([control.label, control.does, control.effect].join(' ')).includes(word))
    )
  }, [text, area])
  return (
    <Modal onClose={onClose} ariaLabel="Lista de controles" className="demo-dialog">
      <div className="demo-list" data-demo-help>
        <h2>O que cada controle faz</h2>
        <div className="demo-list-filter">
          <label>
            <Search size={16} aria-hidden="true" />
            <span className="visually-hidden">Buscar controle</span>
            <input
              type="search"
              className="form-control"
              placeholder="Buscar, por exemplo: zoom"
              value={text}
              onChange={event => setText(event.target.value)}
            />
          </label>
          <label>
            <span className="visually-hidden">Área</span>
            <select className="form-select" value={area} onChange={event => setArea(event.target.value)}>
              <option value="todas">Todas as áreas</option>
              {Object.entries(MODULE).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p role="status">{found.length === 1 ? '1 controle' : `${found.length} controles`}</p>
        <ul>
          {found.map(control => {
            const element = control.find()
            return (
              <li key={control.id}>
                <h3>{control.label}</h3>
                <p className="demo-meta">
                  {MODULE[control.module]} · {ROLE[control.role]}
                  {control.mode === 'explain' ? ' · só explicação' : ''}
                </p>
                <p>
                  {control.does} {control.effect}
                </p>
                {control.keys && <p className="demo-meta">Teclado: {control.keys}</p>}
                {element ? (
                  <button type="button" className="btn btn-outline" onClick={() => onLocate(control)}>
                    <Crosshair size={15} aria-hidden="true" /> Localizar
                  </button>
                ) : (
                  <p className="demo-meta">{unavailableText(control, state, module)}</p>
                )}
              </li>
            )
          })}
        </ul>
        <button type="button" className="btn btn-outline" onClick={onClose}>
          Fechar lista
        </button>
      </div>
    </Modal>
  )
}
