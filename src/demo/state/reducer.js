import {createCase, grant, isOperation, runOperation} from './case.js'
import {emptyGuide, isCommand, receive, runCommand, settle} from '../guide/engine.js'
import {TOURS} from '../guide/steps.js'

export const VERSION = 1

export const createState = env => ({
  v: VERSION,
  session: env.uuid(),
  rev: 1,
  guide: emptyGuide(),
  case: createCase(env),
})

// Estado guardado por outra versão, ou cortado pela metade, não serve: começa de novo.
export const validState = state =>
  Boolean(
    state &&
    state.v === VERSION &&
    typeof state.session === 'string' &&
    Number.isInteger(state.rev) &&
    state.guide?.tours?.simple &&
    state.guide.tours.full &&
    (state.guide.mode === null || state.guide.mode === 'free' || TOURS[state.guide.mode]) &&
    state.case?.ids?.user &&
    state.case.sheet?.sheet_data &&
    Array.isArray(state.case.instances) &&
    Array.isArray(state.case.mural?.items)
  )

// Toda mudança da demo passa por aqui: uma operação do caso ou um comando do guia.
export function perform(state, name, args, env) {
  const next = structuredClone(state)
  next.rev++
  let events = [],
    result = null
  const follow = moved => {
    if (moved.leave) events.push(...runOperation(next.case, moved.leave, {}, env).events)
    if (moved.needs?.length) events.push(...grant(next.case, moved.needs, env))
    moved.settle?.()
  }
  if (name === 'restart') {
    next.case = createCase(env)
    next.guide = emptyGuide()
    events = [{type: 'restarted'}]
  } else if (name === 'free.ready') {
    // Exploração livre: cada área abre pronta para uso.
    events = grant(next.case, ['folder', 'register'], env)
  } else if (name.startsWith('guide.') && isCommand(name.slice(6))) {
    follow(runCommand(next.guide, name.slice(6), args, next.case))
  } else if (isOperation(name)) {
    const drawerLocked = next.guide.mode === 'full'
    const done = runOperation(next.case, name, args, {...env, drawerLocked})
    result = done.result
    events = done.events
    const moved = receive(next.guide, events, next.case)
    if (moved.needs || moved.leave) {
      follow(moved)
      settle(next.guide, next.case)
    }
  } else throw new Error('Operação desconhecida: ' + name)
  return {state: next, result, events}
}
