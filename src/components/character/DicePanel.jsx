import { useEffect, useRef, useState } from 'react'
import { parseDiceExpression } from '../../domain/dice/engine.js'
import { RollDetail } from './RollFeedback.jsx'

export default function DicePanel({ client, campaignId, master = false, open, onClose, onRoll }) {
 const [sides,setSides]=useState(20),[quantity,setQuantity]=useState(1),[modifier,setModifier]=useState('0'),[advanced,setAdvanced]=useState(false),[advancedExpression,setAdvancedExpression]=useState('1d20'),[visibility, setVisibility] = useState(campaignId ? 'campaign' : 'personal')
 const expression=advanced?advancedExpression:`${quantity}d${sides}${Number(modifier)>0?`+${modifier}`:Number(modifier)<0?String(modifier):''}`
 const [result, setResult] = useState(null), [history, setHistory] = useState([]), [loading, setLoading] = useState(false), [error, setError] = useState('')
 const command=useRef(null)
 const valid = (() => { try { return (advanced||Number.isInteger(Number(quantity))&&Number(quantity)>=1&&Number(quantity)<=100&&Number.isInteger(Number(modifier))&&Math.abs(Number(modifier))<=1_000_000)&&parseDiceExpression(expression).length > 0 } catch { return false } })()
 async function load(next = 0) {
  setLoading(true); setError('')
  try {
   let query = client.from('dice_rolls').select('*').order('created_at', { ascending: false }).limit(5)
   query = campaignId ? query.eq('campaign_id', campaignId) : query.is('campaign_id', null)
   const { data, error: queryError } = await query
   if (queryError) throw queryError
   setHistory(data ?? [])
  } catch (cause) { setError(cause.message) } finally { setLoading(false) }
 }
 useEffect(() => { if (open) void load(0) }, [open, campaignId])
 useEffect(()=>{if(!campaignId||open===false)return
  const channel=client.channel(`mesa-dice-${campaignId}`).on('postgres_changes',{event:'*',schema:'public',table:'dice_rolls',filter:`campaign_id=eq.${campaignId}`},()=>void load(0)).subscribe()
  return()=>{void client.removeChannel(channel)}
 },[client,campaignId,open])
 async function roll() {
  if (!valid || loading) return
  setLoading(true); setError(''); onRoll?.({ pending: true, name: 'Rolagem manual', type: 'manual' })
  try {
   command.current??=crypto.randomUUID()
   const { data, error: invokeError } = await client.functions.invoke('dice-roll', { body: { command_id: command.current, type: 'manual', expression, visibility, campaign_id: campaignId ?? undefined } })
   if (invokeError) throw invokeError
   if (!data?.result) throw Error('Resultado não confirmado. Consulte o histórico antes de repetir.')
   command.current=null;setResult(data); onRoll?.({ roll: data }); await load(0)
  } catch (cause) { const message = cause.message || 'Resultado não confirmado. Consulte o histórico antes de repetir.'; setError(message); onRoll?.({ error: message }) } finally { setLoading(false) }
 }
 const body = <><button type="button" className="btn btn-outline" onClick={()=>{command.current=null;setAdvanced(value=>!value)}}>{advanced?'Dados rápidos':'Expressão avançada'}</button>{advanced?<label>Expressão<input className="form-control" value={advancedExpression} maxLength={120} onChange={event=>{command.current=null;setAdvancedExpression(event.target.value)}} aria-invalid={!valid}/></label>:<><div className="dice-quick" role="group" aria-label="Tipo de dado">{[4,6,8,10,12,20,100].map(value=><button type="button" key={value} className={`dice-face ${sides===value?'is-selected':''}`} aria-pressed={sides===value} onClick={()=>{command.current=null;setSides(value)}}>D{value}</button>)}</div><div className="sheet-pair"><label>Quantidade<input className="form-control" type="number" min="1" max="100" step="1" value={quantity} onChange={event=>{command.current=null;setQuantity(event.target.value)}}/></label><label>Modificador<input className="form-control" type="number" min="-1000000" max="1000000" step="1" value={modifier} onChange={event=>{command.current=null;setModifier(event.target.value)}}/></label></div></>}<button type="button" className="btn btn-accent" disabled={!valid || loading} onClick={roll}>Rolar</button><p className="hint">{expression}</p>
  {master && <label><input type="checkbox" checked={visibility === 'master'} onChange={event => {command.current=null;setVisibility(event.target.checked ? 'master' : 'campaign')}}/> Rolagem oculta do mestre</label>}
  {!valid && <p className="hint">Use, por exemplo, 2d6+3 ou 1d12+1d6.</p>}{error && <p role="alert" className="notice notice-error">{error}</p>}
  {result && !onRoll && <RollDetail roll={result}/>}<button type="button" className="btn btn-outline" disabled={loading} onClick={() => load(0)}>Consultar histórico</button>
  {history.map(row => <details key={row.id}><summary>{row.result.name} · {row.result.details?.damageRoll?`Ataque ${row.result.total} · Dano ${row.result.details.damageRoll.total}`:row.result.total} · {new Date(row.created_at).toLocaleString('pt-BR')}</summary><RollDetail roll={row}/></details>)}
  </>
 if (open === undefined) return <details className="sheet-tools"><summary>Dados e histórico</summary>{body}</details>
 if (!open) return null
 return <aside className="sheet-dice-popover" role="dialog" aria-label="Dados e histórico"><div className="section-heading-inline"><h2>Dados e histórico</h2><button type="button" className="icon-action" aria-label="Fechar dados e histórico" onClick={onClose}>×</button></div>{body}</aside>
}
