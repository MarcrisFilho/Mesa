// O momento do crítico e do 20 natural: raios, faíscas e o carimbo. Só enfeite; quem decide é o resultado do servidor.
const SPARKS = Array.from({length: 18}, (_, index) => ({
  '--turn': `${index * 20 + (index % 3) * 5}deg`,
  '--far': `${120 + ((index * 47) % 90)}px`,
  '--wait': `${(index % 5) * 35}ms`,
}))

export const CriticalBurst = () => (
  <div className="dice-crit-burst" aria-hidden="true">
    <i className="dice-crit-rays" />
    <i className="dice-crit-ring" />
    {SPARKS.map((style, index) => (
      <i key={index} className="dice-crit-spark" style={style} />
    ))}
  </div>
)

export const CriticalStamp = ({natural = false, damage = false}) => (
  <p className="dice-crit-stamp">{natural ? '20 natural!' : damage ? 'Dano crítico!' : 'Crítico!'}</p>
)
