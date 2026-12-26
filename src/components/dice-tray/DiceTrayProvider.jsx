import {lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react'
import {createPortal} from 'react-dom'
import {useLocation} from 'react-router-dom'
import {supabase} from '../../lib/supabase'
import {beforeThrow, createDiceTray} from '../../lib/dice-tray.js'
import {createRollTransport} from '../../lib/roll-transport.js'
import {holdRoll, recordRollInOpenHistories, releaseRoll} from '../../lib/roll-history.js'
import {currentQueryIdentity} from '../../lib/query-cache.js'
import {rollHighlight} from '../../domain/dice/highlight.js'
import {playCelebration} from '../../lib/sounds.js'
import {RollToast} from '../character/RollFeedback.jsx'
import {DiceTrayContext} from './context.js'
import './dice-tray-host.css'

// O painel, a cena e a física só entram no aparelho quando a bandeja abre.
const DiceTray = lazy(() => import('./DiceTray.jsx').catch(() => ({default: TrayUnavailable})))

const sessionStore = () => {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

// Eventos que, vindos da bandeja, não podem chegar ao mapa nem aos atalhos da página.
const PRIVATE_EVENTS = [
  'pointerdown',
  'mousedown',
  'touchstart',
  'click',
  'dblclick',
  'wheel',
  'keydown',
  'keyup',
  'contextmenu',
]

// A ficha flutuante é um <dialog> modal: fora dele nada recebe clique. A camada muda para o que estiver aberto por cima.
const topLayer = () =>
  [...document.querySelectorAll('dialog[open]')].filter(item => item.matches(':modal')).at(-1) ?? document.body

function useTrayHost(active) {
  const [host] = useState(() => {
    const layer = document.createElement('div')
    layer.className = 'dice-tray-host'
    for (const type of PRIVATE_EVENTS) layer.addEventListener(type, event => event.stopPropagation())
    return layer
  })
  useLayoutEffect(() => {
    if (!active) return undefined
    const place = () => {
      const layer = topLayer()
      if (host.parentNode === layer) return
      const focused = host.contains(document.activeElement) ? document.activeElement : null
      layer.append(host)
      focused?.focus({preventScroll: true})
    }
    place()
    const watcher = new MutationObserver(place)
    watcher.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['open']})
    return () => {
      watcher.disconnect()
      host.remove()
    }
  }, [active, host])
  return host
}

export default function DiceTrayProvider({scope, children}) {
  const [toast, setToast] = useState(null)
  const sequence = useRef(0)
  const announce = useCallback(notice => setToast({...notice, sequence: ++sequence.current, shownAt: Date.now()}), [])
  const [tray] = useState(() =>
    createDiceTray({
      scope,
      transport: createRollTransport(supabase),
      hold: holdRoll,
      release: releaseRoll,
      reveal: (roll, {hidden}) => {
        recordRollInOpenHistories(supabase, currentQueryIdentity(), roll)
        if (hidden) announce({roll})
      },
      storage: sessionStore(),
    })
  )
  const state = useSyncExternalStore(tray.subscribe, () => tray.state)
  const open = state.phase !== 'closed' && (!state.hidden || state.waiting)
  const host = useTrayHost(open)

  useEffect(() => {
    tray.mount()
    const online = () => tray.retry()
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('online', online)
      tray.dispose()
    }
  }, [tray])

  // Com a bandeja escondida, quem comemora é o aviso.
  useEffect(() => {
    let before = tray.state.phase
    return tray.subscribe(() => {
      const {phase, hidden, roll, action} = tray.state
      const arrived = phase === 'result' && before !== 'result'
      before = phase
      if (!arrived || hidden) return
      const highlight = rollHighlight(roll.result, action?.critical)
      if (highlight) playCelebration(highlight)
    })
  }, [tray])

  // Mudou de tela: a soma livre que não foi lançada fica para trás.
  const {pathname} = useLocation()
  useEffect(
    () => () => {
      if (tray.state.mode === 'free' && beforeThrow(tray.state.phase)) tray.close()
    },
    [tray, pathname]
  )

  // Recusa com a bandeja fechada: o aviso aparece fora dela.
  const orphan = state.phase === 'closed' ? state.notice : ''
  useEffect(() => {
    if (!orphan) return
    announce({error: orphan})
    tray.dismissNotice()
  }, [tray, orphan, announce])

  return (
    <DiceTrayContext.Provider value={tray}>
      {children}
      {open &&
        createPortal(
          <Suspense fallback={null}>
            <DiceTray tray={tray} host={host} />
          </Suspense>,
          host
        )}
      <RollToast
        key={toast?.sequence}
        notice={toast}
        onDismiss={() => setToast(current => (current?.sequence === toast?.sequence ? null : current))}
      />
    </DiceTrayContext.Provider>
  )
}

// O arquivo da bandeja não chegou (rede ou versão nova no ar). A jogada continua possível.
function TrayUnavailable({tray}) {
  const {phase, action, commandId, uncertain, roll} = useSyncExternalStore(tray.subscribe, () => tray.state)
  const panel = useRef(null)
  useEffect(() => panel.current?.focus(), [])
  useEffect(() => {
    if (phase === 'moving') tray.close()
  }, [tray, phase, commandId])
  const damage = phase === 'result' ? tray.damage() : null
  return (
    <section className="dice-tray-plain" role="dialog" aria-label="Bandeja de dados" tabIndex={-1} ref={panel}>
      <strong>{action?.title}</strong>
      <p role="status">
        {phase === 'sent'
          ? uncertain
            ? 'Sem resposta clara. O mesmo lançamento será confirmado, sem rolar de novo.'
            : 'Aguardando resultado…'
          : phase === 'result'
            ? `Resultado: ${roll.result.total}`
            : 'A bandeja 3D não carregou. Você ainda pode lançar por aqui.'}
      </p>
      <div className="btn-row">
        {damage ? (
          <button type="button" className="btn btn-accent" onClick={tray.prepareDamage}>
            {damage.critical ? 'Rolar dano crítico' : 'Rolar dano'}
          </button>
        ) : (
          <button type="button" className="btn btn-accent" disabled={phase !== 'ready'} onClick={() => tray.throw()}>
            Lançar
          </button>
        )}
        <button type="button" className="btn btn-outline" onClick={() => tray.close()}>
          {phase === 'sent' ? 'Esconder' : phase === 'result' ? 'Concluir' : 'Cancelar'}
        </button>
      </div>
    </section>
  )
}
