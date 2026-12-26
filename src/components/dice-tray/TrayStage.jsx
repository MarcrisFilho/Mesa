import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {hasMesh, matchDice} from '../../domain/dice/tray.js'
import {createGesture} from '../../domain/dice/gesture.js'
import {playDiceRattle, playDieHit} from '../../lib/sounds.js'
import {BATCH} from './batch.js'
import LightStage from './LightStage.jsx'

const point = event => ({
  id: event.pointerId,
  x: event.clientX,
  y: event.clientY,
  time: event.timeStamp,
  type: event.pointerType,
})

/** A área dos dados: recebe o gesto, conversa com a cena e avisa quando tudo parou. */
export default function TrayStage({tray, state, light, onNoScene, onSlow}) {
  const {phase, dice, commandId, impulse, roll, incoming} = state
  const theme = state.action?.theme ?? 'neutral'
  const canvas = useRef(null),
    scene = useRef(null),
    area = useRef(null)
  const [gesture] = useState(createGesture)
  const done = useRef({dice: null, launched: null, resolved: null})
  const [loading, setLoading] = useState(!light)
  const [holding, setHolding] = useState(null)

  // Faces sem malha (d100, por exemplo) aparecem como ficha identificada, junto da bandeja.
  const {solid, chips} = useMemo(() => {
    const counts = new Map()
    for (const die of dice) if (!hasMesh(die.sides)) counts.set(die.sides, (counts.get(die.sides) ?? 0) + 1)
    return {solid: dice.filter(die => hasMesh(die.sides)), chips: [...counts]}
  }, [dice])
  const match = useMemo(() => (roll ? matchDice(dice, roll.result) : null), [dice, roll])
  const plain = light || (dice.length > 0 && !solid.length)
  const latest = useRef(null)
  latest.current = {state, solid, match, theme}

  const land = useCallback(id => tray.landed(id), [tray])

  // Leva a cena ao estado atual. Pode rodar quantas vezes for preciso: cada lançamento parte uma vez só.
  const drive = useCallback(() => {
    const stage = scene.current
    if (!stage) return
    const {state: now, solid: list, match: found} = latest.current
    stage.paint(latest.current.theme)
    const flying = ['sent', 'moving'].includes(now.phase)
    if (!flying && now.phase !== 'result' && stage.flying) stage.recall()
    if (done.current.dice !== list && now.phase !== 'result') {
      stage.setDice(list)
      done.current.dice = list
    }
    if (flying && done.current.launched !== now.commandId) {
      done.current.launched = now.commandId
      stage.launch(now.impulse)
    }
    if (now.phase === 'moving' && done.current.resolved !== now.commandId) {
      done.current.resolved = now.commandId
      const shown = list.slice(0, BATCH)
      stage.resolve({
        assigned: Object.fromEntries(
          shown.filter(die => found.assigned[die.id]).map(die => [die.id, found.assigned[die.id]])
        ),
        overflow: list
          .slice(BATCH)
          .filter(die => found.assigned[die.id])
          .map(die => ({...die, ...found.assigned[die.id]})),
        extras: found.extras.filter(die => hasMesh(die.sides)),
        selection: now.roll.result.selection,
      })
    }
  }, [])

  useEffect(() => {
    if (plain) return undefined
    let live = true
    setLoading(true)
    import('./dice-scene.js')
      .then(({createDiceScene}) => {
        if (!live) return
        scene.current = createDiceScene({
          canvas: canvas.current,
          onLanded: () => land(latest.current.state.commandId),
          onHit: playDieHit,
          onProblem: onNoScene,
          onSlow,
        })
        setLoading(false)
        drive()
      })
      .catch(() => live && onNoScene())
    return () => {
      live = false
      scene.current?.dispose()
      scene.current = null
      done.current = {dice: null, launched: null, resolved: null}
    }
  }, [plain, drive, land, onNoScene, onSlow])

  // Sem 3D não há batidas para acompanhar: um punhado de dados caindo, uma vez por lançamento.
  const rattled = useRef(null)
  useEffect(() => {
    if (!plain || phase !== 'moving' || rattled.current === commandId) return
    rattled.current = commandId
    playDiceRattle()
  }, [plain, phase, commandId])

  useEffect(drive, [drive, phase, solid, commandId, impulse, roll, theme])

  // A ficha mudou ou o Escape foi usado com os dados na mão: solta sem lançar.
  useEffect(() => {
    if (phase === 'held' || gesture.id === null) return
    gesture.cancel()
    setHolding(null)
    if (phase !== 'sent') scene.current?.letGo()
  }, [phase, gesture])

  const reach = event => {
    const box = area.current.getBoundingClientRect()
    return {
      x: Math.min(box.width / 2 - 40, Math.max(40 - box.width / 2, event.clientX - box.left - box.width / 2)),
      y: Math.min(box.height / 2 - 40, Math.max(40 - box.height / 2, event.clientY - box.top - box.height / 2)),
    }
  }
  const down = event => {
    if (event.button !== 0 || phase !== 'ready' || incoming) return
    const onDie = plain
      ? event.target.closest('[data-die]')
      : scene.current?.pick(event.clientX, event.clientY, event.pointerType === 'touch' ? 1.6 : 1.15)
    if (!onDie || !gesture.down(point(event))) return
    event.preventDefault()
    if (!tray.hold()) {
      gesture.cancel()
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.closest('[role="dialog"]')?.focus({preventScroll: true})
    if (plain) setHolding(reach(event))
    else scene.current.grab(event.clientX, event.clientY)
  }
  const move = event => {
    if (gesture.id !== event.pointerId) return
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? []
    for (const sample of samples.length ? samples : [event.nativeEvent])
      gesture.move({...point(event), x: sample.clientX, y: sample.clientY, time: sample.timeStamp || event.timeStamp})
    if (plain) setHolding(reach(event))
    else scene.current?.drag(event.clientX, event.clientY)
  }
  const release = () => {
    tray.drop()
    setHolding(null)
    scene.current?.letGo()
  }
  const up = event => {
    const outcome = gesture.up(point(event))
    if (!outcome) return
    if (outcome.thrown && tray.throw(outcome)) setHolding(null)
    else release()
  }
  const cancel = event => {
    if (gesture.cancel(event.pointerId)) release()
  }

  const waiting = phase === 'sent'
  return (
    <div
      className="dice-stage"
      ref={area}
      data-phase={phase}
      data-visual={plain ? 'leve' : '3d'}
      data-ready={!loading || plain || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      {plain ? (
        <LightStage
          dice={dice}
          match={match}
          phase={phase}
          commandId={commandId}
          holding={holding}
          onLanded={land}
          selection={roll?.result.selection ?? 'all'}
        />
      ) : (
        <canvas ref={canvas} aria-hidden="true" />
      )}
      {!plain && chips.length > 0 && (
        <p className="dice-stage-chips">
          {chips.map(([sides, count]) => (
            <span key={sides}>
              {count}d{sides} <small>sem modelo 3D</small>
            </span>
          ))}
        </p>
      )}
      {!plain && solid.length > BATCH && phase !== 'result' && (
        <p className="dice-stage-more">+{solid.length - BATCH} dados no mesmo lançamento</p>
      )}
      {waiting && (
        <p className="dice-stage-wait" aria-hidden="true">
          Aguardando resultado
        </p>
      )}
      {phase === 'empty' && (
        <p className="dice-stage-hint">Escolha os dados ao lado. Cada toque coloca um na bandeja.</p>
      )}
      {phase === 'ready' && loading && !plain && <p className="dice-stage-hint">Preparando os dados…</p>}
    </div>
  )
}
