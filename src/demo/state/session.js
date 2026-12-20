import {createState, perform, validState} from './reducer.js'
import {connectChild, connectHost} from './windows.js'

const KEY = 'mesa-demo'
const WAIT = 1200

const environment = {uuid: () => crypto.randomUUID(), now: () => new Date().toISOString()}

// Guarda mínima por aba. Sem sessionStorage (modo privado, cota), a memória basta.
function tabStorage() {
  let memory = null
  return {
    read() {
      try {
        return JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
      } catch {
        return memory
      }
    },
    write(state) {
      memory = state
      try {
        sessionStorage.setItem(KEY, JSON.stringify(state))
      } catch {
        /* Fica só em memória. */
      }
    },
    clear() {
      memory = null
      try {
        sessionStorage.removeItem(KEY)
      } catch {
        /* Nada guardado. */
      }
    },
  }
}

// A sessão da demo nesta janela. A página principal é a dona do estado. A janela do mural pede
// as mudanças a ela e, se ficar sozinha, continua por conta própria.
export class DemoSession {
  constructor({storage = tabStorage(), env = environment, host = globalThis.window} = {}) {
    this.storage = storage
    this.env = env
    this.window = host
    this.listeners = new Set()
    this.eventListeners = new Set()
    this.waiting = new Map()
    this.child = {open: false, blocked: false}
    const saved = storage.read()
    this.resumed = validState(saved)
    this.state = this.resumed ? saved : createState(env)
    this.snapshot = this.view()
  }

  // ------------------------------------------------------------ leitura
  view() {
    return {state: this.state, child: this.child, role: this.parent ? 'child' : 'host', linked: Boolean(this.linked)}
  }
  subscribe = listener => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getSnapshot = () => this.snapshot
  onEvents = listener => {
    this.eventListeners.add(listener)
    return () => this.eventListeners.delete(listener)
  }
  changed() {
    this.snapshot = this.view()
    for (const listener of [...this.listeners]) listener()
  }
  accept(state, events = []) {
    this.state = state
    if (!this.left) this.storage.write(state)
    this.changed()
    if (events.length) for (const listener of [...this.eventListeners]) listener(events)
  }

  // ------------------------------------------------------------ escrita
  perform = async (name, args) => {
    if (this.parent && this.linked) {
      const reply = await this.ask(name, args)
      if (reply) {
        if (reply.error) throw Object.assign(new Error(reply.error.message), {code: reply.error.code})
        return reply.result
      }
      // A página principal sumiu. O mural segue com o que já tinha.
      this.linked = false
      this.changed()
    }
    return this.apply(name, args)
  }
  apply(name, args) {
    const {state, result, events} = perform(this.state, name, args, this.env)
    this.accept(state, events)
    this.peer?.send({type: 'state', state, events})
    return result
  }
  ask(name, args) {
    const id = this.env.uuid()
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        resolve(null)
      }, WAIT)
      this.waiting.set(id, reply => {
        clearTimeout(timer)
        this.waiting.delete(id)
        resolve(reply)
      })
      if (!this.parent.send({type: 'do', id, name, args})) this.waiting.get(id)?.(null)
    })
  }

  // ------------------------------------------------------------ janelas
  start() {
    const child = connectChild(this)
    if (child) {
      this.parent = child
      this.linked = true
    } else this.peer = connectHost(this)
    this.changed()
    return () => this.stop()
  }
  stop() {
    this.parent?.close()
    this.peer?.dismiss()
    this.peer?.close()
    this.parent = this.peer = null
    this.linked = false
  }
  setChild(child) {
    if (child.open === this.child.open && child.blocked === this.child.blocked) return
    this.child = child
    this.changed()
  }
  // Outra aba já usa esta sessão (aba duplicada): esta segue com uma cópia separada.
  async claim(locks = globalThis.navigator?.locks) {
    if (!locks?.request || this.parent) return
    await new Promise(resolve => {
      void locks
        .request('mesa-demo:' + this.state.session, {ifAvailable: true}, lock => {
          if (!lock) {
            this.accept({...this.state, session: this.env.uuid()})
            resolve()
            return undefined
          }
          resolve()
          return new Promise(release => {
            this.release = release
          })
        })
        .catch(resolve)
    })
  }

  // Sair apaga tudo o que a demo guardou neste navegador. Daqui em diante nada volta a ser gravado.
  leave() {
    const ids = Object.values(this.state.case.ids)
    this.left = true
    this.stop()
    this.release?.()
    this.storage.clear()
    sweep(ids)
    // O mural ainda pode guardar a câmera enquanto fecha.
    setTimeout(() => sweep(ids), 1000)
  }
}

// Câmera, preferências e marcações que os componentes do produto gravam por usuário ou cena.
export function sweep(ids, storage = safeLocal()) {
  if (!storage) return []
  const keys = []
  for (let index = 0; index < storage.length; index++) keys.push(storage.key(index))
  const gone = keys.filter(key => ids.some(id => key.includes(id)))
  for (const key of gone) storage.removeItem(key)
  return gone
}
function safeLocal() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}
