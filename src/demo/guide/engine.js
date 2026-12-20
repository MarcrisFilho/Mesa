import {TOURS, stepPhases} from './steps.js'

// Motor dos percursos. Recebe fatos confirmados e decide o que muda no guia, sem tela nem tempo.
export const emptyGuide = () => ({
  mode: null,
  paused: false,
  phase: 0,
  hint: '',
  outcome: null,
  finished: null,
  tours: {simple: {index: 0, status: {}}, full: {index: 0, status: {}}},
})

export const currentStep = guide =>
  TOURS[guide.mode] ? (TOURS[guide.mode][guide.tours[guide.mode].index] ?? null) : null
export const stepStatus = (guide, step) => guide.tours[guide.mode]?.status[step.id] ?? ''
export const progress = guide => {
  const steps = TOURS[guide.mode]
  return steps ? {at: guide.tours[guide.mode].index + 1, total: steps.length} : null
}
export function tally(guide, mode) {
  const {status} = guide.tours[mode]
  const steps = TOURS[mode]
  return {
    done: steps.filter(step => status[step.id] === 'done'),
    skipped: steps.filter(step => status[step.id] === 'skipped'),
    open: steps.filter(step => !status[step.id]),
  }
}

// Fases já satisfeitas ao entrar (por exemplo, o combate já começou) não são pedidas de novo.
// A última sempre precisa do fato.
export function settle(guide, state) {
  const step = currentStep(guide)
  if (!step) return
  const phases = stepPhases(step)
  while (guide.phase < phases.length - 1 && phases[guide.phase].done?.(state)) guide.phase++
}

// Entra numa etapa. `leave` e `needs` voltam para quem guarda o caso aplicar.
function enter(guide, index) {
  const steps = TOURS[guide.mode],
    left = currentStep(guide)
  guide.tours[guide.mode].index = Math.max(0, Math.min(steps.length - 1, index))
  guide.phase = 0
  guide.hint = ''
  const step = currentStep(guide)
  return {leave: left && left !== step ? left.leave : undefined, needs: step.needs}
}

const COMMANDS = {
  start(guide, {mode, step, fresh}) {
    const left = currentStep(guide)
    guide.mode = mode
    guide.paused = false
    guide.finished = null
    guide.outcome = null
    const tour = guide.tours[mode]
    if (fresh) guide.tours[mode] = {index: 0, status: {}}
    const at = step ? TOURS[mode].findIndex(item => item.id === step) : guide.tours[mode].index
    const moved = enter(guide, Math.max(0, at))
    return {...moved, leave: left?.leave ?? moved.leave, tour}
  },
  free(guide) {
    const left = currentStep(guide)
    Object.assign(guide, {mode: 'free', paused: false, phase: 0, hint: '', outcome: null, finished: null})
    return {leave: left?.leave}
  },
  back(guide) {
    if (!currentStep(guide)) return null
    guide.outcome = null
    return enter(guide, guide.tours[guide.mode].index - 1)
  },
  skip(guide) {
    const step = currentStep(guide)
    if (!step) return null
    const tour = guide.tours[guide.mode]
    if (tour.status[step.id] !== 'done') tour.status[step.id] = 'skipped'
    guide.outcome = null
    return advance(guide)
  },
  // Só segue por botão quem está revendo uma etapa já feita.
  next(guide) {
    const step = currentStep(guide)
    if (!step || stepStatus(guide, step) !== 'done') return null
    guide.outcome = null
    return advance(guide)
  },
  pause(guide) {
    guide.paused = true
    return {}
  },
  resume(guide) {
    guide.paused = false
    return {}
  },
}
function advance(guide) {
  const {index} = guide.tours[guide.mode]
  if (index < TOURS[guide.mode].length - 1) return enter(guide, index + 1)
  guide.finished = guide.mode
  return {leave: currentStep(guide)?.leave, needs: []}
}

export const isCommand = name => Object.hasOwn(COMMANDS, name)
export function runCommand(guide, name, args, state) {
  const moved = COMMANDS[name](guide, args ?? {}) ?? {}
  return {...moved, settle: () => settle(guide, state)}
}

// Um fato confirmado avança no máximo uma fase, e uma etapa concluída não avança de novo.
export function receive(guide, events, state) {
  const step = currentStep(guide)
  if (!step || guide.paused || guide.finished) return {}
  const tour = guide.tours[guide.mode]
  if (tour.status[step.id] === 'done') return {}
  const phases = stepPhases(step)
  const wanted = phases[guide.phase].event
  const match = events.find(event => event.type === wanted || (event.any && event.any === wanted))
  if (!match) {
    const hint = events.map(event => step.hints?.[event.type]).find(Boolean)
    if (hint) guide.hint = hint
    return {}
  }
  guide.hint = ''
  if (guide.phase < phases.length - 1) {
    guide.phase++
    settle(guide, state)
    return {}
  }
  tour.status[step.id] = 'done'
  guide.outcome = {step: step.id, ...outcome(match)}
  return advance(guide)
}
function outcome(event) {
  if (event.total === undefined) return {type: event.type}
  const {type, name, total, natural, bonus} = event
  return {type, name, total, natural, bonus}
}
