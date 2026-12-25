// Controlador da bandeja: um por sessão local. Guarda o que está preparado e faz UM pedido por lançamento.
// Não desenha nem sorteia: a tela lê o estado e o servidor decide as faces.
import {criticalHit} from '../domain/rules/combat-attacks.js'
import {checkFree, diceOf, freeExpression, readExpression, rollSignature, termsText} from '../domain/dice/tray.js'
import {expressionPlan} from '../domain/rules/roll-plan.js'

export const PENDING_KEY = 'mesa:bandeja-pendente'
export const PENDING_LIFE = 10 * 60_000
const RETRIES = [1200, 3500]
const BEFORE_THROW = ['empty', 'ready', 'held']
export const beforeThrow = phase => BEFORE_THROW.includes(phase)

const closed = {
  phase: 'closed', // closed, empty, ready, held, sent, moving, result
  mode: null, // free ou linked
  action: null,
  groups: [],
  dice: [],
  counts: {},
  modifier: 0,
  expression: '',
  collapsed: false,
  hidden: false, // fechada depois do envio: a jogada segue sozinha
  incoming: null,
  notice: '',
  uncertain: false,
  waiting: false, // tentativas automáticas esgotadas
  recovered: false,
  commandId: null,
  impulse: null,
  roll: null,
  full: null, // ataque pago: a linha gravada inteira, com o dano que ainda não foi mostrado
  follow: null, // o que o acerto libera: {name, groups: {normal, critical}, body}
}

// Só entra na bandeja o que é lançado agora.
const thrownNow = groups => diceOf(groups.filter(group => !group.later))

/**
 * transport(body): devolve a linha gravada ou lança erro com `status` e `code`.
 * hold/release: escondem do histórico local a rolagem que ainda está em movimento.
 * reveal(row): resultado liberado para o resto da tela.
 */
export function createDiceTray({
  scope = '',
  transport,
  hold = () => {},
  release = () => {},
  reveal = () => {},
  storage = null,
  uuid = () => crypto.randomUUID(),
  now = () => Date.now(),
  later = (work, delay) => setTimeout(work, delay),
  cancelLater = timer => clearTimeout(timer),
  settleLimit = 14_000,
} = {}) {
  let state = closed,
    timer,
    landing,
    attempt = 0,
    body = null,
    ended = null,
    disposed = false
  const listeners = new Set()
  const set = patch => {
    if (disposed) return
    state = {...state, ...patch}
    for (const listener of listeners) listener()
  }
  const remember = value => {
    try {
      if (value) storage?.setItem(PENDING_KEY, JSON.stringify(value))
      else storage?.removeItem(PENDING_KEY)
    } catch {
      /* sem armazenamento, só a recuperação depois do F5 se perde */
    }
  }
  const finish = () => {
    const done = ended
    ended = null
    done?.()
  }

  function load(action, extra = {}) {
    remember(null)
    set({
      ...closed,
      phase: 'ready',
      mode: 'linked',
      action,
      groups: action.plan.groups,
      dice: thrownNow(action.plan.groups),
      ...extra,
    })
  }

  function freeState(counts, modifier, extra = {}) {
    checkFree(counts, modifier)
    const kept = Object.fromEntries(Object.entries(counts).filter(([, count]) => count > 0))
    const filled = Object.keys(kept).length > 0
    const expression = filled ? freeExpression(kept, modifier) : ''
    const groups = filled ? expressionPlan(expression).groups : []
    // Os dados que já estavam na bandeja mantêm a identidade; só entra ou sai o que mudou.
    const previous = state.mode === 'free' ? [...state.dice] : []
    let serial = previous.reduce((top, die) => Math.max(top, Number(die.id.split(':')[1]) || 0), -1)
    const dice = diceOf(groups).map(die => {
      const at = previous.findIndex(old => old.sides === die.sides)
      return at < 0 ? {...die, id: `test:${++serial}`} : previous.splice(at, 1)[0]
    })
    set({phase: filled ? 'ready' : 'empty', counts: kept, modifier, expression, groups, dice, notice: '', ...extra})
  }

  const editFree = work => {
    if (state.mode !== 'free' || !beforeThrow(state.phase) || state.phase === 'held') return
    try {
      work()
    } catch (cause) {
      set({notice: cause.message})
    }
  }

  function start() {
    attempt = 0
    set({uncertain: false, waiting: false})
    void run(state.action, state.commandId)
  }

  async function run(action, commandId) {
    const current = () => !disposed && state.commandId === commandId && state.phase === 'sent'
    try {
      // Gravar rascunho ou travar o equipamento acontece uma vez, antes do pedido.
      if (!ended && action.begin && !state.recovered) ended = (await action.begin()) ?? (() => {})
      if (!current()) return
    } catch (cause) {
      if (current()) refuse(cause.message || 'A ficha não pôde ser salva. Nada foi lançado.')
      return
    }
    try {
      accept(await transport(body), commandId)
    } catch (cause) {
      if (!current()) return
      if (definitive(cause)) {
        if (cause.code === 'dice_changed' && cause.groups?.length) changed(cause)
        else refuse(cause.message, cause)
        return
      }
      // Sem resposta clara, o lançamento pode ter valido: repete o MESMO identificador, que não sorteia de novo.
      const delay = RETRIES[attempt++]
      set({uncertain: true, waiting: delay === undefined, notice: cause.message ?? ''})
      if (delay !== undefined) timer = later(() => current() && void run(action, commandId), delay)
    }
  }

  // Recusa do servidor antes de gravar. Depois de uma dúvida, falta de sessão ou excesso de pedidos não a desfaz.
  const definitive = cause =>
    cause.status >= 400 && cause.status < 500 && !(state.uncertain && [401, 403, 408, 425, 429].includes(cause.status))

  function settleCommand() {
    cancelLater(timer)
    const id = state.commandId
    remember(null)
    if (id) release(id)
    finish()
  }

  function refuse(message, cause) {
    settleCommand()
    // O servidor só liga o crítico à mesma versão da ficha. Se ela mudou no meio, os mesmos dados saem como soma.
    const {fallback} = state.action ?? {}
    if (fallback && cause?.status === 422) {
      load(fallback, {notice: 'A ficha mudou depois do acerto. O dano crítico continua valendo: lance de novo.'})
      return
    }
    if (state.recovered || state.hidden) {
      const text = message || 'O lançamento não foi aceito. Nada foi gasto.'
      set({...closed, notice: text})
      return
    }
    set({phase: 'ready', notice: message, uncertain: false, waiting: false, commandId: null, impulse: null})
  }

  function changed(cause) {
    const {action} = state
    settleCommand()
    if (state.recovered || state.hidden) {
      set({...closed, notice: cause.message})
      return
    }
    const plan = {
      ...action.plan,
      groups: cause.groups.map((group, index) => ({...action.plan.groups[index], ...group})),
    }
    load({...action, plan}, {notice: cause.message, collapsed: false})
    void Promise.resolve(action.reload?.()).catch(() => {})
  }

  // A resposta HTTP e o aviso em tempo real podem chegar em qualquer ordem: vale o primeiro, uma vez.
  function accept(row, commandId = row?.command_id) {
    if (disposed || state.phase !== 'sent' || state.commandId !== commandId || !row?.result) return
    cancelLater(timer)
    finish()
    const {damageRoll, ...details} = row.result.details ?? {}
    const split = damageRoll && state.groups.some(group => group.later)
    set({
      full: split ? row : null,
      phase: 'moving',
      roll: split ? {...row, result: {...row.result, type: 'attack', details}} : row,
      uncertain: false,
      waiting: false,
      notice: '',
    })
    if (state.hidden) landed(commandId)
    // Se a animação travar ou a aba estiver em segundo plano, o resultado confirmado aparece assim mesmo.
    else landing = later(() => landed(commandId), settleLimit)
  }

  function landed(commandId = state.commandId) {
    if (state.phase !== 'moving' || state.commandId !== commandId) return
    cancelLater(landing)
    const {action, full} = state,
      roll = full ?? state.roll
    // Falta o dano: a bandeja volta com o acerto, e um F5 aqui ainda recupera o botão.
    const more = Boolean(full || state.follow)
    const hidden = state.hidden && !more
    if (!more) remember(null)
    set({phase: 'result', ...(more ? {hidden: false, collapsed: false} : {})})
    release(commandId)
    if (!action?.local) reveal(roll, {hidden, title: action?.title})
    action?.onResult?.(roll)
    if (hidden) after()
  }

  // O que vem depois do cartão: a ação que ficou esperando, a bandeja livre vazia ou nada.
  function after(freeAgain = false) {
    remember(null)
    const {incoming, mode, action} = state
    if (incoming) load(incoming)
    else if (freeAgain && mode === 'free') set({...closed, phase: 'empty', mode: 'free', action})
    else set(closed)
  }

  // Os dados de dano que este acerto pede.
  function damageAction() {
    const {phase, action, roll, full, follow} = state
    if (phase !== 'result' || !(full || follow)) return null
    const critical = criticalHit(roll.result)
    const name = follow?.name ?? roll.result.name
    const shared = {
      key: `${action.key}:dano`,
      title: `${critical ? 'Dano crítico' : 'Dano'}: ${name}`,
      subtitle: action.subtitle,
      theme: action.theme,
      visibility: action.visibility,
      critical,
      multiplier: critical ? roll.result.details.critical.multiplier : 1,
    }
    if (full) {
      const {damageRoll} = full.result.details
      const group = {
        key: 'test',
        label: 'Dano',
        terms: damageRoll.expression,
        selection: 'all',
        bonus: damageRoll.bonus ?? 0,
      }
      return {...shared, plan: {groups: [group], notes: []}, local: {...full, result: damageRoll}}
    }
    const kind = critical ? 'critical' : 'normal',
      {visibility, campaign_id} = follow.body
    const pick = groups => ({groups: groups[kind], notes: []})
    const plan = pick(follow.groups)
    const {terms, bonus} = plan.groups[0]
    return {
      ...shared,
      checked: true,
      plan,
      owner: action.replan && action.owner,
      replan: () => ({...action.replan(), plan: pick(action.replan().plan.follow)}),
      body: () => ({...follow.body, ...(critical ? {critical_attack_roll_id: roll.id} : {})}),
      begin: critical ? undefined : action.begin,
      reload: action.reload,
      fallback: critical
        ? {
            ...shared,
            plan,
            body: () => ({type: 'manual', expression: termsText(terms, bonus), visibility, campaign_id}),
          }
        : undefined,
    }
  }

  const tray = {
    get state() {
      return state
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    accept,
    landed,

    openFree(action) {
      if (state.phase !== 'closed') {
        set({collapsed: false, hidden: false})
        return
      }
      set({...closed, phase: 'empty', mode: 'free', action})
    },
    // A ficha pode chegar depois de a bandeja livre abrir. A cor não muda o que está preparado.
    tint(theme) {
      const {mode, action} = state
      if (mode === 'free' && action && action.theme !== theme) set({action: {...action, theme}})
    },
    prepare(action) {
      const same = state.mode === 'linked' && state.action?.key === action.key
      if (['closed', 'empty', 'result'].includes(state.phase) || (same && state.phase === 'ready')) load(action)
      else if (state.hidden) set({incoming: action})
      else set({incoming: action, collapsed: false})
    },
    replaceWithIncoming() {
      if (state.incoming && ['ready', 'empty'].includes(state.phase)) load(state.incoming)
    },
    keepCurrent() {
      set({incoming: null})
    },
    // A ficha mudou: refaz a prévia. Se os dados mudaram, é preciso um novo gesto.
    refresh(owner) {
      const {action, incoming, phase} = state
      if (incoming?.owner === owner) {
        try {
          set({incoming: {...incoming, ...incoming.replan()}})
        } catch {
          set({incoming: null})
        }
      }
      if (action?.owner !== owner || state.mode !== 'linked' || !['ready', 'held'].includes(phase)) return
      try {
        const next = {...action, ...action.replan()}
        if (rollSignature(next.plan.groups) === rollSignature(state.groups)) {
          set({action: next})
          return
        }
        load(next, {
          collapsed: state.collapsed,
          incoming: state.incoming,
          notice: 'A ficha mudou. Confira os dados antes de lançar.',
        })
      } catch (cause) {
        set({...closed, notice: cause.message})
      }
    },
    // A ficha que pediu os dados fechou. O que já foi lançado continua valendo.
    leave(owner) {
      if (state.incoming?.owner === owner) set({incoming: null})
      if (state.action?.owner === owner && beforeThrow(state.phase)) after()
    },

    addDie: sides =>
      editFree(() => freeState({...state.counts, [sides]: (state.counts[sides] ?? 0) + 1}, state.modifier)),
    removeDie: sides =>
      editFree(() =>
        freeState({...state.counts, [sides]: Math.max(0, (state.counts[sides] ?? 0) - 1)}, state.modifier)
      ),
    clear: () => editFree(() => freeState({}, 0)),
    setModifier: value => editFree(() => freeState(state.counts, value)),
    setExpression: text =>
      editFree(() => {
        const {counts, modifier} = readExpression(text)
        freeState(counts, modifier)
      }),

    hold() {
      if (state.phase !== 'ready' || state.incoming) return false
      set({phase: 'held', notice: ''})
      return true
    },
    drop() {
      if (state.phase === 'held') set({phase: 'ready'})
    },
    // A única porta para o servidor. A troca de fase é imediata: um segundo evento não passa daqui.
    // Segunda parte do ataque: põe os dados do dano na bandeja, à espera de outro gesto.
    damage: damageAction,
    prepareDamage() {
      const next = damageAction()
      if (next) load(next, {incoming: state.incoming})
    },
    throw(impulse = null) {
      if (!['ready', 'held'].includes(state.phase) || state.incoming || !state.dice.length) return false
      const {action, mode} = state,
        commandId = uuid()
      if (action.local) {
        // O servidor já gravou este dano junto com o ataque pago: aqui só falta mostrar.
        set({phase: 'sent', commandId, impulse, roll: null, notice: '', hidden: false})
        accept(action.local, commandId)
        return true
      }
      const follow = action.follow ? {...action.follow, groups: action.plan.follow} : null
      body = {
        ...action.body(),
        ...(mode === 'free' ? {type: 'manual', expression: state.expression} : {}),
        ...(mode === 'linked' && action.checked ? {expected_dice: rollSignature(state.groups)} : {}),
        command_id: commandId,
      }
      remember({
        scope,
        at: now(),
        body,
        title: action.title,
        subtitle: action.subtitle,
        theme: action.theme,
        mode,
        groups: state.groups,
        follow,
        critical: action.critical,
        visibility: action.visibility,
      })
      set({
        phase: 'sent',
        commandId,
        impulse,
        follow,
        roll: null,
        full: null,
        notice: '',
        recovered: false,
        hidden: false,
      })
      hold(commandId, row => accept(row, commandId))
      start()
      return true
    },
    // Pergunta de novo pelo mesmo identificador.
    retry() {
      if (state.phase === 'sent' && state.uncertain) {
        cancelLater(timer)
        start()
      }
    },
    // Depois de um F5 no meio do lançamento: repete a mesma intenção, que devolve o resultado já gravado.
    recover() {
      let pending = null
      try {
        pending = JSON.parse(storage?.getItem(PENDING_KEY) ?? 'null')
      } catch {
        /* registro ilegível */
      }
      if (!pending) return false
      if (pending.scope !== scope || !pending.body?.command_id || !(now() - pending.at < PENDING_LIFE)) {
        remember(null)
        return false
      }
      if (state.phase !== 'closed') return false
      body = pending.body
      const groups = pending.groups ?? []
      set({
        ...closed,
        phase: 'sent',
        mode: 'linked',
        recovered: true,
        commandId: body.command_id,
        groups,
        dice: thrownNow(groups),
        follow: pending.follow ?? null,
        action: {
          key: 'recovered',
          title: pending.title,
          subtitle: pending.subtitle,
          theme: pending.theme,
          critical: pending.critical,
          visibility: pending.visibility,
          plan: {groups, notes: []},
        },
      })
      hold(body.command_id, row => accept(row, body.command_id))
      start()
      return true
    },

    collapse: () => state.phase !== 'closed' && set({collapsed: true}),
    expand: () => set({collapsed: false, hidden: false}),
    dismissNotice: () => set({notice: ''}),
    // X e Escape: antes do envio cancela sem efeito; depois só esconde; no cartão, encerra.
    close() {
      if (beforeThrow(state.phase)) {
        set({...closed})
      } else if (state.phase === 'result') after(true)
      else if (state.phase === 'moving') {
        set({hidden: true})
        landed()
      } else if (state.phase === 'sent') set({hidden: true})
    },
    prepareAgain() {
      if (state.phase !== 'result' || state.mode !== 'free' || state.recovered) return
      const {counts, modifier, action} = state
      set({...closed, phase: 'empty', mode: 'free', action})
      freeState(counts, modifier)
    },
    // O modo estrito do React desmonta e monta de novo: `mount` reativa e recupera o que ficou pendente.
    mount() {
      disposed = false
      return tray.recover()
    },
    dispose() {
      cancelLater(timer)
      cancelLater(landing)
      if (state.commandId) release(state.commandId)
      finish()
      state = closed
      disposed = true
    },
  }
  return tray
}
