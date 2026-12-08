import {useEffect, useState} from 'react'
import {currentQueryIdentity} from '../../lib/query-cache.js'
import {sessionSheetWriters} from '../../lib/session-sheet-writers.js'

export default function useSessionSheetWriter(key, options) {
  const [entry] = useState(() => sessionSheetWriters.acquire(currentQueryIdentity(), key, options))
  const [view, setView] = useState(() => entry.writer.snapshot())
  useEffect(() => entry.subscribe(setView), [entry])
  useEffect(() => {
    if (options.row.revision > entry.writer.base.revision && !entry.writer.pending) entry.writer.rebase(options.row)
  }, [entry, options.row, view.pending])
  return [entry.writer, view]
}
