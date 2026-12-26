import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {Eye, EyeOff, Minus, MonitorUp, Plus, Radio, RotateCcw, Square} from 'lucide-react'
import {
  FULL_MAP,
  HUD_STYLES,
  MAX_TV_ZOOM,
  fillZoom,
  openTv,
  panCamera,
  sameCamera,
  tidyCamera,
  tvPath,
  zoomCamera,
} from '../../lib/presentation.js'
import {errorMessage} from '../../lib/utils.js'
import PublicScreen from './PublicScreen.jsx'
import './presentation-control.css'

const STANDARD = {width: 1280, height: 720}
const clockOf = at => new Date(at).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit', second: '2-digit'})

/** A tela da TV encolhida: mesmo componente, mesma projeção e o tamanho real da TV quando ela responde. */
function Monitor({view, size, campaignId, userId, waiting, onFrame, label, lanterns}) {
  const box = useRef(null),
    drag = useRef(null)
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const measure = () => setScale(box.current.clientWidth / size.width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [size.width])
  const movable = Boolean(onFrame && view?.scene && !view.blackout)
  // O HUD ocupa a faixa de baixo: o mapa tem o tamanho da área dele, não da tela toda.
  const area = () => {
    const {offsetWidth, offsetHeight} = box.current.querySelector('.tv-frame:not(.is-next) .tv-map') ?? {}
    return {width: offsetWidth || size.width, height: offsetHeight || size.height}
  }
  const live = useRef(null)
  live.current = {view, onFrame, movable}
  const zoom = useCallback(
    (factor, at) => {
      const {view: now, onFrame: apply, movable: can} = live.current
      if (can) apply(zoomCamera(now.camera, now.scene, area(), factor, at))
    },
    [size] // eslint-disable-line react-hooks/exhaustive-deps -- area só lê o tamanho atual
  )
  useEffect(() => {
    const element = box.current
    const wheel = event => {
      if (!live.current.movable) return
      event.preventDefault()
      const bounds = element.getBoundingClientRect(),
        ratio = size.width / bounds.width
      zoom(Math.exp(-Math.max(-240, Math.min(240, event.deltaY)) * 0.0015), {
        x: (event.clientX - bounds.left) * ratio,
        y: (event.clientY - bounds.top) * ratio,
      })
    }
    element.addEventListener('wheel', wheel, {passive: false})
    return () => element.removeEventListener('wheel', wheel)
  }, [size.width, zoom])
  const move = (dx, dy) => onFrame(panCamera(view.camera, view.scene, area(), dx, dy))
  return (
    <>
      <div
        className={'pc-monitor' + (movable ? ' is-movable' : '')}
        ref={box}
        style={{aspectRatio: size.width + '/' + size.height}}
        role="group"
        tabIndex={movable ? 0 : undefined}
        aria-label={label + (movable ? '. Setas movem, mais e menos aproximam.' : '')}
        onPointerDown={event => {
          if (!movable || event.button !== 0 || !event.isPrimary) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY}
        }}
        onPointerMove={event => {
          const from = drag.current
          if (from?.id !== event.pointerId || !movable) return
          drag.current = {...from, x: event.clientX, y: event.clientY}
          move((event.clientX - from.x) / scale, (event.clientY - from.y) / scale)
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={event => {
          if (!movable) return
          const step = {ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80]}[event.key]
          const factor = {'+': 1.25, '=': 1.25, '-': 0.8}[event.key]
          if (!step && !factor) return
          event.preventDefault()
          event.stopPropagation()
          if (step) move(...step)
          else zoom(factor)
        }}
      >
        <div className="pc-screen" style={{...size, transform: `scale(${scale})`}}>
          <PublicScreen {...{view, campaignId, userId, waiting, lanterns}} quality="static" />
        </div>
      </div>
      <div className="pc-camera">
        <button type="button" disabled={!movable} aria-label="Afastar" title="Afastar" onClick={() => zoom(0.8)}>
          <Minus size={18} aria-hidden="true" />
        </button>
        <input
          type="range"
          min="0"
          max="100"
          step="any"
          disabled={!movable}
          aria-label="Zoom da TV"
          aria-valuetext={movable ? Math.round(view.camera.zoom * 100) + '%' : undefined}
          value={movable ? (Math.log(view.camera.zoom) / Math.log(MAX_TV_ZOOM)) * 100 : 0}
          onChange={event => zoom(MAX_TV_ZOOM ** (event.target.value / 100) / view.camera.zoom)}
        />
        <button type="button" disabled={!movable} aria-label="Aproximar" title="Aproximar" onClick={() => zoom(1.25)}>
          <Plus size={18} aria-hidden="true" />
        </button>
        <output>{movable ? Math.round(view.camera.zoom * 100) + '%' : ''}</output>
        <button
          type="button"
          disabled={!movable}
          title="Aproxima até sumirem as faixas pretas"
          onClick={() => zoom(fillZoom(view.scene, area()) / view.camera.zoom)}
        >
          Preencher
        </button>
        <button
          type="button"
          disabled={!movable || sameCamera(view.camera, FULL_MAP)}
          onClick={() => onFrame({...FULL_MAP})}
        >
          Mapa inteiro
        </button>
      </div>
    </>
  )
}

/**
 * Controle da TV. Abrir cena no Tabletop não publica nada: a TV só troca de cena no botão daqui.
 * `openScene` é a cena aberta na mesa do mestre e `stamp` muda quando ela muda, para refazer a prévia.
 */
export default function PresentationControl({client, campaignId, userId, presentation, openScene, stamp, lanterns}) {
  const {control, view, status, busy, issue, camera: sending, commands, screens} = presentation
  const [scenes, setScenes] = useState([]),
    [team, setTeam] = useState([]),
    [picked, setPicked] = useState(''),
    [preview, setPreview] = useState({id: '', scene: null, issue: ''}),
    [draft, setDraft] = useState({id: '', camera: FULL_MAP}),
    [picking, setTab] = useState(''),
    [blocked, setBlocked] = useState(false),
    [ending, setEnding] = useState(false)
  const active = Boolean(control?.active),
    airId = active ? control.scene_id : null
  // Com a cena da mesa já no ar, abre em cima do que os jogadores veem: é lá que o zoom vale na hora.
  const tab = picking || (airId && (!openScene || openScene.id === airId) ? 'air' : 'prepare')
  useEffect(() => setTab(''), [openScene?.id])
  const choice = picked || openScene?.id || airId || scenes[0]?.id || ''

  useEffect(() => {
    let alive = true
    void Promise.all([
      client
        .from('tabletop_scenes')
        .select('id,name,status')
        .eq('campaign_id', campaignId)
        .neq('status', 'archived')
        .order('sort_order'),
      client.from('tabletop_team_status').select('link_id,name').eq('campaign_id', campaignId).order('name'),
    ]).then(([a, b]) => {
      if (!alive) return
      if (!a.error) setScenes(a.data ?? [])
      if (!b.error) setTeam(b.data ?? [])
    })
    return () => {
      alive = false
    }
  }, [client, campaignId, openScene?.id])

  // Prévia do que ainda não foi publicado, pela mesma projeção do servidor.
  const previewing = active && tab === 'prepare'
  const mark = choice === openScene?.id ? stamp : null
  useEffect(() => {
    if (!previewing || !choice) return
    let alive = true
    const timer = setTimeout(async () => {
      const {data, error} = await client.rpc('preview_presentation', {p_campaign: campaignId, p_scene: choice})
      if (alive) setPreview({id: choice, scene: error ? null : data, issue: error ? errorMessage(error) : ''})
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [client, campaignId, previewing, choice, mark, control?.revision, control?.pending])

  const size = useMemo(() => {
    const newest = screens.reduce((top, item) => (!top || item.at > top.at ? item : top), null)
    return newest ? {width: newest.width, height: newest.height} : STANDARD
  }, [screens])
  // Trocar de cena começa no mapa inteiro; na cena que está no ar, começa no enquadramento dela.
  const frame = draft.id === choice ? draft.camera : choice === airId && control ? control.camera : FULL_MAP
  const airView = useMemo(
    () => (view?.active && view.scene && control?.active ? {...view, camera: sending ?? control.camera} : view),
    [view, sending, control]
  )
  const draftView = useMemo(() => {
    if (!preview.scene || preview.id !== choice) return null
    const {style = control?.hud?.style, hud = [], combat = null} = view ?? {}
    return {
      active: true,
      session: 'previa',
      revision: 1,
      blackout: false,
      scene: preview.scene,
      camera: frame,
      style,
      hud,
      combat,
    }
  }, [preview, choice, view, frame, control])

  // As três barras são o padrão da mesa. Vale uma vez por campanha: depois, a escolha do mestre fica.
  const bars = active && !busy && !(control.hud.pe && control.hud.san)
  useEffect(() => {
    const key = 'mesa:tv-tres-barras:' + campaignId
    try {
      if (!active || busy || localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {
      return
    }
    if (bars) void commands.set({hud: {...control.hud, pe: true, san: true}})
  }, [active, busy, bars, campaignId, commands]) // eslint-disable-line react-hooks/exhaustive-deps -- o HUD lido na hora

  if (status === 'denied') return <p className="pc-issue">Só o mestre da campanha controla a tela dos jogadores.</p>
  if (!control)
    return (
      <p className="pc-lead" role="status">
        {status === 'offline' ? 'Sem resposta do servidor. Tentando de novo…' : 'Conferindo a sessão…'}
      </p>
    )

  const show = () => setBlocked(openTv(campaignId) === 'blocked')
  const windowNotice = blocked && (
    <p className="pc-issue" role="alert">
      O navegador bloqueou a janela. Permita pop-ups deste site ou{' '}
      <a href={tvPath(campaignId)} target="_blank" rel="noopener">
        abra a tela numa aba
      </a>
      .
    </p>
  )
  if (!active)
    return (
      <div className="pc">
        <p className="pc-lead">
          Mostre o mapa aos jogadores numa TV. Ela só recebe o que você publicar aqui: preparar cenas, abrir fichas e
          navegar no MESA não muda nada nela.
        </p>
        <button
          type="button"
          className="is-strong"
          disabled={busy}
          onClick={() => {
            // A janela abre no mesmo clique, senão o navegador bloqueia.
            show()
            void commands.start()
          }}
        >
          <MonitorUp size={18} aria-hidden="true" /> Iniciar sessão e abrir a tela
        </button>
        <button type="button" disabled={busy} onClick={() => void commands.start()}>
          Só iniciar a sessão
        </button>
        {windowNotice}
        {issue && (
          <p className="pc-issue" role="alert">
            {issue}
          </p>
        )}
      </div>
    )

  const {live, blackout, hud, pending} = control
  const nameOf = id => scenes.find(item => item.id === id)?.name ?? 'cena'
  const newestSeen = Math.max(0, ...screens.map(item => item.at))
  const behind = screens.length > 0 && screens.every(item => item.revision < control.revision)
  const changed = choice !== airId || !sameCamera(tidyCamera(frame), control.camera) || pending
  const setHud = patch => void commands.set({hud: {...hud, ...patch}})
  const tvStatus = !screens.length
    ? 'Nenhuma TV respondeu ainda'
    : `${screens.length > 1 ? screens.length + ' telas conectadas' : 'TV conectada'}, ${behind ? 'atualizando…' : 'em dia'} (confirmado às ${clockOf(newestSeen)})`
  return (
    <div className="pc">
      <div className="pc-status" data-tone={!screens.length ? 'warn' : 'ok'} role="status">
        <Radio size={16} aria-hidden="true" />
        <span>
          <strong>
            {blackout ? 'Tela preta' : airId ? 'No ar: ' + nameOf(airId) : 'Sessão aberta, nada publicado'}
          </strong>
          <small>{status === 'offline' ? 'Sem conexão com o servidor. Tentando de novo…' : tvStatus}</small>
        </span>
        <button type="button" onClick={show}>
          <MonitorUp size={16} aria-hidden="true" /> Abrir tela dos jogadores
        </button>
      </div>
      {windowNotice}
      {issue && (
        <p className="pc-issue" role="alert">
          {issue}
        </p>
      )}

      <div className="pc-tabs" role="tablist" aria-label="Prévia">
        {[
          ['prepare', 'Preparar' + (changed && airId ? ' •' : '')],
          ['air', 'O que os jogadores veem'],
        ].map(([key, text]) => (
          <button type="button" role="tab" key={key} aria-selected={tab === key} onClick={() => setTab(key)}>
            {text}
          </button>
        ))}
      </div>
      {tab === 'prepare' ? (
        <section className="pc-pane">
          <label className="pc-scene">
            Cena
            <select value={choice} onChange={event => setPicked(event.target.value)}>
              {scenes.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.id === airId ? ' (no ar)' : item.id === openScene?.id ? ' (aberta na sua mesa)' : ''}
                </option>
              ))}
            </select>
          </label>
          <Monitor
            view={draftView}
            {...{size, campaignId, userId}}
            waiting={preview.issue || (choice ? 'Montando a prévia…' : 'Crie uma cena no Tabletop primeiro.')}
            onFrame={next => setDraft({id: choice, camera: next})}
            label="Prévia antes de publicar"
          />
          <p className={'pc-note' + (changed ? ' is-pending' : '')}>
            {!changed
              ? 'A TV já está assim.'
              : choice !== airId
                ? 'Esta cena ainda não está na TV. Só você vê esta prévia.'
                : 'Há mudanças que os jogadores ainda não veem.'}
          </p>
          <button
            type="button"
            className="is-strong"
            disabled={busy || !draftView || (!changed && !blackout)}
            onClick={async () => {
              if (!(await commands.publish(choice, frame))) return
              setDraft({id: '', camera: FULL_MAP})
              setTab('air')
            }}
          >
            {choice === airId ? 'Publicar mudanças' : 'Publicar esta cena'}
          </button>
        </section>
      ) : (
        <section className="pc-pane">
          <Monitor
            view={airView}
            {...{size, campaignId, userId}}
            waiting="Os jogadores veem a tela de espera."
            onFrame={presentation.frame}
            lanterns={live && airId === openScene?.id ? lanterns : null}
            label="O que os jogadores veem agora"
          />
          <p className={'pc-note' + (live && airId && !blackout ? ' is-live' : '')}>
            {blackout
              ? 'A TV está preta. Os jogadores não recebem nada da cena.'
              : !airId
                ? 'Publique uma cena em Preparar.'
                : live
                  ? 'Roda do mouse aproxima, arrastar move. A TV acompanha na hora.'
                  : 'Congelada: o zoom daqui ainda move a TV, mas tokens e luz só mudam ao publicar em Preparar.'}
          </p>
        </section>
      )}

      <div className="pc-actions">
        <button
          type="button"
          className={blackout ? 'is-strong' : ''}
          aria-pressed={blackout}
          disabled={busy}
          onClick={() => void commands.set({blackout: !blackout})}
        >
          {blackout ? <Eye size={17} aria-hidden="true" /> : <EyeOff size={17} aria-hidden="true" />}
          {blackout ? 'Retomar' : 'Tela preta'}
        </button>
        <label className="pc-check">
          <input
            type="checkbox"
            checked={live}
            disabled={busy}
            onChange={event => void commands.set({live: event.target.checked})}
          />
          <span>
            Ao vivo
            <small>Tokens, portas e luz da cena no ar passam direto para a TV</small>
          </span>
        </label>
      </div>

      <details className="pc-hud">
        <summary>O que aparece junto do mapa</summary>
        <div className="pc-choice" role="radiogroup" aria-label="Informações dos personagens">
          {HUD_STYLES.map(([key, text]) => (
            <label key={key}>
              <input
                type="radio"
                name="pc-hud"
                checked={hud.style === key}
                disabled={busy}
                onChange={() => setHud({style: key})}
              />
              <span>{text}</span>
            </label>
          ))}
        </div>
        {[
          ['pe', 'Mostrar PE', hud.style === 'none'],
          ['san', 'Mostrar Sanidade', hud.style === 'none'],
          ['combat', 'Rodada e vez no combate (só quem os jogadores conhecem)'],
          ['rolls', 'Rolagens públicas dos jogadores'],
        ].map(([key, text, off]) => (
          <label className="pc-check" key={key}>
            <input
              type="checkbox"
              checked={hud[key]}
              disabled={busy || off}
              onChange={event => setHud({[key]: event.target.checked})}
            />
            <span>{text}</span>
          </label>
        ))}
        {team.length > 0 && hud.style !== 'none' && (
          <fieldset>
            <legend>Personagens na tela</legend>
            {team.map(person => (
              <label className="pc-check" key={person.link_id}>
                <input
                  type="checkbox"
                  checked={!hud.off.includes(person.link_id)}
                  disabled={busy}
                  onChange={event =>
                    setHud({
                      off: event.target.checked
                        ? hud.off.filter(id => id !== person.link_id)
                        : [...hud.off, person.link_id],
                    })
                  }
                />
                <span>{person.name}</span>
              </label>
            ))}
          </fieldset>
        )}
      </details>

      <div className="pc-end">
        {ending ? (
          <>
            <span>Encerrar para todas as telas?</span>
            <button
              type="button"
              className="is-danger"
              disabled={busy}
              onClick={async () => {
                if (await commands.end()) setEnding(false)
              }}
            >
              <Square size={15} aria-hidden="true" /> Encerrar
            </button>
            <button type="button" onClick={() => setEnding(false)}>
              <RotateCcw size={15} aria-hidden="true" /> Voltar
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setEnding(true)}>
            Encerrar sessão presencial
          </button>
        )}
      </div>
    </div>
  )
}
