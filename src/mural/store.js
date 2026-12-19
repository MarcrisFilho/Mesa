import {applyOp, emptyBase, invert, mergeChange, redoOps, setOp, visibleState, wireOps} from '../domain/mural-state.js'

// Uma instância por janela do mural. Guarda o que o servidor confirmou (base), o que ainda
// está a caminho (pending) e mostra a soma dos dois.
const FAULT = {
  conflict: 'Outra pessoa mexeu nisso antes. O mural ficou com a versão dela.',
  denied: 'O mestre não liberou essa ação para você.',
  locked: 'Este item está travado.',
  missing: 'Este item não está mais disponível.',
  limit: 'O mural chegou ao limite. Apague o que não serve mais.',
  invalid: 'O servidor recusou esta mudança.',
  exists: 'Este item já existe.',
}
const uuid = () => crypto.randomUUID()
const rpcError = error =>
  Object.assign(new Error(error.message || 'Falha no servidor'), {code: error.code, status: error.status})
// Resposta definitiva do banco (P0001, 22023, 42501...) não adianta repetir; queda de rede, sim.
const permanent = error => /^(P0|22|23|42|PGRST[12])/.test(error.code ?? '')

export class MuralStore {
  constructor(client, campaignId, {live = true} = {}) {
    this.client = client
    this.campaignId = campaignId
    this.live = live
    this.base = emptyBase()
    this.pending = []
    this.undoStack = []
    this.redoStack = []
    this.listeners = new Set()
    this.newsListeners = new Set()
    this.seq = 0
    this.at = null
    this.closed = false
    this.stats = {rpc: 0, feed: 0, syncs: 0, latency: []}
    this.state = {
      status: 'loading',
      online: !live,
      role: 'player',
      me: '',
      members: [],
      board: {title: 'Mural do caso', enabled: true},
      rights: {},
      saving: 0,
      notice: null,
      busy: '',
      viewing: null,
      canUndo: false,
      canRedo: false,
      ...visibleState(this.base),
    }
  }
  subscribe = listener => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getState = () => this.state
  onNews = listener => {
    this.newsListeners.add(listener)
    return () => this.newsListeners.delete(listener)
  }
  set(patch) {
    if (this.closed) return
    this.state = {...this.state, ...patch}
    for (const listener of this.listeners) listener()
  }
  refresh(patch = {}) {
    this.set({
      ...visibleState(this.base, this.pending),
      saving: this.pending.length,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      ...patch,
    })
  }
  notify(text, tone = 'info', action) {
    this.set({notice: {id: uuid(), text, tone, action}})
  }

  async rpc(name, args) {
    this.stats.rpc++
    const {data, error} = await this.client.rpc(name, args)
    if (error) throw rpcError(error)
    return data
  }

  async open() {
    if (this.live) this.listen()
    await this.sync({full: true})
  }
  // Uma leitura por vez. Pedido que chega no meio vira uma única repetição.
  sync({full = false} = {}) {
    if (this.syncing) {
      this.syncAgain = true
      this.syncAgainFull ||= full
      return this.syncing
    }
    this.syncing = this.runSync(full).finally(() => {
      this.syncing = null
      if (this.syncAgain && !this.closed) {
        const again = this.syncAgainFull
        this.syncAgain = this.syncAgainFull = false
        void this.sync({full: again})
      }
    })
    return this.syncing
  }
  async runSync(full) {
    this.stats.syncs++
    try {
      const reply = await this.rpc('case_sync', {
        p_campaign: this.campaignId,
        ...(!full && this.at && {p_since: this.at}),
      })
      if (this.closed) return
      if (reply.disabled) {
        this.base = emptyBase()
        this.at = null
        this.refresh({status: 'disabled'})
        return
      }
      this.seq = reply.seq
      this.at = reply.at
      this.receive(
        reply.change,
        {full: Boolean(reply.full)},
        {
          status: 'ready',
          role: reply.role,
          me: reply.me,
          ...(reply.members && {members: reply.members}),
        }
      )
      this.retry = 0
      if (!this.live) this.set({online: true})
    } catch (error) {
      if (this.closed) return
      if (permanent(error)) this.set({status: 'denied', error: error.message})
      else {
        if (this.state.status === 'loading') this.set({status: 'offline'})
        this.retry = Math.min(6, (this.retry ?? 0) + 1)
        clearTimeout(this.retryTimer)
        this.retryTimer = setTimeout(() => this.sync({full}), 1000 * 2 ** this.retry)
      }
    }
  }
  receive(change = {}, {full = false} = {}, patch = {}) {
    const known = this.base.deliveries,
      fresh = full && this.state.status === 'loading' ? [] : (change.deliveries ?? []).filter(d => !known.has(d.id))
    const merged = mergeChange(this.base, change, {full})
    this.base = merged.base
    if (change.board) patch = {...patch, board: change.board, rights: change.board.rights}
    const remote = new Set(
      (change.items ?? []).filter(row => !full && (row.by ?? row.author) !== this.state.me).map(row => row.id)
    )
    this.refresh({...patch, remote})
    const news = {
      deliveries: fresh,
      mentions: full
        ? []
        : (change.comments ?? []).filter(
            c => c.author !== this.state.me && c.mentions?.includes(this.state.me) && c.rev === 1
          ),
    }
    if (news.deliveries.length || news.mentions.length) for (const listener of this.newsListeners) listener(news)
  }

  // ------------------------------------------------------------ tempo real
  listen() {
    const start = async () => {
      const {data} = await this.client.auth.getSession()
      const me = data?.session?.user?.id
      if (!me || this.closed) return
      let first = true
      this.feed = this.client
        .channel('case-feed:' + this.campaignId)
        .on(
          'postgres_changes',
          {event: 'UPDATE', schema: 'public', table: 'case_feed', filter: `key=eq.${me}:${this.campaignId}`},
          event => this.onFeed(event)
        )
        .subscribe(status => {
          if (this.closed) return
          if (status === 'SUBSCRIBED') {
            clearInterval(this.poll)
            this.poll = null
            this.set({online: true})
            // O que aconteceu entre a carga e a assinatura, ou durante a queda.
            if (this.at || !first) void this.sync()
            first = false
          } else if (status !== 'CLOSED') {
            this.set({online: false})
            // Sem Realtime o mural continua: consulta leve enquanto a aba estiver visível.
            this.poll ??= setInterval(() => {
              if (document.visibilityState === 'visible') void this.sync()
            }, 20_000)
          }
        })
    }
    void start()
    this.wake = () => {
      if (document.visibilityState === 'visible' && Date.now() - (this.lastWake ?? 0) > 60_000 && !this.state.online)
        void this.sync()
      this.lastWake = Date.now()
    }
    document.addEventListener('visibilitychange', this.wake)
    this.back = () => {
      void this.flush()
      void this.sync()
    }
    window.addEventListener('online', this.back)
  }
  onFeed(event) {
    const row = event?.new
    this.stats.feed++
    if (!row || event.errors?.length || row.seq === undefined) return void this.sync()
    if (row.seq <= this.seq) return
    if (row.seq !== this.seq + 1 || row.payload?.sync || row.payload?.reset || this.syncing)
      return void this.sync({full: Boolean(row.payload?.reset)})
    this.seq = row.seq
    this.at = row.at
    this.receive(row.payload)
  }

  // ------------------------------------------------------------ escrita
  // Monta as operações a partir do estado na tela; o resultado aparece antes da resposta.
  commit(ops, {undoable = true} = {}) {
    ops = ops.filter(Boolean)
    if (!ops.length || this.state.viewing) return null
    const before = visibleState(this.base, this.pending)
    if (undoable) {
      this.undoStack.push({before, ops})
      if (this.undoStack.length > 80) this.undoStack.shift()
      this.redoStack = []
    }
    for (let n = 0; n < ops.length; n += 300)
      this.pending.push({id: uuid(), me: this.state.me, ops: ops.slice(n, n + 300), undoable})
    this.refresh({remote: new Set()})
    return this.flush()
  }
  add(t, v, id = uuid()) {
    return {t, op: 'add', id, v}
  }
  set_(t, id, patch) {
    const row = this.state[{item: 'items', link: 'links', mark: 'marks', comment: 'comments'}[t]].get(id)
    return row ? setOp(t, row, patch) : null
  }
  undo() {
    const entry = this.undoStack.pop()
    if (!entry) return
    const after = {...entry.before}
    for (const list of ['items', 'links', 'marks', 'comments']) after[list] = new Map(after[list])
    for (const op of entry.ops) applyOp(after, op, this.state.me)
    this.redoStack.push({entry, after})
    void this.commit(invert(entry.before, entry.ops), {undoable: false})
  }
  redo() {
    const next = this.redoStack.pop()
    if (!next) return
    const ops = redoOps(next.after, next.entry.ops)
    this.undoStack.push(next.entry)
    void this.commit(ops, {undoable: false})
  }
  flush() {
    this.flushing ??= this.runFlush().finally(() => {
      this.flushing = null
    })
    return this.flushing
  }
  async runFlush() {
    clearTimeout(this.flushTimer)
    while (this.pending.length && !this.closed) {
      const batch = this.pending[0],
        started = performance.now()
      let reply
      try {
        reply = await this.rpc('case_apply', {p_campaign: this.campaignId, p_op: batch.id, p_ops: wireOps(batch.ops)})
      } catch (error) {
        if (this.closed) return
        if (permanent(error)) {
          this.pending.shift()
          this.refresh()
          this.notify(error.message, 'error')
          continue
        }
        // Mesmo op_id na próxima tentativa: se o servidor já gravou, não grava de novo.
        this.tries = Math.min(5, (this.tries ?? 0) + 1)
        this.set({unsent: true})
        this.flushTimer = setTimeout(() => this.flush(), 800 * 2 ** this.tries)
        return
      }
      this.tries = 0
      this.stats.latency.push(performance.now() - started)
      this.pending.shift()
      const faults = [...new Set((reply.results ?? []).map(r => r.error).filter(Boolean))]
      if (reply.seq === this.seq + 1) {
        this.seq = reply.seq
        this.at = reply.at
      }
      this.receive(reply.change, {}, {unsent: false})
      if (faults.length) {
        this.notify(FAULT[faults[0]] ?? FAULT.invalid, 'warn')
        void this.sync()
      } else if (reply.repeated) void this.sync()
    }
  }

  // ------------------------------------------------------------ ver como jogador
  async viewAs(id) {
    if (!id) {
      this.base = this.ownBase ?? this.base
      this.ownBase = null
      this.refresh({viewing: null, role: 'master', me: this.ownMe, rights: this.state.board.rights ?? {}})
      void this.sync()
      return
    }
    await this.flush()
    const reply = await this.rpc('case_sync', {p_campaign: this.campaignId, p_as: id})
    this.ownBase ??= this.base
    this.ownMe ??= this.state.me
    const {base} = mergeChange(emptyBase(), reply.change, {full: true})
    this.set({...visibleState(base), viewing: id, role: 'player', me: id, rights: {}})
  }

  close() {
    this.closed = true
    clearTimeout(this.retryTimer)
    clearTimeout(this.flushTimer)
    clearInterval(this.poll)
    if (this.feed) void this.client.removeChannel(this.feed)
    if (this.wake) document.removeEventListener('visibilitychange', this.wake)
    if (this.back) window.removeEventListener('online', this.back)
    this.listeners.clear()
    this.newsListeners.clear()
  }
}
