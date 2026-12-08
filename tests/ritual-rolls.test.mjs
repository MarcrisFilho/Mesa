import test from 'node:test'
import assert from 'node:assert/strict'
import {emptySheet} from '../src/domain/character-sheet.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {ritualVersions} from '../src/domain/rules/ritual-rolls.js'
import {seededCatalog} from './helpers/official-catalogs.mjs'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = id(1),
  personal = id(2),
  campaign = id(3),
  instance = id(4)
const seed = await seededCatalog('20261119120000_official_rituals.sql', 'official_rituals')
const official = new Map(seed.map(({id, data}) => [id, {name: data.nome, data}]))
const sheet = emptySheet()
sheet.resources = {pv: {current: 9, max: 20}, pe: {current: 4, max: 7}}

function backend({role = 'player', campaignOwner = id(9), member = true, items = []} = {}) {
  const calls = [],
    history = new Map(),
    lookups = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: table => ({
      select() {
        assert.equal(table, 'official_rituals')
        return this
      },
      eq(field, value) {
        assert.equal(field, 'id')
        this.id = value
        return this
      },
      async maybeSingle() {
        lookups.push(this.id)
        return {data: official.get(this.id) ?? null}
      },
    }),
    async rpc(fn, args) {
      assert.equal(fn, 'record_dice_roll_v2')
      calls.push(args)
      const row = {
        id: id(100 + calls.length),
        actor_id: args.p_actor,
        command_id: args.p_command,
        request_hash: args.p_hash,
        visibility: args.p_visibility,
        action_type: args.p_type,
        campaign_id: args.p_campaign,
        result: args.p_result,
      }
      history.set(row.command_id, row)
      return {data: row}
    },
  }
  const handler = createDiceHandler({
    admin,
    die: sides => Math.min(4, sides),
    loadContext: async params => ({
      data: {
        account: {active: true, must_change_password: false, role},
        prior: history.get(params.p_command),
        campaign: {owner_id: campaignOwner},
        member,
        link: true,
        personal: {id: personal, owner_id: actor, revision: 1, name: 'Agente', sheet_data: sheet},
        instances: items,
      },
    }),
  })
  const roll = async fields => {
    const body = {
      command_id: crypto.randomUUID(),
      type: 'ritual',
      character_id: personal,
      visibility: 'personal',
      ritual_id: 'cicatrizacao',
      ritual_version: 'normal',
      ritual_formula: '3d8+3',
      ...fields,
    }
    const reply = await handler(
      new Request('https://mesa.test/dice', {
        method: 'POST',
        headers: {authorization: 'Bearer token'},
        body: JSON.stringify(body),
      })
    )
    return {status: reply.status, data: await reply.json()}
  }
  return {roll, calls, lookups}
}

test('Cicatrização registra o ritual e a versão com os dados e o modificador, sem alterar recursos', async () => {
  const server = backend(),
    resources = structuredClone(sheet.resources)
  for (const [ritual_version, nome, ritual_formula, count, bonus] of [
    ['normal', 'Normal', '3d8+3', 3, 3],
    ['discente', 'Discente', '5d8+5', 5, 5],
    ['verdadeiro', 'Verdadeiro', '7d8+7', 7, 7],
  ]) {
    const request = {ritual_version, ritual_formula, command_id: crypto.randomUUID()}
    const {status, data} = await server.roll(request)
    assert.equal(status, 200, JSON.stringify(data))
    assert.equal(data.result.name, 'Cicatrização · ' + nome)
    assert.deepEqual(data.result.details, {ritual: 'Cicatrização', version: nome, formula: ritual_formula})
    assert.equal(data.result.total, count * 4 + bonus)
    assert.equal(data.result.dice.length, count)
    assert.ok(data.result.dice.every(die => die.selected && die.value === 4 && die.sides === 8))
    assert.equal(data.action_type, 'manual')
    assert.equal((await server.roll(request)).data.id, data.id)
  }
  assert.equal(server.calls.length, 3)
  assert.deepEqual(sheet.resources, resources)
})

test('respeita propriedade da instância e seleciona apenas a expressão da versão pedida', async () => {
  const saved = {
    type: 'ritual',
    name: 'Ecos',
    description: 'Role 1d4 ou 2d6 + 2.',
    mechanics: {
      variants: [
        {
          id: 'discente',
          description: 'Ignore 9d20.',
          effects: [{dice: {count: 2, sides: 8, modifier: 5}}, {dice: {count: 2, sides: 10, modifier: -1}}],
        },
      ],
    },
  }
  const server = backend({items: [{id: instance, data: {snapshot: saved}}]})
  const options = {ritual_id: undefined, ritual_instance_id: instance, ritual_version: 'variant:0'}
  assert.deepEqual(
    ritualVersions(null, saved)[1].dice.map(die => die.label),
    ['2d8+5', '2d10-1']
  )
  const result = await server.roll({...options, ritual_formula: '2d10-1'})
  assert.equal(result.status, 200, JSON.stringify(result.data))
  assert.equal(result.data.result.name, 'Ecos · Discente')
  assert.equal(result.data.result.total, 7)
  assert.equal((await server.roll({...options, ritual_formula: '9d20'})).status, 422)
  assert.equal((await server.roll({...options, ritual_formula: '2d10-1', ritual_instance_id: id(44)})).status, 422)
  assert.equal((await server.roll({ritual_id: 'cineraria'})).status, 422)
  assert.equal((await server.roll({ritual_version: 'discente', ritual_formula: '3d8+3'})).status, 422)
  assert.equal((await server.roll({expression: '20d20'})).status, 400)
  assert.equal(server.calls.length, 1)
})

test('campanha mantém rolagens públicas e restringe as ocultas ao mestre autorizado', async () => {
  const options = {campaign_id: campaign, visibility: 'master'}
  const player = backend()
  assert.equal((await player.roll(options)).status, 403)
  assert.equal(player.lookups.length, 0)
  assert.equal((await player.roll({...options, visibility: 'campaign'})).data.visibility, 'campaign')
  assert.equal((await backend({member: false}).roll({...options, visibility: 'campaign'})).status, 403)
  const master = backend({role: 'master', campaignOwner: actor})
  assert.equal((await master.roll(options)).data.visibility, 'master')
  assert.deepEqual(
    master.calls.map(call => [call.p_visibility, call.p_campaign, call.p_revision]),
    [['master', campaign, 1]]
  )
})
