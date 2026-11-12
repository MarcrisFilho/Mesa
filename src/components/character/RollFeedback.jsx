import './roll-feedback.css'

const criticalOf = result => result?.details?.critical?.automaticCritical === true
 || result?.details?.critical?.isCritical === true
 || Boolean(result?.details?.critical?.multiplier && result.type === 'damage')

function DiceMotion({result,pending,type}) {
 const rolled=result?.dice??[]
 const dice=result?.details?.damageRoll
  ? [rolled.find(die=>die.selected),result.details.damageRoll.dice?.[0]].filter(Boolean)
  : [...rolled.filter(die=>die.selected),...rolled.filter(die=>!die.selected)].slice(0,3)
 const faces=pending ? Array.from({length:type==='attack'?2:1},()=>null) : dice
 return <div className="mesa-dice-stage" aria-hidden="true">{faces.map((die,index)=><div className="mesa-die" key={index} style={{'--die-index':index}}>
  <svg viewBox="0 0 100 110" focusable="false"><defs><linearGradient id={`die-shade-${index}`} x2="1" y2="1"><stop stopColor="#39383b"/><stop offset=".54" stopColor="#0a0a0e"/><stop offset="1" stopColor="#242329"/></linearGradient></defs>
   <path d="M50 3 85 21 97 61 70 101 29 101 3 61 15 21Z" fill={`url(#die-shade-${index})`} stroke="currentColor" strokeWidth="2"/>
   <path d="M50 3 50 31 15 21 M50 31 85 21 M50 31 97 61 70 101 50 31 29 101 3 61 50 31 M3 61 29 101 M97 61 70 101" fill="none" stroke="currentColor" strokeWidth="1" opacity=".43"/>
   {!pending&&<text x="50" y="66" textAnchor="middle" fill="#eee9de" fontSize="28" fontFamily="Georgia,serif">{die.value}</text>}
  </svg><small>{pending?'':`d${die.sides}`}</small>
 </div>)}</div>
}

export function RollToast({notice}) {
 if(!notice)return null
 const result=notice.roll?.result,damage=result?.details?.damageRoll,critical=criticalOf(result)
 return <div className={`mesa-roll-toast ${notice.pending?'is-pending':'is-confirmed'} ${critical?'is-critical':''} ${notice.error?'is-error':''}`} role="status" aria-live="polite">
  {notice.error?<p>{notice.error}</p>:<>
   <DiceMotion result={result} pending={notice.pending} type={notice.type}/>
   <div className="mesa-roll-toast-content">
    <small>{notice.pending?'ROLANDO':result?.type==='attack_action'?'ATAQUE E DANO':result?.type==='skill'?'PERÍCIA':'ROLAGEM'}</small>
    <strong>{result?.name??notice.name}</strong>
    {notice.pending?<span className="mesa-roll-wait">Aguardando confirmação…</span>
     :damage?<div className="mesa-roll-totals"><span>ATAQUE <b>{result.total}</b></span><span>DANO <b>{damage.total}</b></span></div>
     :<div className="mesa-roll-totals"><span>RESULTADO <b>{result.total}</b></span></div>}
    {critical&&<em>CRÍTICO · ×{result.details.critical.multiplier}</em>}
   </div>
  </>}
 </div>
}

function DiceValues({roll,label}) {
 return <div className="mesa-roll-values"><strong>{label}</strong><div className="dice-results" aria-label={label}>{(roll.dice??[]).map((die,index)=><span className={die.selected?'selected-die':''} title={die.selected?'Considerado':'Descartado'} key={index}>{die.value}{!die.selected&&<small>descartado</small>}</span>)}</div></div>
}

function Calculation({result,label}) {
 const applied=result.details?.resolution?.applied??[],attackApplied=result.details?.attackResolution?.applied??[]
 const diceApplied=result.details?.diceEffects?.applied??[]
 const terms=typeof result.expression==='string'?result.expression:result.expression?.map(term=>term.kind==='dice'?`${term.count}d${term.sides}`:term.value).join(' + ')
 return <section className="mesa-roll-calculation"><h4>{label}</h4>
  <p>Dados: {terms} · seleção: {result.selection} · parcelas fixas: {(result.numbers??[]).join(' + ')||'0'} · bônus: {result.bonus} · total: <strong>{result.total}</strong></p>
  {result.details?.attribute!=null&&<p>Atributo: {result.details.attribute} · treino: {result.details.training??0} · base: {result.details.skillBase??0} · manual: {result.details.manual??0} · penalidade: {result.details.penalty??0}</p>}
  {[...applied,...attackApplied].map((effect,index)=><p key={index} className="hint">{effect.sourceName}: {effect.operation} {effect.value}</p>)}
  {diceApplied.map((effect,index)=><p key={index} className="hint">{effect.sourceName}: dado adicional {effect.dice?.count}d{effect.dice?.sides}</p>)}
 </section>
}

export function RollDetail({roll}) {
 const result=roll.result,damage=result.details?.damageRoll,critical=result.details?.critical
 return <div className="roll-detail">
  <div className="mesa-roll-detail-head"><strong>{result.name}</strong><span>{new Date(roll.created_at).toLocaleString('pt-BR')}</span></div>
  {damage?<div className="mesa-roll-detail-totals"><span>ATAQUE <b>{result.total}</b></span><span>DANO <b>{damage.total}</b></span></div>
   :<p className="roll-total"><strong>{result.total}</strong></p>}
  <DiceValues roll={result} label={damage?'Dados de ataque':'Dados rolados'}/>
  {damage&&<DiceValues roll={damage} label="Dados de dano"/>}
  {critical&&(critical.isCritical||critical.automaticCritical)&&<p className="mesa-roll-critical">Dado natural {critical.natural} · margem {critical.threshold} · multiplicador ×{critical.multiplier}{critical.automaticCritical?' · dano crítico automático':''}</p>}
  {result.type==='damage'&&critical?.multiplier&&<p className="mesa-roll-critical">Dano crítico · multiplicador ×{critical.multiplier}</p>}
  {damage?.details?.critical&&!critical?.automaticCritical&&<p className="mesa-roll-critical">Dano crítico · multiplicador ×{damage.details.critical.multiplier}</p>}
  <details><summary>Ver cálculo</summary><Calculation result={result} label={damage?'Ataque':'Rolagem'}/>{damage&&<Calculation result={damage} label="Dano"/>}</details>
 </div>
}
