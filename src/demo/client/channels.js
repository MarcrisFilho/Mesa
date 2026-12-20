// Avisos em tempo real da demo: os eventos da sessão chegam aos componentes com o mesmo formato
// do Realtime, sem sair desta página.
export function createChannels(session, me) {
  const open = new Set()
  session.onEvents(events => {
    for (const event of events)
      for (const room of [...open]) {
        if (event.type === 'db') room.change(event.table, event.eventType, event.row)
        else if (event.type === 'feed')
          room.change('case_feed', 'UPDATE', {seq: event.seq, at: event.at, payload: event.payload})
      }
  })
  function channel(topic) {
    const handlers = [],
      present = {}
    let live = false
    const room = {
      topic,
      on(kind, filter, handler) {
        handlers.push({kind, filter, handler})
        return room
      },
      subscribe(done) {
        live = true
        open.add(room)
        queueMicrotask(() => live && done?.('SUBSCRIBED'))
        return room
      },
      change(table, eventType, row) {
        for (const {kind, filter, handler} of handlers)
          if (kind === 'postgres_changes' && filter.table === table && ['*', eventType].includes(filter.event))
            handler({eventType, new: structuredClone(row), old: {}, errors: null})
      },
      async track(value) {
        present[me()] = [value]
        for (const {kind, handler} of handlers) if (kind === 'presence') handler()
        return 'ok'
      },
      presenceState: () => present,
      send: async () => 'ok',
      async unsubscribe() {
        live = false
        open.delete(room)
        return 'ok'
      },
    }
    return room
  }
  return {channel, removeChannel: async room => room?.unsubscribe(), getChannels: () => [...open]}
}
