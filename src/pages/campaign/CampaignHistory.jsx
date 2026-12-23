import {useState} from 'react'
import {shortDate} from '../../lib/utils'

export default function CampaignHistory({events, actions, rolls, entities}) {
  const [filter, setFilter] = useState('all'),
    [page, setPage] = useState(0),
    all = [
      ...events.map(e => ({
        id: `event-${e.id}`,
        type: 'event',
        at: e.created_at,
        title: e.event_type.replaceAll('_', ' '),
        detail: e.payload?.title ?? e.payload?.value ?? '',
      })),
      ...actions.map(a => ({
        id: `action-${a.id}`,
        type: 'action',
        at: a.created_at,
        title: `${entities.find(e => e.id === a.campaign_character_id)?.name ?? 'Ficha'} · ${a.resource_key.toUpperCase()}`,
        detail: `${a.before_value} → ${a.after_value}${a.reason ? ` · ${a.reason}` : ''}`,
      })),
      ...rolls.map(r => ({
        id: `roll-${r.id}`,
        type: 'roll',
        at: r.created_at,
        title: `Rolagem · ${r.name}`,
        detail: `Total ${r.result?.total ?? '—'}${r.visibility === 'master' ? ' · oculta' : ''}`,
      })),
    ]
      .filter(x => filter === 'all' || x.type === filter)
      .sort((a, b) => new Date(b.at) - new Date(a.at))
  return (
    <>
      <label>
        Filtrar
        <select
          className="form-select center-select"
          value={filter}
          onChange={e => {
            setFilter(e.target.value)
            setPage(0)
          }}
        >
          <option value="all">Todos</option>
          <option value="event">Eventos</option>
          <option value="action">Recursos</option>
          <option value="roll">Rolagens</option>
        </select>
      </label>
      {all.length ? (
        <>
          <div className="entity-list">
            {all.slice(page * 20, page * 20 + 20).map(e => (
              <div className="entity-row" key={e.id}>
                <div className="entity-info">
                  <strong>{e.title}</strong>
                  <div className="entity-sub">
                    {shortDate(e.at)} · {e.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="btn-row center-actions">
            <button className="btn btn-outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>
              Anterior
            </button>
            <span>Página {page + 1}</span>
            <button
              className="btn btn-outline"
              disabled={(page + 1) * 20 >= all.length}
              onClick={() => setPage(p => p + 1)}
            >
              Próxima
            </button>
          </div>
        </>
      ) : (
        <p className="panel-placeholder">Nenhum registro disponível.</p>
      )}
    </>
  )
}
