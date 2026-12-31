import {useEffect, useRef} from 'react'
import {Pencil, SkipForward} from 'lucide-react'
import {orderInitiatives} from '../../lib/encounters.js'
import {EncounterPortrait} from './EncounterUI'

export const reveal = (list, item, above = 0) => {
  if (!list || !item) return
  const outer = list.getBoundingClientRect(),
    inner = item.getBoundingClientRect()
  // Rola só a própria lista: scrollIntoView moveria também o mapa atrás do painel.
  if (inner.top - above < outer.top) list.scrollTop -= outer.top - inner.top + above
  else if (inner.bottom > outer.bottom) list.scrollTop += inner.bottom - outer.bottom
  if (inner.left < outer.left) list.scrollLeft -= outer.left - inner.left
  else if (inner.right > outer.right) list.scrollLeft += inner.right - outer.right
}

// Ordem de iniciativa fixa ao lado das equipes. Só o mestre recebe esses dados do servidor.
export default function EncounterTurnOrder({
  encounter,
  participants,
  turnId,
  images,
  mediaScope,
  busy,
  onAdvance,
  onEdit,
}) {
  const root = useRef(null),
    list = useRef(null)
  const waiting = encounter.status === 'waiting'
  const ordered = orderInitiatives(participants)
  const teams = new Map(encounter.teams.map(team => [team.id, team]))
  const showCard = id =>
    reveal(
      root.current?.parentElement.querySelector('.encounter-teams'),
      root.current?.parentElement.querySelector(`[data-participant="${id}"]`),
      // Deixa o nome da equipe à vista em cima do cartão.
      56
    )
  useEffect(() => {
    if (!turnId) return
    reveal(list.current, list.current?.querySelector('[aria-current]'))
    showCard(turnId)
  }, [turnId])
  return (
    <section className="encounter-turns" aria-label="Ordem de iniciativa" ref={root}>
      <header>
        <h3>Iniciativa</h3>
        {onEdit && !waiting && (
          <button
            type="button"
            className="encounter-icon"
            title="Corrigir iniciativas"
            aria-label="Corrigir iniciativas"
            onClick={onEdit}
          >
            <Pencil size={15} aria-hidden="true" />
          </button>
        )}
      </header>
      <ol ref={list}>
        {ordered.map((item, index) => {
          const team = teams.get(item.team_id)
          return (
            <li
              key={item.id}
              aria-current={item.id === turnId ? 'step' : undefined}
              style={{'--team-color': team?.color}}
            >
              <button
                type="button"
                title={team ? `${item.card.name}, ${team.name}` : item.card.name}
                onClick={() => showCard(item.id)}
              >
                <span className="encounter-turns-place">{index + 1}</span>
                <EncounterPortrait
                  small
                  mediaScope={mediaScope}
                  asset={images[item.card.portrait_asset_id]}
                  kind={item.card.portrait_kind}
                />
                <span className="encounter-turns-name">{item.card.name}</span>
                <b aria-label={`Iniciativa ${item.initiative_total ?? 'pendente'}`}>{item.initiative_total ?? '—'}</b>
              </button>
            </li>
          )
        })}
      </ol>
      {waiting
        ? onEdit && (
            <button type="button" className="btn btn-accent" onClick={onEdit}>
              <Pencil size={15} aria-hidden="true" /> Preencher iniciativas
            </button>
          )
        : turnId && (
            <button type="button" className="btn btn-accent" disabled={busy} onClick={onAdvance}>
              <SkipForward size={16} aria-hidden="true" /> Próximo turno
            </button>
          )}
    </section>
  )
}
