import {useEffect, useState} from 'react'
import {sessionSheetWriters} from '../lib/session-sheet-writers.js'

export default function SheetSaveNotices({scope}) {
  const [failed, setFailed] = useState([])
  useEffect(() => {
    let listening = false
    const online = () => sessionSheetWriters.retry(scope)
    const before = event => {
      if (sessionSheetWriters.hasPending(scope)) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    const refresh = () => {
      setFailed(sessionSheetWriters.failed(scope))
      const pending = sessionSheetWriters.hasPending(scope)
      if (pending === listening) return
      listening = pending
      if (pending) window.addEventListener('beforeunload', before)
      else window.removeEventListener('beforeunload', before)
    }
    const unlisten = sessionSheetWriters.subscribe(refresh)
    refresh()
    window.addEventListener('online', online)
    return () => {
      unlisten()
      window.removeEventListener('online', online)
      window.removeEventListener('beforeunload', before)
    }
  }, [scope])
  if (!failed.length) return null
  return (
    <aside
      className="notice notice-error"
      role="alert"
      style={{position: 'fixed', bottom: '1rem', right: '1rem', zIndex: 1200}}
    >
      Uma alteração ficou pendente. Reabra a ficha para revisar o rascunho.
      {failed.some(({writer}) => !writer.conflict) && (
        <button type="button" className="btn btn-outline" onClick={() => sessionSheetWriters.retry(scope)}>
          Tentar novamente
        </button>
      )}
    </aside>
  )
}
