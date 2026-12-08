import {changeCurrent} from '../domain/rules/character-calculations.js'
const sameSheetContent = (a, b) =>
  a.sheet_data && b.sheet_data
    ? a.name === b.name && a.concept === b.concept && a.notes === b.notes && sameJson(a.sheet_data, b.sheet_data)
    : sameJson(a.data, b.data)
const withoutResourceCurrents = row => {
  const sheet = structuredClone(row.sheet_data)
  for (const resource of Object.values(sheet.resources ?? {})) if (resource) delete resource.current
  return JSON.stringify([row.name, row.concept, row.notes, sheet])
}
const resourceOnlyChange = (a, b) => withoutResourceCurrents(a) === withoutResourceCurrents(b)

function sameJson(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && a.length !== b.length) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
}

// One writer per sheet in the authenticated session. Field snapshots and resource commands share a queue;
// each resource retry keeps its command ID so an uncertain response stays idempotent.
export class SheetWriteCoordinator {
  constructor({row, draft, prepare, save, load, act, adapt, onChange, onSaved, delay = 450}) {
    Object.assign(this, {base: row, draft, prepare, save, load, act, adapt, onChange, onSaved, delay})
    this.dirty = false
    this.queue = []
    this.busy = false
    this.blocked = false
    this.conflict = false
    this.error = ''
    this.sequence = 0
    this.timer = null
    this.closed = false
    this.pauseCount = 0
    this.waiters = []
    this.external = Promise.resolve()
    this.externalCount = 0
    this.refreshNeeded = false
  }
  get writesPending() {
    return Boolean(this.dirty || this.queue.length || this.busy)
  }
  get pending() {
    return Boolean(this.writesPending || this.pauseCount || this.externalCount)
  }
  snapshot() {
    return {
      base: this.base,
      draft: this.draft,
      dirty: this.dirty,
      queue: [...this.queue],
      busy: this.busy,
      pending: this.pending,
      error: this.error,
      conflict: this.conflict,
      status: this.error ? 'error' : this.writesPending ? 'saving' : 'saved',
    }
  }
  emit() {
    if (this.closed) return
    this.onChange(this.snapshot())
    if (this.blocked || this.conflict) {
      for (const waiter of this.waiters.splice(0)) waiter.reject(new Error(this.error))
    } else if (!this.writesPending && !this.refreshNeeded) {
      for (const waiter of this.waiters.splice(0)) waiter.resolve()
    }
  }
  edit(fn, {immediate = false} = {}) {
    if (this.closed) return
    const next = structuredClone(this.draft)
    fn(next)
    if (sameJson(this.draft, next)) return
    this.draft = next
    this.dirty = true
    this.sequence++
    if (!this.conflict) {
      this.error = ''
      this.blocked = false
      this.schedule(immediate ? 0 : this.delay)
    }
    this.emit()
  }
  projectResources(instances = []) {
    let sheet = this.draft.sheet_data
    for (const op of this.queue) sheet = changeCurrent(sheet, op.key, op.delta, {instances})
    return Object.fromEntries(Object.entries(sheet.resources).map(([key, value]) => [key, value.current]))
  }
  enqueueResource(key, delta, reason, instances = []) {
    if (this.closed || this.conflict || this.blocked)
      throw new Error('Resolva o erro de salvamento antes de alterar recursos.')
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000000)
      throw new Error('Ajuste de recurso inválido.')
    const op = {command_id: crypto.randomUUID(), key, delta, reason}
    this.queue.push(op)
    try {
      this.projectResources(instances)
    } catch (cause) {
      this.queue.pop()
      throw cause
    }
    this.emit()
    this.schedule(0)
    return op
  }
  schedule(delay = 0) {
    clearTimeout(this.timer)
    if (!this.closed && !this.blocked && !this.conflict)
      this.timer = setTimeout(() => {
        void this.pump()
      }, delay)
  }
  async pump() {
    if (this.closed || this.busy || this.blocked || this.conflict || this.pauseCount) return
    if (!this.writesPending && !this.refreshNeeded) return
    this.busy = true
    this.emit()
    try {
      if (this.refreshNeeded) {
        const latest = await this.load()
        if (this.closed) return
        this.refreshNeeded = false
        if (!this.rebase(latest, {local: true})) return
      } else if (this.dirty) {
        const snapshot = structuredClone(this.draft),
          sequence = this.sequence,
          prior = this.base
        const payload = this.prepare(snapshot, prior)
        const changed = Object.entries(payload).some(([key, value]) => !sameJson(value, prior[key]))
        const saved = changed ? await this.save(prior, payload) : prior
        if (this.closed) return
        this.base = saved
        if (changed) this.onSaved?.(saved)
        if (sequence === this.sequence) {
          this.draft = this.adapt(saved)
          this.dirty = false
        } else {
          // Keep edits made while the request was in flight; the next pass saves them.
          for (const [key, resource] of Object.entries(saved.sheet_data?.resources ?? {}))
            if (
              this.draft.sheet_data?.resources?.[key] &&
              sameJson(snapshot.sheet_data?.resources?.[key], this.draft.sheet_data.resources[key])
            )
              this.draft.sheet_data.resources[key] = structuredClone(resource)
        }
      } else {
        const op = this.queue[0]
        let result
        try {
          result = await this.act(op)
        } catch (cause) {
          // A resposta pode ter se perdido após o commit, ou outra sessão pode
          // ter avançado a revisão. O mesmo ID torna o reenvio seguro.
          let latest
          if (this.closed) return
          try {
            latest = await this.load()
          } catch {
            throw cause
          }
          if (this.closed) return
          if (latest.revision <= this.base.revision) throw cause
          if (!this.rebase(latest)) throw new Error(this.error)
          result = await this.act(op)
        }
        if (this.closed) return
        if (!result?.id) throw new Error('Ação não confirmada. Tente novamente com o mesmo comando.')
        const current = this.base.sheet_data.resources?.[op.key]?.current
        const revision = Number(result.resulting_revision)
        const canPatch =
          Number.isSafeInteger(revision) &&
          revision === this.base.revision + 1 &&
          Number(result.before_value) === current &&
          Number.isFinite(Number(result.after_value))
        const saved = canPatch
          ? {
              ...this.base,
              revision,
              sheet_data: {
                ...this.base.sheet_data,
                resources: {
                  ...this.base.sheet_data.resources,
                  [op.key]: {...this.base.sheet_data.resources[op.key], current: Number(result.after_value)},
                },
              },
            }
          : await this.load()
        if (this.closed) return
        if (!saved) throw new Error('Ação confirmada, mas a ficha não pôde ser recarregada.')
        const prior = this.base
        this.base = saved
        if (!this.dirty) this.draft = this.adapt(saved)
        else {
          if (
            saved.revision > prior.revision + 1 &&
            JSON.stringify(saved.sheet_data) !== JSON.stringify(prior.sheet_data)
          )
            this.fail('A ficha também mudou em outra sessão. Exporte o rascunho e recarregue antes de salvar.', true)
          for (const [key, resource] of Object.entries(saved.sheet_data.resources ?? {}))
            if (this.draft.sheet_data.resources?.[key]) this.draft.sheet_data.resources[key].current = resource.current
        }
        this.queue.shift()
        this.onSaved?.(saved)
      }
      if (!this.conflict) this.error = ''
    } catch (cause) {
      if (!this.closed)
        this.fail(cause.message ?? 'Não foi possível salvar.', this.conflict || cause.name === 'RevisionConflict')
    } finally {
      this.busy = false
      this.emit()
      if (!this.blocked && !this.conflict && (this.writesPending || this.refreshNeeded)) this.schedule(0)
    }
  }
  fail(message, conflict = false) {
    this.error = message
    this.blocked = true
    this.conflict = conflict
    this.emit()
  }
  requireRefresh() {
    if (this.closed) return
    this.refreshNeeded = true
    this.schedule(0)
  }
  retry() {
    if (this.conflict) return
    this.blocked = false
    this.error = ''
    this.emit()
    this.schedule(0)
  }
  flush() {
    if (this.blocked || this.conflict) return Promise.reject(new Error(this.error))
    if (!this.writesPending && !this.refreshNeeded) return Promise.resolve()
    return new Promise((resolve, reject) => {
      this.waiters.push({resolve, reject})
      this.schedule(0)
    })
  }
  discard({includeResourceCommands = false} = {}) {
    if (this.busy || this.externalCount || this.pauseCount || (this.queue.length && !includeResourceCommands))
      return false
    clearTimeout(this.timer)
    if (this.dirty) this.draft = this.adapt(this.base)
    this.queue.length = 0
    this.dirty = false
    this.blocked = false
    this.conflict = false
    this.error = ''
    this.emit()
    return true
  }
  pause() {
    this.pauseCount++
    return () => {
      this.pauseCount = Math.max(0, this.pauseCount - 1)
      if (this.writesPending || this.refreshNeeded) this.schedule(0)
    }
  }
  runExternal(work) {
    this.externalCount++
    const result = this.external
      .then(async () => {
        if (this.closed) throw new Error('Sessão da ficha encerrada.')
        await this.flush()
        if (this.closed) throw new Error('Sessão da ficha encerrada.')
        const release = this.pause()
        try {
          return await work()
        } finally {
          release()
        }
      })
      .finally(() => {
        this.externalCount--
        this.emit()
      })
    this.external = result.catch(() => {})
    return result
  }
  rebase(saved, {local = false} = {}) {
    if (this.closed) return false
    if (saved.revision <= this.base.revision) return true
    if (!sameSheetContent(saved, this.base)) {
      if (this.dirty || this.queue.length || (this.busy && !local)) {
        if (
          !this.draft.sheet_data ||
          !saved.sheet_data ||
          !this.base.sheet_data ||
          !resourceOnlyChange(saved, this.base) ||
          Object.keys(saved.sheet_data.resources ?? {}).some(
            key => this.draft.sheet_data.resources?.[key]?.current !== this.base.sheet_data.resources?.[key]?.current
          )
        ) {
          this.fail('A ficha mudou em outra sessão. Exporte o rascunho e recarregue para comparar.', true)
          return false
        }
        for (const [key, resource] of Object.entries(saved.sheet_data.resources ?? {}))
          this.draft.sheet_data.resources[key].current = resource.current
        this.base = saved
        this.emit()
        return true
      }
      this.base = saved
      this.draft = this.adapt(saved)
      this.emit()
      return true
    }
    this.base = saved
    if (!this.dirty && !this.queue.length) this.draft = this.adapt(saved)
    this.emit()
    return true
  }
  dispose() {
    this.closed = true
    clearTimeout(this.timer)
    for (const waiter of this.waiters.splice(0)) waiter.reject(new Error('Ficha fechada.'))
  }
}
