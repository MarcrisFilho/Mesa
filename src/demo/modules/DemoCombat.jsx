import {useState} from 'react'
import {ListOrdered, Play, SkipForward, Swords, X} from 'lucide-react'
import {useDemo} from '../context.js'

const d20 = () => 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 20)

// Versão local da iniciativa: a rolagem de Lia usa a ficha dela, a do vigia é um d20 simples.
export default function DemoCombat({master}) {
  const {case: state, client, perform} = useDemo()
  const {combat, ids} = state
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const run = async action => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }
  const start = () =>
    run(async () => {
      const {data, error: refused} = await client.functions.invoke('dice-roll', {
        body: {
          command_id: crypto.randomUUID(),
          type: 'skill',
          skill_id: 'iniciativa',
          character_id: ids.character,
          campaign_id: ids.campaign,
          visibility: 'campaign',
        },
      })
      if (refused) throw new Error('A iniciativa não foi rolada. Tente de novo.')
      const order = [
        {id: 'lia', name: 'Lia Campos', total: data.result.total},
        {id: 'vigia', name: 'Vigia da estação', total: d20()},
      ].sort((a, b) => b.total - a.total)
      await perform('combat.start', {order})
    })
  const passed = combat.turn > 0 || combat.round > 1
  return (
    <section className="tt-encounter-sidebar demo-combat" aria-label="Combate">
      <h2>
        <Swords size={20} aria-hidden="true" /> Combate
      </h2>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {combat.status === 'active' ? (
        <div className="tt-encounter-summary">
          <h3>Barulho na porta</h3>
          <p role="status">
            <strong>Rodada {combat.round}</strong> · Vez de {combat.order[combat.turn].name}
          </p>
          <ol className="demo-order" aria-label="Ordem de iniciativa">
            {combat.order.map((item, index) => (
              <li key={item.id} aria-current={index === combat.turn ? 'true' : undefined}>
                <ListOrdered size={14} aria-hidden="true" />
                <span>{item.name}</span>
                <b>{item.total}</b>
              </li>
            ))}
          </ol>
          {master && (
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-outline"
                data-demo={passed ? undefined : 'combate'}
                disabled={busy}
                onClick={() => void run(() => perform('combat.next'))}
              >
                <SkipForward size={16} aria-hidden="true" /> Próximo turno
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                data-demo={passed ? 'combate' : undefined}
                disabled={busy}
                onClick={() => void run(() => perform('combat.end'))}
              >
                <X size={16} aria-hidden="true" /> Encerrar combate
              </button>
            </div>
          )}
        </div>
      ) : master ? (
        <div className="tt-encounter-summary">
          <h3>Barulho na porta</h3>
          <p>2 equipes · 2 participantes: Lia Campos e um vigia da estação.</p>
          <button
            type="button"
            className="btn btn-accent"
            data-demo="combate"
            disabled={busy}
            onClick={() => void start()}
          >
            <Play size={15} aria-hidden="true" /> Iniciar combate
          </button>
        </div>
      ) : (
        <p className="encounter-empty">Sem combate ativo.</p>
      )}
      <p className="demo-simulated">Combate simulado: no MESA o mestre também usa NPCs, criaturas, dano e condições.</p>
    </section>
  )
}
