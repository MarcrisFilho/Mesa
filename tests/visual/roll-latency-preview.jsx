import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import DicePanel from '../../src/components/character/DicePanel.jsx'
import {RollToast} from '../../src/components/character/RollFeedback.jsx'
import '../../src/styles.css'
import '../../src/theme.css'
import '../../src/pages/tabletop.css'

const delay = Number(new URLSearchParams(location.search).get('delay') ?? 120)
const client = {
  from: () => {
    const query = {
      select: () => query,
      order: () => query,
      limit: () => query,
      eq: () => query,
      then: resolve => resolve({data: [], error: null}),
    }
    return query
  },
  channel: () => {
    const channel = {on: () => channel, subscribe: () => channel}
    return channel
  },
  removeChannel: async () => {},
  functions: {
    invoke: async (_name, {body}) => {
      await new Promise(resolve => setTimeout(resolve, delay))
      return {
        data: {
          id: crypto.randomUUID(),
          command_id: body.command_id,
          created_at: new Date().toISOString(),
          result: {
            name: 'Rolagem manual',
            type: 'manual',
            total: 17,
            dice: [{sides: 20, value: 17, selected: true, sign: 1}],
            expression: body.expression,
            details: {},
          },
        },
        error: null,
        response: {
          headers: new Headers({
            'Server-Timing': 'auth;dur=15, read;dur=20, compute;dur=1, write;dur=25, total;dur=61',
          }),
        },
      }
    },
  },
}
function Preview() {
  const [notice, setNotice] = useState(null)
  return (
    <div className="shell-tabletop" style={{minHeight: '100dvh', padding: 24}}>
      <div className="tt-right-sidebar" style={{width: 320, height: 'min(760px,calc(100dvh - 48px))', margin: 'auto'}}>
        <div className="tt-right-heading">
          <strong>MESA DE JOGO</strong>
        </div>
        <div className="tt-side-content">
          <DicePanel
            client={client}
            campaignId="preview"
            tabletop
            onRoll={event => setNotice({...event, shownAt: Date.now()})}
          />
        </div>
      </div>
      <RollToast notice={notice} onDismiss={() => setNotice(null)} />
      <pre id="roll-metrics" style={{position: 'fixed', left: 12, bottom: 12, fontSize: 12}} />
    </div>
  )
}
createRoot(document.getElementById('root')).render(<Preview />)
setInterval(() => {
  const output = document.getElementById('roll-metrics')
  if (output) output.textContent = JSON.stringify(window.__mesaRollTimings?.at(-1) ?? null)
}, 20)
