import test from 'node:test'
import assert from 'node:assert/strict'
import {createDiceTray, PENDING_KEY, PENDING_LIFE} from '../src/lib/dice-tray.js'
import {createRollTransport} from '../src/lib/roll-transport.js'
import {diceColors, sheetDiceTheme} from '../src/components/dice-tray/dice-colors.js'
import {freeAction} from '../src/components/dice-tray/context.js'
import {holdRoll, listenRollHistory, releaseRoll} from '../src/lib/roll-history.js'

const tick = () => new Promise(resolve => setImmediate(resolve))
const d20 = (count, bonus = 5) => ({
  groups: [
    {key: 'test', label: 'Teste', terms: [{kind: 'dice', sign: 1, count, sides: 20}], selection: 'highest', bonus},
  ],
  notes: [],
})
const failure = (status, extra = {}) => Object.assign(new Error('erro ' + status), {status, ...extra})
function memory(initial) {
  const data = new Map(initial)
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  }
}
// Servidor de mentira com a mesma garantia do real: um identificador, um resultado.
function setup({answers = [], storage = memory(), ...options} = {}) {
  const saved = new Map(),
    log = {sent: [], reveals: [], held: new Map(), timers: [], begun: 0, ended: 0, results: 0}
  const transport = async body => {
    log.sent.push(body)
    const answer = answers.shift()
    if (answer === 'antes') throw new Error('rede')
    if (answer instanceof Error) throw answer
    if (!saved.has(body.command_id))
      saved.set(body.command_id, {
        id: 'r' + saved.size,
        command_id: body.command_id,
        result: {name: 'x', total: 23, dice: []},
      })
    if (answer === 'depois') throw new Error('rede')
    if (answer instanceof Promise) await answer
    return saved.get(body.command_id)
  }
  const tray = createDiceTray({
    scope: 'ana',
    transport,
    storage,
    hold: (id, onRow) => log.held.set(id, onRow),
    release: id => log.held.delete(id),
    reveal: (row, info) => log.reveals.push({row, ...info}),
    later: (work, delay) => log.timers.push({work, delay}) - 1,
    cancelLater: id => log.timers[id] && (log.timers[id].work = () => {}),
    ...options,
  })
  const action = (key, plan = d20(3), extra = {}) => ({
    key,
    owner: 'ficha',
    title: key,
    plan,
    checked: true,
    body: () => ({type: 'skill', skill_id: key, visibility: 'personal'}),
    replan: () => ({plan}),
    begin: async () => {
      log.begun++
      return () => log.ended++
    },
    onResult: () => log.results++,
    ...extra,
  })
  return {tray, log, saved, storage, action, free: {title: 'Bandeja', body: () => ({visibility: 'personal'})}}
}

test('preparar, esperar e cancelar não faz pedido, não grava e não segura o histórico', async () => {
  const {tray, log, storage, action} = setup()
  for (let i = 0; i < 3; i++) {
    tray.prepare(action('percepcao'))
    assert.equal(tray.state.phase, 'ready')
    assert.equal(tray.state.dice.length, 3)
    tray.collapse()
    assert.equal(tray.state.phase, 'ready')
    tray.expand()
    tray.hold()
    tray.drop()
    assert.equal(tray.state.phase, 'ready')
    tray.close()
    assert.equal(tray.state.phase, 'closed')
  }
  await tick()
  assert.deepEqual([log.sent.length, log.begun, log.held.size, log.timers.length, storage.data.size], [0, 0, 0, 0, 0])
})

test('soltar envia uma vez; eventos repetidos do gesto não passam', async () => {
  const {tray, log, saved, action} = setup()
  tray.prepare(action('percepcao'))
  tray.hold()
  assert.equal(tray.throw({vx: 1}), true)
  assert.equal(tray.throw({vx: 1}), false)
  assert.equal(tray.throw(), false)
  assert.equal(tray.state.phase, 'sent')
  await tick()
  assert.equal(log.sent.length, 1)
  assert.equal(log.sent[0].expected_dice, '3d20;highest;5')
  assert.equal(saved.size, 1)
  assert.equal(tray.state.phase, 'moving')
  assert.deepEqual([log.reveals.length, log.results, log.held.size], [0, 0, 1])
  tray.landed()
  tray.landed()
  assert.equal(tray.state.phase, 'result')
  assert.deepEqual([log.reveals.length, log.results, log.held.size, log.begun, log.ended], [1, 1, 0, 1, 1])
})

test('rolagem livre: um dado por clique, retirar, repor, limpar e misturar', async () => {
  const {tray, log, free} = setup()
  tray.openFree(free)
  assert.equal(tray.state.phase, 'empty')
  assert.equal(tray.throw(), false)
  tray.addDie(20)
  tray.addDie(20)
  tray.addDie(20)
  const ids = tray.state.dice.map(die => die.id)
  assert.equal(tray.state.expression, '3d20')
  tray.removeDie(20)
  assert.deepEqual(
    tray.state.dice.map(die => die.id),
    ids.slice(0, 2)
  )
  tray.addDie(20)
  assert.equal(new Set(tray.state.dice.map(die => die.id)).size, 3)
  tray.clear()
  assert.equal(tray.state.phase, 'empty')
  tray.removeDie(6)
  tray.addDie(6)
  tray.addDie(8)
  tray.addDie(6)
  tray.setModifier(3)
  assert.equal(tray.state.expression, '2d6+1d8+3')
  tray.setExpression('9d')
  assert.ok(tray.state.notice)
  assert.equal(tray.state.expression, '2d6+1d8+3')
  assert.equal(log.sent.length, 0)
  tray.throw()
  tray.addDie(20)
  await tick()
  assert.equal(log.sent[0].expression, '2d6+1d8+3')
  assert.equal(log.sent[0].type, 'manual')
  assert.equal(log.sent[0].expected_dice, undefined)
  tray.landed()
  tray.prepareAgain()
  assert.equal(tray.state.phase, 'ready')
  assert.equal(tray.state.expression, '2d6+1d8+3')
  assert.equal(log.sent.length, 1)
})

test('outra ação não mistura dados: manter, substituir ou esperar a jogada em curso', async () => {
  const {tray, log, action} = setup()
  tray.prepare(action('percepcao'))
  tray.prepare(action('luta', d20(1)))
  assert.equal(tray.state.action.key, 'percepcao')
  assert.equal(tray.state.dice.length, 3)
  assert.equal(tray.throw(), false, 'não lança com a dúvida aberta')
  tray.keepCurrent()
  assert.equal(tray.state.incoming, null)
  tray.prepare(action('luta', d20(1)))
  tray.replaceWithIncoming()
  assert.equal(tray.state.action.key, 'luta')
  assert.equal(tray.state.dice.length, 1)
  tray.throw()
  tray.prepare(action('percepcao'))
  await tick()
  tray.landed()
  assert.equal(tray.state.action.key, 'luta')
  tray.close()
  assert.equal(tray.state.action.key, 'percepcao')
  assert.equal(tray.state.phase, 'ready')
  assert.equal(log.sent.length, 1)
})

test('resposta perdida: repete o mesmo identificador e recebe o mesmo resultado', async () => {
  const {tray, log, saved, action} = setup({answers: ['depois', 'antes']})
  tray.prepare(action('percepcao'))
  tray.throw()
  await tick()
  assert.equal(tray.state.phase, 'sent')
  assert.equal(tray.state.uncertain, true)
  assert.equal(tray.throw(), false)
  log.timers.at(-1).work()
  await tick()
  log.timers.at(-1).work()
  await tick()
  assert.equal(tray.state.phase, 'moving')
  assert.equal(new Set(log.sent.map(body => body.command_id)).size, 1)
  assert.deepEqual([log.sent.length, saved.size, log.begun, log.ended], [3, 1, 1, 1])
})

test('tentativas esgotadas: continua incerto até consultar, sem oferecer novo lançamento', async () => {
  const {tray, log, saved, action} = setup({answers: ['depois', 'antes', 'antes']})
  tray.prepare(action('percepcao'))
  tray.throw()
  for (let i = 0; i < 2; i++) {
    await tick()
    log.timers.at(-1).work()
  }
  await tick()
  assert.equal(tray.state.waiting, true)
  assert.equal(tray.throw(), false)
  tray.retry()
  await tick()
  assert.equal(tray.state.phase, 'moving')
  assert.equal(saved.size, 1)
})

test('recusa devolve os dados à bandeja; o novo gesto usa outro identificador', async () => {
  const {tray, log, action} = setup({answers: [failure(422)]})
  tray.prepare(action('percepcao'))
  tray.throw()
  await tick()
  assert.equal(tray.state.phase, 'ready')
  assert.equal(tray.state.notice, 'erro 422')
  assert.deepEqual([log.held.size, log.ended, log.reveals.length], [0, 1, 0])
  tray.throw()
  await tick()
  assert.notEqual(log.sent[0].command_id, log.sent[1].command_id)
})

test('ficha não salva: nada é enviado', async () => {
  const {tray, log, action} = setup()
  tray.prepare(action('percepcao', d20(3), {begin: async () => Promise.reject(Error('conflito'))}))
  tray.throw()
  await tick()
  assert.equal(log.sent.length, 0)
  assert.equal(tray.state.phase, 'ready')
  assert.equal(tray.state.notice, 'conflito')
})

test('dados mudaram no servidor: prévia nova e novo gesto obrigatório', async () => {
  const {tray, log, action} = setup({answers: [failure(409, {code: 'dice_changed', groups: d20(2).groups})]})
  tray.prepare(action('percepcao'))
  tray.throw()
  await tick()
  assert.equal(tray.state.phase, 'ready')
  assert.equal(tray.state.dice.length, 2)
  assert.equal(log.sent.length, 1)
  tray.throw()
  await tick()
  assert.equal(log.sent[1].expected_dice, '2d20;highest;5')
})

test('ficha mudou aqui: com os mesmos dados segue pronto; com outros, solta a mão e avisa', () => {
  const {tray, action} = setup()
  let plan = d20(3)
  tray.prepare(action('percepcao', plan, {replan: () => ({plan})}))
  tray.hold()
  tray.refresh('ficha')
  assert.equal(tray.state.phase, 'held')
  plan = d20(4)
  tray.refresh('outra')
  assert.equal(tray.state.dice.length, 3)
  tray.refresh('ficha')
  assert.equal(tray.state.phase, 'ready')
  assert.equal(tray.state.dice.length, 4)
  assert.ok(tray.state.notice)
})

test('F5 no meio do lançamento recupera o mesmo resultado; vencido ou de outra conta, não', async () => {
  const storage = memory(),
    first = setup({storage, answers: ['depois']})
  first.tray.prepare(first.action('percepcao'))
  first.tray.throw()
  await tick()
  const pending = storage.data.get(PENDING_KEY),
    [id] = first.saved.keys()
  const second = setup({storage})
  assert.equal(second.tray.recover(), true)
  assert.equal(second.tray.state.recovered, true)
  await tick()
  assert.equal(second.log.sent[0].command_id, id)
  second.tray.landed()
  assert.equal(second.tray.state.phase, 'result')
  assert.equal(storage.data.size, 0)
  second.tray.prepareAgain()
  assert.equal(second.tray.state.phase, 'result')
  for (const options of [{scope: 'bruno'}, {now: () => Date.now() + PENDING_LIFE + 1}]) {
    const other = setup({storage: memory([[PENDING_KEY, pending]]), ...options})
    assert.equal(other.tray.recover(), false)
    assert.equal(other.log.sent.length, 0)
  }
})

test('fechar depois de enviar só esconde: a jogada termina uma vez e avisa', async () => {
  let arrive
  const {tray, log, action} = setup({answers: [new Promise(resolve => (arrive = resolve))]})
  tray.prepare(action('percepcao'))
  tray.throw()
  await tick()
  tray.close()
  assert.equal(tray.state.phase, 'sent')
  assert.equal(tray.state.hidden, true)
  arrive()
  await tick()
  await tick()
  assert.equal(log.sent.length, 1)
  assert.deepEqual(
    log.reveals.map(item => item.hidden),
    [true]
  )
  assert.equal(tray.state.phase, 'closed')
})

test('fechar a ficha solta o preparo, mas não o que já foi lançado', async () => {
  const {tray, log, action} = setup()
  tray.prepare(action('percepcao'))
  tray.leave('ficha')
  assert.equal(tray.state.phase, 'closed')
  tray.prepare(action('percepcao'))
  tray.throw()
  tray.leave('ficha')
  await tick()
  assert.equal(tray.state.phase, 'moving')
  assert.equal(log.sent.length, 1)
})

test('tempo real antes da resposta HTTP: um resultado só', async () => {
  let arrive
  const {tray, log, action} = setup({answers: [new Promise(resolve => (arrive = resolve))]})
  tray.prepare(action('percepcao'))
  tray.throw()
  await tick()
  const id = log.sent[0].command_id
  log.held.get(id)({id: 'r0', command_id: id, result: {name: 'x', total: 23, dice: []}})
  assert.equal(tray.state.phase, 'moving')
  tray.landed()
  arrive()
  await tick()
  assert.equal(tray.state.phase, 'result')
  assert.equal(log.reveals.length, 1)
})

test('animação travada: o resultado confirmado aparece sem novo sorteio', async () => {
  const {tray, log, action} = setup()
  tray.prepare(action('percepcao'))
  tray.throw()
  await tick()
  log.timers.at(-1).work()
  assert.equal(tray.state.phase, 'result')
  assert.equal(log.sent.length, 1)
})

test('histórico local: a rolagem em movimento fica escondida até os dados pararem', async () => {
  const row = id => ({
    id,
    actor_id: 'ana',
    command_id: 'c-' + id,
    campaign_id: null,
    visibility: 'personal',
    created_at: '2026-12-24T12:00:00Z',
    result: {name: 'x', total: 1},
  })
  const query = {select: () => query, order: () => query, limit: () => query, is: () => query, eq: () => query}
  query.then = (ok, no) => Promise.resolve({data: [row('a')], error: null}).then(ok, no)
  let shown = []
  const session = listenRollHistory(
    {from: () => query},
    {scope: 's', userId: 'ana'},
    data => (shown = data.rows.map(item => item.id))
  )
  await session.refresh()
  assert.deepEqual(shown, ['a'])
  holdRoll('c-b')
  session.record(row('b'))
  assert.deepEqual(shown, ['a'])
  releaseRoll('c-b')
  assert.deepEqual(shown, ['b', 'a'])
  session.release()
})

test('transporte: motivo do servidor, prazo e servidor anterior à prévia', async () => {
  const reply = (status, payload) => ({
    data: null,
    error: new Error('non-2xx'),
    response: new Response(JSON.stringify(payload), {status}),
  })
  const answers = [
    reply(422, {error: 'Ataque inválido.'}),
    reply(400, {error: 'Pedido inválido.'}),
    {data: {result: {}}},
    {data: {result: {}}},
  ]
  const sent = []
  const client = {functions: {invoke: async (_, {body}) => (sent.push(body), answers.shift() ?? new Promise(() => {}))}}
  const send = createRollTransport(client, {timeout: 20})
  const body = {command_id: 'c', type: 'skill', expected_dice: '1d20'}
  await assert.rejects(send(body), {status: 422, message: 'Ataque inválido.'})
  await send(body)
  assert.equal(sent[2].expected_dice, undefined)
  assert.equal(sent[2].command_id, 'c')
  await send(body)
  assert.equal(sent.length, 4)
  await assert.rejects(send(body), cause => cause.status === undefined)
})

test('dados na cor da ficha: elemento a partir de NEX 50, classe antes disso', () => {
  const sheet = (nex, affinity, id) => ({identity: {nex, affinity, class: {id}}})
  assert.equal(sheetDiceTheme(sheet(50, 'Sangue', 'combatente')), 'sangue')
  assert.equal(sheetDiceTheme(sheet(99, 'energia', 'ocultista')), 'energia')
  assert.equal(sheetDiceTheme(sheet(45, 'energia', 'ocultista')), 'ocultista')
  assert.equal(sheetDiceTheme(undefined), 'neutral')
  assert.notEqual(diceColors('energia').face, diceColors('sangue').face)
  assert.notEqual(diceColors('energia', 'damage').face, diceColors('energia').face)
  assert.deepEqual(diceColors('desconhecido'), diceColors('neutral'))
})

test('a cor acompanha a bandeja livre e o F5 sem mexer nos dados nem no pedido', async () => {
  const storage = memory()
  const {tray, log} = setup({storage, answers: [new Promise(() => {})]})
  tray.openFree(freeAction({}))
  tray.addDie(20)
  const {dice, phase} = tray.state
  tray.tint('energia')
  assert.deepEqual([tray.state.action.theme, tray.state.dice, tray.state.phase], ['energia', dice, phase])
  tray.throw({})
  await tick()
  assert.equal('theme' in log.sent[0], false)
  assert.equal(JSON.parse(storage.data.get(PENDING_KEY)).theme, 'energia')
  const again = setup({storage})
  again.tray.recover()
  assert.equal(again.tray.state.action.theme, 'energia')
})

const attackSpec = (extra = {}) => ({
  key: 'atacar',
  owner: 'ficha',
  title: 'Atacar com Katana',
  checked: true,
  plan: {
    groups: d20(1).groups,
    notes: [],
    follow: {normal: harm(1), critical: harm(2)},
  },
  body: () => ({type: 'attack', attack_id: 'k', visibility: 'personal'}),
  follow: {name: 'Katana', body: {type: 'damage', attack_id: 'k', visibility: 'personal'}},
  ...extra,
})
const harm = count => [
  {key: 'test', label: 'Dano', terms: [{kind: 'dice', sign: 1, count, sides: 10}], selection: 'all', bonus: 3},
]
const hitRow = (isCritical, details = {}) => ({
  id: 'acerto',
  result: {
    name: 'Katana',
    type: 'attack',
    total: 25,
    dice: [],
    details: {critical: {isCritical, multiplier: 2}, ...details},
  },
})
const land = async tray => {
  await tick()
  tray.landed()
}

test('ataque em duas partes: o dano só é pedido no segundo gesto, e o crítico leva o acerto como prova', async () => {
  for (const critical of [false, true]) {
    const sent = []
    const {tray} = setup({
      transport: async body => (sent.push(body), hitRow(critical && body.type === 'attack')),
    })
    tray.prepare(attackSpec())
    tray.throw()
    await land(tray)
    assert.deepEqual([tray.state.phase, sent.length], ['result', 1])
    tray.prepareDamage()
    assert.deepEqual([tray.state.phase, tray.state.dice.length, sent.length], ['ready', critical ? 2 : 1, 1])
    tray.throw()
    await tick()
    assert.equal(sent[1].type, 'damage')
    assert.equal(sent[1].critical_attack_roll_id, critical ? 'acerto' : undefined)
    assert.notEqual(sent[1].command_id, sent[0].command_id)
  }
})

test('F5 depois do acerto mantém o botão de dano; concluir apaga', async () => {
  const storage = memory(),
    options = {storage, transport: async () => hitRow(true)}
  const first = setup(options)
  first.tray.prepare(attackSpec())
  first.tray.throw()
  await land(first.tray)
  const again = setup(options)
  assert.equal(again.tray.recover(), true)
  await land(again.tray)
  assert.equal(again.tray.damage().critical, true)
  again.tray.close()
  assert.equal(storage.data.has(PENDING_KEY), false)
})

test('ficha alterada depois do acerto crítico: os mesmos dados saem como soma', async () => {
  const sent = []
  const {tray} = setup({
    transport: async body => {
      sent.push(body)
      if (body.type === 'damage') throw failure(422)
      return hitRow(true)
    },
  })
  tray.prepare(attackSpec())
  tray.throw()
  await land(tray)
  tray.prepareDamage()
  tray.throw()
  await tick()
  assert.equal(tray.state.phase, 'ready')
  assert.match(tray.state.notice, /continua valendo/)
  tray.throw()
  await tick()
  assert.deepEqual([sent[2].type, sent[2].expression, 'attack_id' in sent[2]], ['manual', '2d10+3', false])
})

test('ataque pago: um pedido só; o dano gravado aparece no segundo gesto', async () => {
  const damageRoll = {type: 'damage', name: 'Dano: Katana', total: 10, bonus: 3, dice: [], expression: harm(1)[0].terms}
  const sent = []
  const {tray, log} = setup({
    transport: async body => (sent.push(body), hitRow(false, {damageRoll})),
  })
  const groups = [...d20(1).groups, {...harm(1)[0], key: 'damage', later: true}]
  tray.prepare(attackSpec({follow: undefined, plan: {groups, notes: [], follow: null}}))
  assert.equal(tray.state.dice.length, 1)
  tray.throw()
  await land(tray)
  assert.equal(tray.state.roll.result.details.damageRoll, undefined)
  assert.match(sent[0].expected_dice, /\|1d10;all;3$/)
  tray.prepareDamage()
  tray.throw()
  assert.equal(tray.state.phase, 'moving')
  tray.landed()
  assert.deepEqual([tray.state.roll.result.total, sent.length, log.reveals.length], [10, 1, 1])
})
