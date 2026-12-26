import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {
  SEEN_LIFE,
  createPresentationCommands,
  createPresentationFeed,
  createTvLink,
  presentationEnabled,
} from '../../lib/presentation.js'

const IDLE = {status: 'loading', view: null, control: null}

/**
 * Lado do mestre. Fechado, lê só o estado de controle (uma linha) para o selo "no ar"; aberto, lê
 * também a projeção que a TV recebe.
 */
export default function usePresentation({client, campaignId, master, open}) {
  const enabled = Boolean(master && campaignId && presentationEnabled(campaignId))
  const [state, setState] = useState(IDLE),
    [command, setCommand] = useState({busy: false, issue: '', camera: null}),
    [screens, setScreens] = useState([])
  const feed = useRef(null),
    tvLink = useRef(null),
    latest = useRef(IDLE)
  useEffect(() => {
    if (!enabled) return
    const current = createPresentationFeed({
      client,
      campaignId,
      view: open,
      control: true,
      onChange: next => {
        latest.current = next
        setState(next)
      },
    })
    feed.current = current
    return () => current.close()
  }, [client, campaignId, enabled, open])
  const commands = useMemo(
    () =>
      enabled
        ? createPresentationCommands({
            client,
            campaignId,
            getControl: () => latest.current.control,
            adopt: data => feed.current.adopt(data),
            refresh: () => feed.current.refresh(),
            onState: setCommand,
          })
        : null,
    [client, campaignId, enabled]
  )
  useEffect(() => () => commands?.close(), [commands])
  const session = state.control?.active ? state.control.session : ''
  useEffect(() => {
    if (!session || !open) return
    const fresh = list => list.filter(item => Date.now() - item.at < SEEN_LIFE)
    const link = createTvLink({
      client,
      session,
      onSeen: seen => setScreens(list => [...fresh(list).filter(item => item.tv !== seen.tv), seen]),
    })
    tvLink.current = link
    const timer = setInterval(() => setScreens(list => (fresh(list).length === list.length ? list : fresh(list))), 5000)
    return () => {
      clearInterval(timer)
      link.close()
      tvLink.current = null
      setScreens([])
    }
  }, [client, session, open])
  const clear = useCallback(() => setCommand(known => ({...known, issue: ''})), [])
  // O gesto vai para a TV na hora; o banco guarda só onde ele parou.
  const frame = useCallback(
    next => {
      tvLink.current?.steer(next)
      commands?.frame(next)
    },
    [commands]
  )
  return {enabled, frame, ...state, ...command, commands, screens, clearIssue: clear}
}
