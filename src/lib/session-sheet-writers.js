import {SheetWriteCoordinator} from './sheet-write-coordinator.js'

export function createSessionSheetWriters() {
  const sessions = new Map(),
    listeners = new Set()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  function acquire(scope, key, options) {
    const id = JSON.stringify([scope, ...key])
    if (sessions.has(id)) return sessions.get(id)
    const views = new Set()
    const writer = new SheetWriteCoordinator({
      ...options,
      onChange(snapshot) {
        options.onChange?.(snapshot)
        for (const view of views) view(snapshot)
        notify()
      },
    })
    const entry = {
      scope,
      key,
      writer,
      views,
      subscribe(view) {
        views.add(view)
        view(writer.snapshot())
        return () => {
          views.delete(view)
          if (!views.size && writer.pending) writer.schedule(0)
          notify()
        }
      },
    }
    sessions.set(id, entry)
    return entry
  }
  return {
    acquire,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    hasPending: scope =>
      [...sessions.values()].some(entry => (scope === undefined || entry.scope === scope) && entry.writer.pending),
    failed: scope =>
      [...sessions.values()].filter(entry => entry.scope === scope && !entry.views.size && entry.writer.error),
    retry(scope) {
      for (const entry of sessions.values()) if (entry.scope === scope && entry.writer.blocked) entry.writer.retry()
    },
    close(scope) {
      for (const [id, entry] of sessions)
        if (entry.scope === scope) {
          sessions.delete(id)
          entry.writer.dispose()
        }
      notify()
    },
  }
}

export const sessionSheetWriters = createSessionSheetWriters()
