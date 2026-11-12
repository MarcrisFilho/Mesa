import { useMemo, useState } from 'react'
import { filterOfficialRituals, ritualClaimBlockReason } from '../../domain/rules/official-ritual.js'

const elements = ['Todos', 'Conhecimento', 'Energia', 'Morte', 'Sangue', 'Medo', 'Varia']
const confirmed = value => value == null || value === '' ? 'Não confirmado' : String(value)

export function RitualVersion({ name, data, base = false }) {
 return <div className="ritual-version"><strong>{name}</strong>{base ? <><p>Custo base de PE: {confirmed(data.custo_pe_base)}</p><p>{confirmed(data.descricao??data.resumo)}</p></> : data ? <><p>PE adicional: {confirmed(data.custo_pe_extra)} · Círculo mínimo: {confirmed(data.requer_circulo)}</p>{data.requer_afinidade && <p>Requer Afinidade desenvolvida.</p>}<p>{confirmed(data.efeito)}</p></> : <p>Não confirmado.</p>}</div>
}

export default function OfficialRitualCatalog({ rows, sheet, instances, editable, busy, onClaim, onManual }) {
 const [element, setElement] = useState('Todos'), [circle, setCircle] = useState(0), [search, setSearch] = useState(''), [choices, setChoices] = useState({})
 const visible = useMemo(() => filterOfficialRituals(rows, { element, circle, search }), [rows, element, circle, search])
 return <div className="official-ritual-catalog">
  <div className="item-catalog-filters" role="group" aria-label="Elemento dos rituais">{elements.map(value => <button type="button" key={value} aria-pressed={element === value} onClick={() => setElement(value)}>{value}</button>)}</div>
  <div className="item-catalog-filters" role="group" aria-label="Círculo dos rituais">{[0, 1, 2, 3, 4].map(value => <button type="button" key={value} aria-pressed={circle === value} onClick={() => setCircle(value)}>{value ? `${value}º` : 'Todos'}</button>)}</div>
  <input type="search" aria-label="Buscar ritual oficial" placeholder="Buscar ritual" value={search} onChange={event => setSearch(event.target.value)}/>
  {!visible.length && <p className="hint">Nenhum ritual encontrado.</p>}
  <div className="item-catalog-list">{visible.map(row => {
   const ritual = row.data, reason = ritualClaimBlockReason(row, sheet, instances)
   return <details className="item-catalog-entry" key={row.id}><summary><strong>{row.name}</strong><small>{row.circle}º círculo · {row.element === 'Varia' ? ritual.elementos.join(' / ') : row.element}</small></summary>
    <p>{ritual.descricao || ritual.resumo}</p>
    <p className="hint">Execução: {confirmed(ritual.execucao)} · Alcance: {confirmed(ritual.alcance)} · Alvo/área: {confirmed(ritual.alvo_ou_area)}</p>
    <p className="hint">Duração: {confirmed(ritual.duracao)} · Resistência: {confirmed(ritual.resistencia)}</p>
    <RitualVersion name="Padrão" data={ritual} base/><RitualVersion name="Discente" data={ritual.discente}/><RitualVersion name="Verdadeira" data={ritual.verdadeiro}/>
    {ritual.estado_fonte === 'descricao_parcial' && <p className="notice">Descrição parcial; confira os detalhes antes de usar.</p>}{ritual.observacoes?.map((note, index) => <p className="hint" key={index}>{note}</p>)}
    {row.element === 'Varia' && <label>Elemento escolhido<select value={choices[row.id] ?? ''} onChange={event => setChoices(current => ({ ...current, [row.id]: event.target.value }))}><option value="">Selecione</option>{ritual.elementos.map(value => <option key={value}>{value}</option>)}</select></label>}
    {reason && <p className="hint">{reason}</p>}
    {editable && <div className="btn-row"><button type="button" className="btn btn-outline" disabled={busy || Boolean(reason) || row.element === 'Varia' && !choices[row.id]} onClick={() => onClaim(row, row.element === 'Varia' ? choices[row.id] : row.element)}>Aprender ritual</button><button type="button" className="btn btn-outline" disabled={busy || row.element === 'Varia' && !choices[row.id]} onClick={() => onManual(row, row.element === 'Varia' ? choices[row.id] : row.element)}>Adicionar manualmente</button></div>}
   </details>
  })}</div>
 </div>
}
