import {createContext, useContext, useEffect, useRef, useSyncExternalStore} from 'react'

export const DemoContext = createContext(null)

// Sessão, caso e guia desta janela, com as ações que as telas usam.
export function useDemo() {
  const demo = useContext(DemoContext)
  const view = useSyncExternalStore(demo.session.subscribe, demo.session.getSnapshot)
  return {...demo, ...view, case: view.state.case, guide: view.state.guide}
}

// Chama a versão mais nova do tratador a cada fato confirmado.
export function useDemoEvents(handler) {
  const {session} = useContext(DemoContext)
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => session.onEvents(events => events.forEach(event => latest.current(event))), [session])
}
