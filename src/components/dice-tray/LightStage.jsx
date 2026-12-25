import {useEffect, useRef} from 'react'
import DiceGlyph from '../character/DiceGlyph.jsx'
import {reducedMotion} from './visual-mode.js'

/** A mesma bandeja sem 3D: dados planos, que seguem a mão e mostram a face oficial no lugar. */
export default function LightStage({dice, match, holding, phase, commandId, onLanded, selection}) {
  const landed = useRef(onLanded)
  landed.current = onLanded
  useEffect(() => {
    if (phase !== 'moving') return undefined
    const timer = setTimeout(() => landed.current(commandId), reducedMotion() ? 250 : 650)
    return () => clearTimeout(timer)
  }, [phase, commandId])
  const extras = (match?.extras ?? []).map((die, index) => ({...die, id: `extra:${index}`}))
  const all = [...dice.filter(die => !match || match.assigned[die.id]), ...extras]
  return (
    <div
      className="dice-light"
      data-many={all.length > 24 ? 'lots' : all.length > 8 ? 'some' : undefined}
      data-held={holding || undefined}
      data-phase={phase}
      style={{'--hand-x': `${holding?.x ?? 0}px`, '--hand-y': `${holding?.y ?? 0}px`}}
    >
      {all.map(die => {
        const face = match?.assigned[die.id] ?? (die.value ? die : null)
        const out = face && selection !== 'all' && face.selected === false
        return (
          <span
            key={die.id}
            data-die={die.sides}
            className={`dice-light-die${die.group === 'damage' ? ' is-damage' : ''}${out ? ' is-out' : ''}`}
          >
            <DiceGlyph sides={die.sides === 3 ? 6 : die.sides} size={64} />
            <b>{face ? face.value : `d${die.sides}`}</b>
          </span>
        )
      })}
    </div>
  )
}
