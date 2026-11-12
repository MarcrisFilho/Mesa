import { useEffect, useRef, useState } from 'react'
import { parseDiceExpression } from '../../domain/dice/engine.js'
import { RollDetail } from './RollFeedback.jsx'

export default function DicePanel({ client, campaignId, master = false, open, onClose, onRoll }) {
 const [expression, setExpression] = useState('1d20'), [visibility, setVisibility] = useState(campaignId ? 'campaign' : 'personal')
 const [result, setResult] = useState(null), [history, setHistory] = useState([]), [page, setPage] = useState(0), [loading, setLoading] = useState(false), [error, setError] = useState('')
 const command=useRef(null)
 const valid = (() => { try { return parseDiceExpression(expression).length > 0 } catch { return false } })()
 async function load(next = 0) {
  setLoading(true); setError('')
  try {
   let query = client.from('dice_rolls').select('*').order('created_at', { ascending: false }).range(next * 20, next * 20 + 19)
   query = campaignId ? query.eq('campaign_id', campaignId) : query.is('campaign_id', null)
   const { data, error: queryError } = await query
   if (queryError) throw queryError
   setHistory(data ?? []); setPage(next)
  } catch (cause) { setError(cause.message) } finally { setLoading(false) }
 }
 useEffect(() => { if (open) void load(0) }, [open, campaignId])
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
 const body = <><div className="sheet-pair"><label>Expressão<input className="form-control" value={expression} maxLength={120} onChange={event => {command.current=null;setExpression(event.target.value)}} aria-invalid={!valid}/></label><button type="button" className="btn btn-accent" disabled={!valid || loading} onClick={roll}>Rolar</button></div>
  {master && <label><input type="checkbox" checked={visibility === 'master'} onChange={event => {command.current=null;setVisibility(event.target.checked ? 'master' : 'campaign')}}/> Rolagem oculta do mestre</label>}
  {!valid && <p className="hint">Use, por exemplo, 2d6+3 ou 1d12+1d6.</p>}{error && <p role="alert" className="notice notice-error">{error}</p>}
  {result && !onRoll && <RollDetail roll={result}/>}<button type="button" className="btn btn-outline" disabled={loading} onClick={() => load(0)}>Consultar histórico</button>
  {history.map(row => <details key={row.id}><summary>{row.result.name} · {row.result.details?.damageRoll?`Ataque ${row.result.total} · Dano ${row.result.details.damageRoll.total}`:row.result.total} · {new Date(row.created_at).toLocaleString('pt-BR')}</summary><RollDetail roll={row}/></details>)}
  {history.length === 20 && <button type="button" className="btn btn-outline" disabled={loading} onClick={() => load(page + 1)}>Mais antigos</button>}{page > 0 && <button type="button" className="btn btn-outline" disabled={loading} onClick={() => load(page - 1)}>Mais recentes</button>}</>
 if (open === undefined) return <details className="sheet-tools"><summary>Dados e histórico</summary>{body}</details>
 if (!open) return null
 return <aside className="sheet-dice-popover" role="dialog" aria-label="Dados e histórico"><div className="section-heading-inline"><h2>Dados e histórico</h2><button type="button" className="icon-action" aria-label="Fechar dados e histórico" onClick={onClose}>×</button></div>{body}</aside>
}
