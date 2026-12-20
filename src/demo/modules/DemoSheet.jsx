import {useCallback, useState} from 'react'
import CharacterSheet from '../../components/character/CharacterSheet.jsx'
import {TICKET_NAME} from '../case/lia.js'
import {useDemo} from '../context.js'
import DocumentDialog from './DocumentDialog.jsx'

// A ficha real do MESA com a agente de treino. Abrir o bilhete ou uma habilidade vira um fato
// do caso: a abertura é confirmada pelo próprio item da lista.
export default function DemoSheet({campaign = false, onBack}) {
  const {client, perform, session, case: state} = useDemo()
  const [row, setRow] = useState(() => session.state.case.sheet),
    [generation, setGeneration] = useState(0),
    [ticket, setTicket] = useState(false)
  const master = campaign && state.role === 'master'
  const onToggle = useCallback(
    event => {
      const entry = event.target
      if (!entry.open || !entry.matches('.kit-entry')) return
      if (entry.querySelector('summary strong')?.textContent.includes(TICKET_NAME)) {
        setTicket(true)
        void perform('ticket.open')
      } else if (entry.closest('[id$="-panel-abilities"]')) void perform('signal', {type: 'ability.opened'})
    },
    [perform]
  )
  return (
    <div className="demo-sheet" onToggleCapture={onToggle}>
      <CharacterSheet
        key={generation + ':' + master}
        row={row}
        table="characters"
        client={client}
        editable
        canAct
        campaignId={campaign ? state.ids.campaign : undefined}
        campaignMaster={master}
        backTo="/demo/areas"
        onBack={onBack}
        onReload={() => {
          setRow(session.state.case.sheet)
          setGeneration(value => value + 1)
        }}
        onDeleted={() => {}}
      />
      {ticket && <DocumentDialog kind="ticket" onClose={() => setTicket(false)} />}
    </div>
  )
}
