// O momento do crítico: raios, faíscas e o carimbo. Só enfeite; quem diz que foi crítico é o resultado do servidor.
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

export const CriticalStamp = ({damage = false}) => (
  <p className="dice-crit-stamp">{damage ? 'Dano crítico!' : 'Crítico!'}</p>
)
