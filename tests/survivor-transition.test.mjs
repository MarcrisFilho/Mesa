import test from 'node:test'
import assert from 'node:assert/strict'
import {creationDraft, finishCreation} from '../src/domain/character-creation.js'
import {prepareSurvivorTransition} from '../src/domain/rules/survivor-transition.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {createProgressionHandler} from '../supabase/functions/character-progression/handler.js'

const catalog = [
  ['combatente', 'Ataque Especial'],
  ['especialista', 'Eclético'],
  ['especialista', 'Perito'],
  ['ocultista', 'Escolhido pelo Outro Lado'],
].map(([family, name], i) => ({family, name, group_name: 'classe', nex: 5, id: `class_ability_${i}`}))
const rituals = ['Sangue', 'Energia', 'Morte'].map((element, i) => ({
  id: `ritual_${i}`,
  element,
  circle: 1,
  name: `Ritual ${i}`,
}))
export function survivorFixture() {
  const draft = creationDraft('Jogador')
  draft.name = 'Sobrevivente'
  const sheet = draft.sheet_data
  Object.assign(sheet.identity, {
    class: {id: 'sobrevivente', label: 'Sobrevivente', version: 'manual-1'},
    origin: {id: 'fixture', label: 'Origem local', version: 'manual-1'},
    notes: 'Anotação',
  })
  Object.assign(sheet.modules.origin_v1, {
    description: 'Origem.',
    ability: 'Habilidade.',
    skill_1: 'acrobacia',
    skill_2: 'artes',
  })
  sheet.attributes.agility.base = 3
  sheet.attributes.vigor.base = 3
  sheet.modules.initial_training_v1.free_skills = '["sobrevivencia","tatica"]'
  sheet.modules.survivor_specialization_v1 = {id: 'durao'}
  const saved = finishCreation(draft).sheet_data
  saved.resources.pv.current = 7
  saved.resources.pe.current = 1
  saved.resources.sanidade.current = 5
  saved.modules.token_state_v1 = {in_combat: false}
  return saved
}

const choices = {
  combatente: {class_id: 'combatente', combat_style: 'luta', combat_resistance: 'fortitude'},
  especialista: {
    class_id: 'especialista',
    training: ['luta', 'adestramento', 'atletismo', 'atualidades', 'ciencias', 'crime'],
    perito: ['acrobacia', 'crime'],
  },
  ocultista: {
    class_id: 'ocultista',
    training: ['luta', 'fortitude'],
    rituals: rituals.map(({id, element}) => ({id, element})),
  },
}
const apply = (sheet, classId, patch = {}) =>
  prepareSurvivorTransition({
    sheet,
    choices: {...choices[classId], ...patch},
    abilities: catalog,
    rituals,
    instances: [],
  })

test('Treinamento Especial aplica os ganhos do suplemento e preserva a ficha nas três classes', () => {
  for (const [classId, gain] of Object.entries({
    combatente: [8, 0, 0],
    especialista: [4, 1, 4],
    ocultista: [0, 2, 8],
  })) {
    const original = survivorFixture(),
      snapshot = structuredClone(original)
    if (classId === 'especialista') original.identity.nex = 5 // NEX legado gravado pelo criador anterior.
    const result = apply(original, classId),
      next = result.sheet
    assert.equal(next.identity.class.id, classId)
    assert.equal(next.identity.nex, 5)
    assert.deepEqual(next.attributes, snapshot.attributes)
    assert.deepEqual(next.identity.origin, snapshot.identity.origin)
    assert.equal(next.identity.notes, snapshot.identity.notes)
    assert.deepEqual(next.modules.token_state_v1, snapshot.modules.token_state_v1)
    assert.deepEqual(next.modules.survivor_specialization_v1, snapshot.modules.survivor_specialization_v1)
    assert.deepEqual(next.progression, snapshot.progression)
    assert.deepEqual(
      Object.values(result.resources).map(r => r.gain),
      gain
    )
    assert.deepEqual(
      Object.values(result.resources).map(r => r.after - r.before),
      gain
    )
    assert.deepEqual(
      Object.values(result.resources).map(r => r.currentAfter - r.current),
      gain
    )
    assert.equal(result.rituals.length, classId === 'ocultista' ? 3 : 0)
    assert.equal(result.references.length, classId === 'especialista' ? 2 : classId === 'ocultista' ? 4 : 1)
    assert.deepEqual(previewNexProgression(next, 10).path, [10])
    assert.throws(() => apply(next, classId), /indisponível/)
  }
})

test('Treinamento Especial exige escolhas, rejeita duplicatas e preserva graus existentes', () => {
  const sheet = survivorFixture()
  sheet.skills.find(skill => skill.id === 'luta').training = 'veteran'
  assert.throws(() => apply(sheet, 'combatente'), /1 perícias/)
  const result = apply(sheet, 'combatente', {training: ['pontaria']})
  assert.equal(result.sheet.skills.find(skill => skill.id === 'luta').training, 'veteran')
  assert.throws(() => apply(sheet, 'especialista', {perito: ['luta', 'crime']}), /Perito|perícias/)
  assert.throws(
    () =>
      apply(sheet, 'ocultista', {
        training: ['fortitude', 'medicina'],
        rituals: Array(3).fill(choices.ocultista.rituals[0]),
      }),
    /já conhecido/
  )
  assert.throws(() => apply(sheet, 'ocultista', {training: ['fortitude', 'medicina'], rituals: []}), /3 ritual/)
  assert.throws(() => apply(sheet, 'combatente', {combat_style: 'segredo'}), /combate/)
})

test('Edge bloqueia acesso indevido e retorna a mesma confirmação em reenvio', async () => {
  const owner = crypto.randomUUID(),
    stranger = crypto.randomUUID(),
    character = crypto.randomUUID(),
    command = crypto.randomUUID()
  const row = {id: character, owner_id: owner, revision: 1, sheet_data: survivorFixture(), name: 'Sobrevivente'}
  let writes = 0,
    saved = null
  const admin = {
    auth: {getUser: async token => ({data: {user: {id: token}}})},
    rpc: async (name, args) => {
      assert.equal(name, 'confirm_nex_progression_v2')
      writes++
      assert.deepEqual([args.p_before, args.p_after, args.p_path], [0, 5, [5]])
      saved = {id: 'event', request_hash: args.p_hash, snapshot: args.p_snapshot}
      row.sheet_data = args.p_sheet
      row.revision++
      return {data: saved}
    },
    from(table) {
      const q = {
        select: () => q,
        eq: () => q,
        single: async () => ({data: table === 'managed_accounts' ? {active: true, role: 'player'} : row}),
        maybeSingle: async () => ({data: table === 'progression_events' ? saved : {nex: 5}}),
        then(resolve) {
          return Promise.resolve({
            data: table === 'official_abilities' ? catalog : table === 'official_rituals' ? rituals : [],
          }).then(resolve)
        },
      }
      return q
    },
  }
  const handle = createProgressionHandler({admin})
  const body = {command_id: command, character_id: character, target_nex: 5, choices: choices.combatente}
  const send = (actor, payload = body) =>
    handle(
      new Request('http://local.test', {
        method: 'POST',
        headers: {authorization: `Bearer ${actor}`},
        body: JSON.stringify(payload),
      })
    )
  assert.equal((await send(stranger)).status, 403)
  const first = await send(owner),
    retry = await send(owner)
  assert.equal(first.status, 200)
  assert.equal(retry.status, 200)
  assert.deepEqual(await first.json(), await retry.json())
  assert.equal((await send(owner, {...body, choices: choices.especialista})).status, 409)
  assert.equal(writes, 1)
})
