import {calculateResource} from '../../domain/rules/character-calculations.js'
import {createInventory, createLia} from '../case/lia.js'
import {CASE_TITLE, DESK, RIGHT_PLATFORM, START, nearDesk} from '../case/documents.js'
import {besideRegister, caseItems, caseLink, createMural, muralApply, muralRead, registerDelivered} from './mural.js'

// O caso de treino: dados e operações. Nada aqui usa rede, DOM ou relógio próprio.
export function createCase({uuid, now}) {
  const ids = Object.fromEntries(
    ['user', 'master', 'campaign', 'character', 'link', 'scene', 'token', 'map'].map(key => [key, uuid()])
  )
  const at = now()
  const lia = createLia()
  return {
    ids,
    sheet: {
      id: ids.character,
      owner_id: ids.user,
      name: lia.name,
      concept: lia.concept,
      ruleset: lia.ruleset,
      revision: 1,
      created_at: at,
      updated_at: at,
      sheet_data: lia.sheet_data,
    },
    instances: createInventory(lia.sheet_data.rules).map((data, index) => ({
      id: uuid(),
      character_id: ids.character,
      campaign_character_id: null,
      revision: 1,
      created_at: new Date(Date.parse(at) + index).toISOString(),
      updated_at: at,
      data,
    })),
    rolls: [],
    actions: [],
    folder: false,
    pvBefore: null,
    role: 'player',
    clues: {radio: false, ticket: false, register: false, platform: null},
    token: {
      id: ids.token,
      scene_id: ids.scene,
      campaign_character_id: ids.link,
      narrative_npc_id: null,
      display_name: 'Lia Campos',
      name_visible: true,
      visibility: 'campaign',
      visual_state: 'normal',
      image_asset_id: null,
      size: 1,
      rotation: 0,
      flipped: false,
      layer: 0,
      revision: 1,
      created_at: at,
      ...START,
    },
    combat: {status: 'idle', round: 0, turn: 0, order: []},
    mural: createMural({uuid, now, ids}),
  }
}

const db = (table, row, eventType = 'UPDATE') => ({type: 'db', table, eventType, row})
const fault = (message, code) => Object.assign(new Error(message), {code})

function saveSheet(state, sheet_data, now, extra) {
  state.sheet = {...state.sheet, ...extra, sheet_data, revision: state.sheet.revision + 1, updated_at: now()}
  return db('characters', state.sheet)
}
export const maxPv = state =>
  calculateResource(
    state.sheet.sheet_data,
    'pv',
    state.instances.map(({id, data}) => ({id, data}))
  ).effective

// Encontrar o registro abre a pista na mesa e no mural ao mesmo tempo.
function findRegister(state, now) {
  if (state.clues.register) return []
  state.clues.register = true
  const {mural} = state
  mural.seq++
  mural.at = now()
  return [{type: 'feed', seq: mural.seq, at: mural.at, payload: registerDelivered(mural)}]
}

const OPERATIONS = {
  // ------------------------------------------------------------ ficha
  'folder.open'(state) {
    state.folder = true
    return {events: [{type: 'folder.opened'}]}
  },
  'sheet.update'(state, {revision, payload}, {now}) {
    if (state.sheet.revision !== revision) return {result: null}
    const {sheet_data = state.sheet.sheet_data, ...rest} = payload
    const event = saveSheet(state, sheet_data, now, rest)
    return {result: state.sheet, events: [event]}
  },
  'instance.insert'(state, {payload}, {now, uuid}) {
    const at = now()
    const row = {campaign_character_id: null, ...payload, id: uuid(), revision: 1, created_at: at, updated_at: at}
    state.instances.push(row)
    return {result: row}
  },
  'instance.update'(state, {id, revision, payload}, {now}) {
    const index = state.instances.findIndex(row => row.id === id && row.revision === revision)
    if (index < 0) return {result: null}
    state.instances[index] = {...state.instances[index], ...payload, revision: revision + 1, updated_at: now()}
    return {result: state.instances[index]}
  },
  'instance.delete'(state, {id, revision}) {
    const row = state.instances.find(item => item.id === id && item.revision === revision)
    if (!row) return {result: null}
    state.instances = state.instances.filter(item => item !== row)
    return {result: row}
  },
  resource(state, {command, key, delta, max, reason, revision}, {now}) {
    const prior = state.actions.find(action => action.id === command)
    if (prior) return {result: prior}
    if (revision !== undefined && state.sheet.revision !== revision) throw fault('Ficha alterada.', '40001')
    const sheet = structuredClone(state.sheet.sheet_data)
    const before = sheet.resources[key].current
    const after = Math.min(max, before + delta)
    sheet.resources[key].current = after
    if (key === 'pv' && after < before) state.pvBefore ??= before
    const events = [saveSheet(state, sheet, now)]
    const action = {
      id: command,
      resource_key: key,
      before_value: before,
      after_value: after,
      delta,
      reason,
      resulting_revision: state.sheet.revision,
      created_at: now(),
    }
    state.actions = [action, ...state.actions].slice(0, 20)
    if (key === 'pv') {
      if (after < before) events.push({type: 'pv.lost', value: after})
      else if (state.pvBefore !== null && after >= state.pvBefore) {
        state.pvBefore = null
        events.push({type: 'pv.restored', value: after})
      }
    }
    return {result: action, events}
  },
  // Saída da etapa de recursos: devolve o que o treino tirou.
  'resource.restore'(state, _, {now}) {
    if (state.pvBefore === null) return {}
    const sheet = structuredClone(state.sheet.sheet_data)
    sheet.resources.pv.current = Math.max(sheet.resources.pv.current, state.pvBefore)
    state.pvBefore = null
    return {events: [saveSheet(state, sheet, now)]}
  },
  roll(state, {row}, {now, uuid}) {
    const prior = state.rolls.find(item => item.command_id === row.command_id)
    if (prior) return {result: prior}
    const saved = {...row, id: uuid(), created_at: now()}
    state.rolls = [saved, ...state.rolls].slice(0, 40)
    const {total, dice = [], bonus, details = {}} = saved.result
    const events = [
      db('dice_rolls', saved, 'INSERT'),
      {
        type: saved.action_type === 'attribute' ? 'roll.attribute' : 'roll.' + (details.skill ?? 'manual'),
        any: 'roll',
        campaign: Boolean(saved.campaign_id),
        name: saved.name,
        total,
        bonus,
        natural: dice.find(die => die.selected)?.value ?? null,
      },
    ]
    if (details.skill === 'percepcao' && !state.clues.radio) {
      // A pista não depende da sorte.
      state.clues.radio = true
      events.push({type: 'radio.heard'})
    }
    return {result: saved, events}
  },
  'ticket.open'(state) {
    state.clues.ticket = true
    return {events: [{type: 'ticket.opened'}]}
  },
  // ------------------------------------------------------------ tabletop
  role(state, {role}) {
    if (!['player', 'master'].includes(role)) throw fault('Papel inválido.', '22023')
    state.role = role
    return {events: [{type: 'role.' + role}]}
  },
  'token.move'(state, {x, y, revision}) {
    if (revision !== undefined && state.token.revision !== revision) throw fault('Token alterado.', '40001')
    if (![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1))
      throw fault('Posição inválida.', '22023')
    state.token = {...state.token, x, y, revision: state.token.revision + 1}
    return {
      result: state.token,
      events: [db('tabletop_tokens', state.token), {type: nearDesk(state.token) ? 'token.desk' : 'token.away'}],
    }
  },
  'token.change'(state, {revision, patch}) {
    if (revision !== undefined && state.token.revision !== revision) throw fault('Token alterado.', '40001')
    state.token = {...state.token, ...patch, revision: state.token.revision + 1}
    return {result: state.token, events: [db('tabletop_tokens', state.token)]}
  },
  'drawer.open'(state, _, {now, drawerLocked}) {
    if (!state.clues.register && drawerLocked) return {result: 'locked', events: [{type: 'drawer.locked'}]}
    if (!state.clues.register && !nearDesk(state.token)) return {result: 'far', events: [{type: 'drawer.far'}]}
    return {result: 'open', events: [...findRegister(state, now), {type: 'register.read'}]}
  },
  'register.reveal'(state, _, {now}) {
    if (state.role !== 'master') throw fault('Só o mestre revela pistas.', '42501')
    return {events: [...findRegister(state, now), {type: 'register.revealed'}]}
  },
  'combat.start'(state, {order}) {
    if (state.role !== 'master') throw fault('Só o mestre inicia o combate.', '42501')
    if (state.combat.status === 'active') return {}
    state.combat = {status: 'active', round: 1, turn: 0, order}
    return {events: [{type: 'combat.started'}]}
  },
  'combat.next'(state) {
    if (state.role !== 'master') throw fault('Só o mestre passa o turno.', '42501')
    const {combat} = state
    if (combat.status !== 'active') return {}
    const turn = (combat.turn + 1) % combat.order.length
    state.combat = {...combat, turn, round: combat.round + (turn === 0 ? 1 : 0)}
    return {events: [{type: 'combat.turn', name: combat.order[turn].name}]}
  },
  'combat.end'(state) {
    if (state.combat.status !== 'active') return {}
    state.combat = {...state.combat, status: 'ended'}
    return {events: [{type: 'combat.ended'}]}
  },
  // ------------------------------------------------------------ mural
  'mural.apply'(state, args, env) {
    const {reply, change, facts} = muralApply(state, args, env)
    return {
      result: reply,
      events: [...(change ? [{type: 'feed', seq: reply.seq, at: reply.at, payload: change}] : []), ...facts],
    }
  },
  'mural.read'(state, {delivery}) {
    const bodies = muralRead(state, delivery)
    if (!bodies) throw fault('Documento indisponível.', 'P0001')
    const register = delivery === state.mural.deliveries[1].id
    return {result: bodies, events: [{type: register ? 'doc.register' : 'doc.ticket'}]}
  },
  // Botões equivalentes do guia. Usam a mesma gravação do mural.
  'mural.beside'(state, _, env) {
    const {ticket} = caseItems(state.mural)
    const to = besideRegister(state.mural)
    return OPERATIONS['mural.apply'](state, {ops: [{t: 'item', op: 'set', id: ticket.id, v: to}]}, env)
  },
  'mural.connect'(state, {author} = {}, env) {
    const {ticket, register} = caseItems(state.mural)
    const v = {
      from: ticket.id,
      to: register.id,
      kind: 'observed',
      color: 'red',
      width: 2.5,
      title: '',
      note: '',
      from_at: {},
      to_at: {},
    }
    return OPERATIONS['mural.apply'](state, {author, ops: [{t: 'link', op: 'add', id: env.uuid(), v}]}, env)
  },
  'mural.suggest'(state, {text}, env) {
    const {ticket} = caseItems(state.mural)
    const v = {
      kind: 'hypothesis',
      x: Math.round(ticket.x),
      y: Math.round(ticket.y + ticket.h + 60),
      w: 230,
      h: 150,
      rot: -1,
      z: 2,
      data: {text, state: 'open'},
    }
    return OPERATIONS['mural.apply'](state, {ops: [{t: 'item', op: 'add', id: env.uuid(), v}]}, env)
  },
  conclude(state, {platform}) {
    if (platform !== RIGHT_PLATFORM) return {result: false, events: [{type: 'case.wrong', platform}]}
    state.clues.platform = platform
    return {result: true, events: [{type: 'case.concluded'}]}
  },
  // Aviso confirmado por uma tela, sem mudar o caso (painel aberto, mapa centralizado...).
  signal(_, {type}) {
    return {events: [{type}]}
  },
}

// Pré-requisitos de treino. Quem pula uma etapa recebe só o que a próxima precisa.
const GRANTS = {
  // Quem recomeça pela pasta encontra a pasta fechada outra vez.
  closed: state => {
    state.folder = false
  },
  folder: state => {
    state.folder = true
  },
  radio: state => {
    state.clues.radio = true
  },
  ticket: state => {
    state.clues.ticket = true
  },
  desk: (state, env) => (nearDesk(state.token) ? null : OPERATIONS['token.move'](state, DESK, env)),
  register: (state, {now}) => ({events: findRegister(state, now)}),
  link: (state, env) =>
    caseLink(state.mural) ? null : OPERATIONS['mural.connect'](state, {author: state.ids.master}, env),
  player: state => {
    state.role = 'player'
  },
  master: state => {
    state.role = 'master'
  },
  peace: state => {
    if (state.combat.status === 'active') state.combat = {...state.combat, status: 'ended'}
  },
}
export function grant(state, needs, env) {
  const events = []
  // Só o que muda dados e avisa as telas. Os fatos ficam de fora: conceder não conclui etapa.
  for (const need of needs)
    for (const event of GRANTS[need](state, env)?.events ?? [])
      if (event.type === 'db' || event.type === 'feed') events.push(event)
  return events
}

export const isOperation = name => Object.hasOwn(OPERATIONS, name)
export function runOperation(state, name, args, env) {
  const {result = null, events = []} = OPERATIONS[name](state, args ?? {}, env) ?? {}
  return {result, events}
}
export {CASE_TITLE}
