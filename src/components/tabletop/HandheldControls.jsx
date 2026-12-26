import {useRef, useState} from 'react'
import {
  DoorOpen,
  Dices,
  Flashlight,
  FlashlightOff,
  Hand,
  Hourglass,
  LocateFixed,
  Maximize,
  Menu,
  Minimize,
  PanelsTopLeft,
  Shapes,
  Swords,
  UserRound,
  X,
  ZoomOut,
} from 'lucide-react'
import {Modal} from '../UI'
import {directionLabel, directionTo} from '../../lib/tabletop-vision.js'
import {useLight} from './useSceneVision.js'
import './handheld.css'

/* Controles do Tabletop no celular: o mapa ocupa a tela e só ficam botões nos cantos.
   O cabeçalho da mesa vira o menu que abre no canto esquerdo (ver handheld.css). */

function HudButton({icon: Icon, label, badge, className = '', ...props}) {
  return (
    <button type="button" className={('tt-hud-btn ' + className).trim()} aria-label={label} title={label} {...props}>
      <Icon size={20} aria-hidden="true" />
      {badge}
    </button>
  )
}

const PANELS = [
  ['character', 'Meu personagem', UserRound],
  ['dice', 'Dados', Dices],
  ['combat', 'Combate', Swords],
]

export function HandheldHud({
  master,
  menuOpen,
  onMenu,
  fullscreen,
  live,
  onPanel,
  onMaster,
  tools,
  toolsOpen,
  toolActive,
  onTools,
  onFit,
  onCenter,
}) {
  const dot = live && <span className="tt-rail-dot" aria-hidden="true" />
  return (
    <>
      <div className="tt-hud tt-hud-menu">
        <HudButton icon={menuOpen ? X : Menu} label="Menu da mesa" aria-expanded={menuOpen} onClick={onMenu} />
      </div>
      <nav className="tt-hud tt-hud-panels" aria-label="Painéis">
        {master ? (
          <HudButton icon={PanelsTopLeft} label="Painel do Mestre" badge={dot} onClick={onMaster} />
        ) : (
          PANELS.map(([key, label, icon]) => (
            <HudButton
              key={key}
              icon={icon}
              label={label}
              badge={key === 'combat' && dot}
              onClick={() => onPanel(key)}
            />
          ))
        )}
        {(!fullscreen.already || fullscreen.active) && (
          <HudButton
            icon={fullscreen.active ? Minimize : Maximize}
            label={fullscreen.active ? 'Sair da tela cheia' : 'Tela cheia'}
            onClick={() => void fullscreen.toggle()}
          />
        )}
      </nav>
      {tools && (
        <div className="tt-hud tt-hud-map">
          <HudButton
            icon={toolsOpen ? X : toolActive ? Shapes : Hand}
            label={toolsOpen ? 'Fechar ferramentas' : 'Ferramentas do mapa'}
            className={toolActive ? 'is-active' : ''}
            aria-expanded={toolsOpen}
            onClick={onTools}
          />
          <HudButton icon={ZoomOut} label="Ver o mapa inteiro" onClick={onFit} />
          {onCenter && <HudButton icon={LocateFixed} label="Ir até o meu personagem" onClick={onCenter} />}
        </div>
      )}
    </>
  )
}

// Raio da parte de dentro, que acende e apaga. Dali para fora o dedo aponta a lanterna.
const CORE = 26

/* Lanterna no polegar: arrastar em volta aponta, tocar no meio acende ou apaga. O mapa fica livre para
   mover o token e dar zoom. Grava uma vez, ao soltar, como o gesto do computador. */
export function LanternStick({lights, tokenId, onCommit}) {
  const light = useLight(lights, tokenId)
  const gesture = useRef(null)
  const [held, setHeld] = useState(false)
  const toggle = () => {
    lights.aim(tokenId, {enabled: !lights.get(tokenId).enabled})
    onCommit(tokenId)
  }
  const turn = event => {
    const {x, y} = gesture.current,
      dx = event.clientX - x,
      dy = event.clientY - y
    if (!gesture.current.aiming && Math.hypot(dx, dy) < CORE) return
    gesture.current.aiming = true
    if (Math.hypot(dx, dy) >= 8) lights.aim(tokenId, {direction: directionTo(0, 0, dx, dy), enabled: true})
  }
  const mine = event => gesture.current?.pointer === event.pointerId
  const finish = () => {
    gesture.current = null
    setHeld(false)
  }
  const cancel = event => {
    if (!mine(event)) return
    const {aiming} = gesture.current
    finish()
    if (aiming) lights.cancel(tokenId)
  }
  return (
    <div
      className={'tt-stick' + (light.enabled ? ' is-on' : '') + (held ? ' is-held' : '')}
      role="slider"
      tabIndex={0}
      aria-label="Direção da lanterna"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={Math.round(light.direction) % 360}
      aria-valuetext={directionLabel(light.direction)}
      onKeyDown={event => {
        const sign = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1}[event.key]
        if (!sign) return
        event.preventDefault()
        event.stopPropagation()
        lights.aim(tokenId, {direction: lights.get(tokenId).direction + sign * 5}, {glide: true})
        onCommit(tokenId, true)
      }}
      onPointerDown={event => {
        if (event.button !== 0 || gesture.current) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const box = event.currentTarget.getBoundingClientRect()
        gesture.current = {pointer: event.pointerId, x: box.left + box.width / 2, y: box.top + box.height / 2}
        setHeld(true)
        turn(event)
      }}
      onPointerMove={event => mine(event) && turn(event)}
      onPointerUp={event => {
        if (!mine(event)) return
        turn(event)
        const {aiming} = gesture.current
        finish()
        if (aiming) onCommit(tokenId)
        else toggle()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      <i style={{transform: `rotate(${light.direction}deg)`}} aria-hidden="true" />
      <button
        type="button"
        aria-pressed={light.enabled}
        aria-label={light.enabled ? 'Apagar a lanterna' : 'Acender a lanterna'}
        // O toque é resolvido acima; aqui só o teclado e o leitor de tela.
        onClick={event => event.detail === 0 && toggle()}
      >
        {light.enabled ? <Flashlight size={22} aria-hidden="true" /> : <FlashlightOff size={22} aria-hidden="true" />}
      </button>
    </div>
  )
}

export function DoorAction({asked, onPress}) {
  const Icon = asked ? Hourglass : DoorOpen
  return (
    <button type="button" className="tt-hud-door" disabled={asked} onClick={onPress}>
      <Icon size={18} aria-hidden="true" /> {asked ? 'Pedido enviado' : 'Pedir porta'}
    </button>
  )
}

export function FullscreenGuide({onClose}) {
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const [copied, setCopied] = useState(false)
  return (
    <Modal className="tt-modal tt-fullscreen-guide" ariaLabel="Tela cheia" onClose={onClose}>
      <button type="button" className="tt-close" onClick={onClose} aria-label="Fechar">
        ×
      </button>
      <h2>Tela cheia{apple ? ' no iPhone' : ''}</h2>
      <p>
        {apple
          ? 'O iPhone não deixa um site ocupar a tela toda dentro do navegador. Pelo ícone na Tela de Início, deixa.'
          : 'Este navegador não deixa o site ocupar a tela toda. Pelo ícone na tela inicial, deixa.'}
      </p>
      <ol>
        {apple ? (
          <>
            <li>Abra esta página no Safari.</li>
            <li>Toque em Compartilhar e em “Adicionar à Tela de Início”.</li>
          </>
        ) : (
          <li>No menu do navegador, toque em “Adicionar à tela inicial”.</li>
        )}
        <li>Abra o MESA pelo ícone novo. Ele pode pedir seu login uma vez.</li>
      </ol>
      <div className="tt-modal-actions">
        {navigator.clipboard && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              void navigator.clipboard.writeText(location.href).then(
                () => setCopied(true),
                () => {}
              )
            }
          >
            {copied ? 'Link copiado' : 'Copiar link'}
          </button>
        )}
        <button type="button" className="btn btn-accent" onClick={onClose}>
          Entendi
        </button>
      </div>
    </Modal>
  )
}
