import {useEffect, useMemo, useState} from 'react'
import {campaignClockEnabled, createCampaignClock} from '../../lib/campaign-clock.js'

const START = Object.freeze({value: null, loaded: false, saving: false, issue: ''})
const OFF = Object.freeze({...START, enabled: false})

// Quem chama avisa a hora de ler (`reload`, `notify`): o calendário usa o canal de cenas, sem canal próprio.
export default function useCampaignClock(client, campaignId) {
  const [state, setState] = useState(START)
  const store = useMemo(() => {
    if (!campaignClockEnabled) return null
    let current = null
    const live = () => (current ??= createCampaignClock({client, campaignId, onChange: setState}))
    return {
      reload: () => void live().reload(),
      notify: event => live().notify(event),
      edit: value => live().edit(value),
      flush: () => void live().flush(),
      close() {
        current?.close()
        current = null
      },
    }
  }, [client, campaignId])
  useEffect(() => {
    setState(START)
    return () => store?.close()
  }, [store])
  return useMemo(() => (store ? {...state, ...store, enabled: true} : OFF), [state, store])
}
