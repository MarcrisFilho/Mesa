// Canal efêmero: presença, seleção, sinais, câmera seguida e cursores. Nada é gravado e nada
// daqui muda o mural. Se este canal cair, a colaboração continua pelo case_feed.
const throttle = (wait, send) => {
  let timer = null,
    last = 0,
    latest
  const run = value => {
    latest = value
    const rest = wait - (Date.now() - last)
    if (rest <= 0) {
      last = Date.now()
      send(latest)
    } else
      timer ??= setTimeout(() => {
        timer = null
        last = Date.now()
        send(latest)
      }, rest)
  }
  run.cancel = () => clearTimeout(timer)
  return run
}

export class MuralChannel {
  constructor(client, campaignId, me) {
    this.client = client
    this.me = me
    this.topic = 'case:' + campaignId
    this.people = new Map()
    this.listeners = new Set()
    this.signals = new Set()
    this.snapshot = {online: [], selections: {}, cursors: {}, followers: [], following: null, ready: false}
    this.sent = 0
    this.sendSelection = throttle(500, value => this.send('sel', value))
    this.sendCamera = throttle(500, value => this.send('cam', value))
    this.sendCursor = throttle(500, value => this.send('cur', value))
  }
  subscribe = listener => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getState = () => this.snapshot
  onSignal = listener => {
    this.signals.add(listener)
    return () => this.signals.delete(listener)
  }
  set(patch) {
    this.snapshot = {...this.snapshot, ...patch}
    for (const listener of this.listeners) listener()
  }
  async open() {
    await this.client.realtime.setAuth()
    if (this.closed) return
    this.channel = this.client
      .channel(this.topic, {config: {private: true, broadcast: {self: false}, presence: {key: this.me}}})
      .on('presence', {event: 'sync'}, () => {
        const online = Object.keys(this.channel.presenceState())
        const keep = entries => Object.fromEntries(Object.entries(entries).filter(([id]) => online.includes(id)))
        this.set({
          online,
          selections: keep(this.snapshot.selections),
          cursors: keep(this.snapshot.cursors),
          followers: this.snapshot.followers.filter(id => online.includes(id)),
          following: online.includes(this.snapshot.following) ? this.snapshot.following : null,
        })
      })
      .on('broadcast', {event: 'm'}, ({payload}) => this.receive(payload))
      .subscribe(status => {
        if (this.closed) return
        this.set({ready: status === 'SUBSCRIBED'})
        if (status === 'SUBSCRIBED') void this.channel.track({})
      })
  }
  send(type, value) {
    if (!this.snapshot.ready || this.closed) return
    this.sent++
    void this.channel.send({type: 'broadcast', event: 'm', payload: {t: type, u: this.me, ...value}})
  }
  receive(message) {
    const {t, u} = message ?? {}
    if (!u || u === this.me) return
    if (t === 'sel')
      this.set({
        selections: {...this.snapshot.selections, [u]: {ids: (message.ids ?? []).slice(0, 60), busy: message.busy}},
      })
    else if (t === 'cur')
      this.set({cursors: {...this.snapshot.cursors, [u]: {x: message.x, y: message.y, at: Date.now()}}})
    else if (t === 'follow') {
      const others = this.snapshot.followers.filter(id => id !== u)
      this.set({followers: message.to === this.me ? [...others, u] : others})
      if (message.to === this.me) for (const listener of this.signals) listener({t: 'followed', u})
    } else if (t === 'cam') {
      if (this.snapshot.following === u) for (const listener of this.signals) listener(message)
    } else if (t === 'ping' || t === 'call') for (const listener of this.signals) listener(message)
  }
  // Só sai seleção de item que todos podem ver: a de uma pista secreta não vira pista.
  select(ids, busy = false) {
    if (this.snapshot.online.length > 1) this.sendSelection({ids: ids.slice(0, 60), ...(busy && {busy: true})})
  }
  camera(view) {
    if (this.snapshot.followers.length) this.sendCamera(view)
  }
  cursor(point) {
    if (this.snapshot.online.length > 1) this.sendCursor(point)
  }
  ping(point) {
    if (Date.now() - (this.lastPing ?? 0) < 700) return false
    this.lastPing = Date.now()
    this.send('ping', point)
    return true
  }
  call(view) {
    if (Date.now() - (this.lastCall ?? 0) < 4000) return false
    this.lastCall = Date.now()
    this.send('call', view)
    return true
  }
  follow(id) {
    this.set({following: id})
    this.send('follow', {to: id})
  }
  close() {
    this.closed = true
    for (const send of [this.sendSelection, this.sendCamera, this.sendCursor]) send.cancel()
    if (this.channel) void this.client.removeChannel(this.channel)
    this.listeners.clear()
    this.signals.clear()
  }
}
