import test from 'node:test'
import assert from 'node:assert/strict'
import {validateDocument} from '../src/domain/contracts.js'
import {calculateResource} from '../src/domain/rules/character-calculations.js'
import {MuralStore} from '../src/mural/store.js'
import {createDemoClient} from '../src/demo/client/client.js'
import {DESK} from '../src/demo/case/documents.js'
import {caseItems} from '../src/demo/state/mural.js'
import {maxPv} from '../src/demo/state/case.js'
import {FULL, SIMPLE, stepPhases} from '../src/demo/guide/steps.js'
import {currentStep, tally} from '../src/demo/guide/engine.js'
import {DemoSession, sweep} from '../src/demo/state/session.js'

const memory = (saved = null) => ({
  saved,
  read() {
    return this.saved && JSON.parse(this.saved)
  },
  write(state) {
    this.saved = JSON.stringify(state)
  },
  clear() {
    this.saved = null
  },
})
const open = storage => {
  const session = new DemoSession({storage: storage ?? memory(), host: undefined})
  return {session, client: createDemoClient(session)}
}
const roll = (client, session, extra = {}) =>
  client.functions.invoke('dice-roll', {
    body: {
      command_id: crypto.randomUUID(),
      type: 'skill',
      character_id: session.state.case.ids.character,
      ...(extra.type ? {} : {skill_id: 'percepcao'}),
      visibility: 'personal',
      ...extra,
    },
  })
const resource = (client, session, delta) =>
  client.functions.invoke('game-action', {
    body: {
      command_id: crypto.randomUUID(),
      character_id: session.state.case.ids.character,
      resource: 'pv',
      delta,
      reason: 'Treino',
    },
  })
const at = session => currentStep(session.state.guide)?.id

test('Lia é uma ficha válida pelas regras atuais', () => {
  const {session} = open()
  const {sheet, instances} = session.state.case
  assert.ok(validateDocument('sheet', sheet.sheet_data))
  for (const row of instances) assert.ok(validateDocument('instance', row.data), row.data.snapshot.name)
  const rows = instances.map(({id, data}) => ({id, data}))
  const max = key => calculateResource(sheet.sheet_data, key, rows).effective
  assert.deepEqual([max('pv'), max('pe'), max('sanidade')], [18, 4, 16])
  const trained = sheet.sheet_data.skills.filter(skill => skill.training === 'trained')
  assert.equal(trained.length, 10, 'as duas da origem entram pelo cálculo')
})

test('rolagem usa a regra do servidor, solta o rádio com qualquer número e não repete o comando', async () => {
  const {session, client} = open()
  const command_id = crypto.randomUUID()
  const first = await roll(client, session, {command_id})
  assert.equal(first.error, null)
  assert.equal(first.data.result.bonus, 5)
  const again = await roll(client, session, {command_id})
  assert.equal(again.data.id, first.data.id)
  assert.equal(session.state.case.rolls.length, 1)
  assert.equal(session.state.case.clues.radio, true)
})

test('percurso simples: seis fatos, cada um avança uma vez', async () => {
  const {session, client} = open()
  await session.perform('guide.start', {mode: 'simple'})
  assert.equal(at(session), 'simples-percepcao')
  await session.perform('ticket.open')
  assert.equal(at(session), 'simples-percepcao', 'fato de outra etapa não avança')
  await roll(client, session)
  assert.equal(at(session), 'simples-bilhete')
  await roll(client, session)
  assert.equal(at(session), 'simples-bilhete', 'rolar de novo não avança')
  await session.perform('ticket.open')
  assert.equal(await session.perform('drawer.open'), 'far')
  assert.equal(at(session), 'simples-token')
  const move = await client.rpc('move_tabletop_token', {p_x: 0.3, p_y: 0.3, p_revision: 1})
  assert.equal(move.error, null)
  assert.match(session.state.guide.hint, /Quase/)
  await client.rpc('move_tabletop_token', {p_x: DESK.x, p_y: DESK.y, p_revision: 2})
  assert.equal(at(session), 'simples-gaveta')
  assert.equal(await session.perform('drawer.open'), 'open')
  await session.perform('signal', {type: 'mural.opened'})
  assert.equal(at(session), 'simples-ligacao')
  await session.perform('mural.connect')
  assert.equal(session.state.guide.finished, 'simple')
  assert.equal(tally(session.state.guide, 'simple').done.length, 6)
  assert.equal(session.state.case.mural.links[0].title, '23:17')
})

test('pular tudo nunca trava, entrega o pré-requisito e deixa a etapa como pulada', async () => {
  for (const [mode, steps] of [
    ['simple', SIMPLE],
    ['full', FULL],
  ]) {
    const {session} = open()
    await session.perform('guide.start', {mode})
    for (const step of steps) {
      assert.equal(at(session), step.id)
      const {clues, role, token} = session.state.case
      if (step.needs.includes('register')) assert.ok(clues.register, step.id)
      if (step.needs.includes('radio')) assert.ok(clues.radio, step.id)
      if (step.needs.includes('desk')) assert.equal(token.x, DESK.x, step.id)
      assert.equal(role, step.role, step.id)
      await session.perform('guide.skip')
    }
    assert.equal(session.state.guide.finished, mode)
    assert.equal(tally(session.state.guide, mode).skipped.length, steps.length)
  }
})

test('voltar não refaz a ação e rever usa Avançar', async () => {
  const {session, client} = open()
  await session.perform('guide.start', {mode: 'simple'})
  await roll(client, session)
  await session.perform('guide.back')
  assert.equal(at(session), 'simples-percepcao')
  assert.equal(session.state.case.rolls.length, 1)
  await roll(client, session)
  assert.equal(at(session), 'simples-percepcao', 'etapa feita não avança de novo')
  await session.perform('guide.next')
  assert.equal(at(session), 'simples-bilhete')
})

test('pausa segura o avanço e trocar de percurso conserva o caso', async () => {
  const {session, client} = open()
  await session.perform('guide.start', {mode: 'simple'})
  await session.perform('guide.pause')
  await roll(client, session)
  assert.equal(at(session), 'simples-percepcao')
  await session.perform('guide.resume')
  await roll(client, session)
  const {ids, rolls} = session.state.case
  await session.perform('guide.start', {mode: 'full'})
  assert.equal(session.state.case.ids.character, ids.character)
  assert.equal(session.state.case.rolls.length, rolls.length)
  await session.perform('guide.start', {mode: 'simple'})
  assert.equal(at(session), 'simples-bilhete', 'o outro percurso continua de onde parou')
})

test('recursos: perder e devolver PV conclui; sair no meio restaura', async () => {
  const {session, client} = open()
  const pv = () => session.state.case.sheet.sheet_data.resources.pv.current
  await session.perform('guide.start', {mode: 'full', step: 'ficha-recursos'})
  const max = maxPv(session.state.case)
  assert.equal((await resource(client, session, -1)).data.after_value, max - 1)
  assert.equal(session.state.guide.phase, 1)
  await resource(client, session, 1)
  assert.equal(at(session), 'ficha-pericias')
  await session.perform('guide.start', {mode: 'full', step: 'ficha-recursos', fresh: true})
  await resource(client, session, -5)
  assert.equal(pv(), max - 5)
  await session.perform('guide.skip')
  assert.equal(pv(), max)
})

test('percurso completo: 18 etapas concluídas pelos fatos', async () => {
  const {session, client} = open()
  const order = [
    {id: 'a', name: 'Lia Campos'},
    {id: 'b', name: 'Vigia'},
  ]
  const facts = {
    'folder.opened': () => session.perform('folder.open'),
    'roll.attribute': () => roll(client, session, {type: 'attribute', attribute_id: 'intellect'}),
    'pv.lost': () => resource(client, session, -1),
    'pv.restored': () => resource(client, session, 1),
    'roll.percepcao': () => roll(client, session),
    'ticket.opened': () => session.perform('ticket.open'),
    'token.desk': () => session.perform('token.move', DESK),
    roll: () => roll(client, session, {visibility: 'campaign', campaign_id: session.state.case.ids.campaign}),
    'role.master': () => session.perform('role', {role: 'master'}),
    'role.player': () => session.perform('role', {role: 'player'}),
    'combat.started': () => session.perform('combat.start', {order}),
    'combat.turn': () => session.perform('combat.next'),
    'combat.ended': () => session.perform('combat.end'),
    'register.revealed': () => session.perform('register.reveal'),
    'doc.register': () => client.rpc('case_read_delivery', {p_delivery: session.state.case.mural.deliveries[1].id}),
    'mural.beside': () => session.perform('mural.beside'),
    'mural.linked': () => session.perform('mural.connect'),
    'mural.noted': () => session.perform('mural.suggest', {text: 'Mesma viagem.'}),
    'case.concluded': async () => {
      assert.equal(await session.perform('conclude', {platform: 2}), false)
      assert.match(session.state.guide.hint, /linha destacada/)
      return session.perform('conclude', {platform: 4})
    },
  }
  await session.perform('guide.start', {mode: 'full'})
  assert.equal(FULL.length, 18)
  for (const step of FULL) {
    assert.equal(at(session), step.id)
    assert.equal(session.state.case.role, step.role, step.id)
    for (const {event} of stepPhases(step)) await (facts[event] ?? (() => session.perform('signal', {type: event})))()
    assert.equal(session.state.guide.tours.full.status[step.id], 'done', step.id)
  }
  assert.equal(session.state.guide.finished, 'full')
})

test('no percurso completo só o mestre libera o registro', async () => {
  const {session} = open()
  await session.perform('guide.start', {mode: 'full', step: 'mesa-acoes'})
  assert.equal(await session.perform('drawer.open'), 'locked')
  await assert.rejects(session.perform('register.reveal'), /mestre/)
})

test('mural: o componente real liga uma vez, desfaz, refaz e mantém os documentos', async t => {
  globalThis.document = {addEventListener() {}, removeEventListener() {}, visibilityState: 'visible'}
  globalThis.window = {addEventListener() {}, removeEventListener() {}}
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  const {session, client} = open()
  const store = new MuralStore(client, session.state.case.ids.campaign)
  await store.open()
  assert.equal(store.getState().items.size, 1, 'o registro só aparece depois de encontrado')
  await session.perform('free.ready')
  assert.equal(store.getState().items.size, 2)
  const {ticket, register} = caseItems(session.state.case.mural)
  const link = (from, to) => store.commit([store.add('link', {from, to, kind: 'observed', from_at: {}, to_at: {}})])
  await link(register.id, ticket.id)
  await link(ticket.id, register.id)
  assert.equal(session.state.case.mural.links.length, 1)
  assert.equal([...store.getState().links.values()][0].title, '23:17')
  store.undoStack.pop()
  store.undo()
  await store.flush()
  assert.equal(session.state.case.mural.links.length, 0)
  store.redo()
  await store.flush()
  assert.equal(session.state.case.mural.links.length, 1)
  await store.commit([{t: 'item', op: 'del', id: ticket.id}])
  assert.equal(session.state.case.mural.items.length, 2, 'documento do caso não se perde')
  store.close()
})

test('recarregar retoma, dado estragado recomeça e recomeçar troca os ids', async () => {
  const storage = memory()
  const {session} = open(storage)
  await session.perform('guide.start', {mode: 'simple'})
  await session.perform('guide.skip')
  const again = open(storage).session
  assert.ok(again.resumed)
  assert.deepEqual(again.state, JSON.parse(JSON.stringify(session.state)))
  const before = session.state.case.ids.character
  await session.perform('restart')
  assert.notEqual(session.state.case.ids.character, before)
  assert.equal(session.state.guide.mode, null)
  assert.equal(open(memory('{"v":1}')).session.resumed, false)
})

test('aba duplicada vira outra sessão com o mesmo caso', async () => {
  const held = new Set()
  const locks = {
    async request(name, _, run) {
      if (held.has(name)) return run(null)
      held.add(name)
      void run({name})
    },
  }
  const storage = memory()
  const first = open(storage).session
  await first.perform('folder.open')
  await first.claim(locks)
  const second = open(memory(storage.saved)).session
  await second.claim(locks)
  assert.notEqual(second.state.session, first.state.session)
  assert.equal(second.state.case.folder, true)
})

test('sair limpa só o que é da demo', () => {
  const data = new Map([
    ['mesa-mural-prefs:demo-1', '{}'],
    ['mesa-mural-prefs:pessoa-real', '{}'],
    ['outra', '1'],
  ])
  const storage = {
    get length() {
      return data.size
    },
    key: index => [...data.keys()][index],
    removeItem: key => data.delete(key),
  }
  assert.deepEqual(sweep(['demo-1'], storage), ['mesa-mural-prefs:demo-1'])
  assert.equal(data.size, 2)
})

test('o que não existe na demo é recusado, e nada usa a rede', async t => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = () => {
    calls++
    throw new Error('rede')
  }
  t.after(() => {
    globalThis.fetch = original
  })
  const {session, client} = open()
  assert.ok((await client.rpc('claim_official_ritual', {})).error)
  assert.ok((await client.functions.invoke('manage-users', {body: {}})).error)
  assert.ok((await client.from('characters').delete().eq('id', session.state.case.ids.character)).error)
  assert.ok((await client.from('campaigns').insert({name: 'x'})).error)
  assert.ok((await client.storage.from('mesa-images').upload('a', new Blob([]))).error)
  await roll(client, session)
  assert.equal(calls, 0)
})
