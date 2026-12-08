import {createClient} from '@supabase/supabase-js'
import {emptySheet} from '../../src/domain/character-sheet.js'
import {createDiceHandler} from '../../supabase/functions/dice-roll/handler.js'
import {createGameActionHandler} from '../../supabase/functions/game-action/handler.js'
import {createHandler as createAuthHandler} from '../../supabase/functions/private-auth/handler.js'

export const fixtureId = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const origin = 'https://fixture.test'
const web = 'https://mesa.test'
const campaign = fixtureId(20)
const syntheticKey = 'local-audit-fixture'
const json = (data, status = 200) => Response.json(data, {status})
const idFilter = (url, key) => url.searchParams.get(key)?.replace(/^eq\./, '')

export const fixtureTables = [
  'characters',
  'campaigns',
  'campaign_members',
  'campaign_characters',
  'content_instances',
  'managed_accounts',
  'creations',
  'official_items',
  'official_item_supplements',
  'official_abilities',
  'official_rituals',
  'official_origins',
  'dice_rolls',
  'tabletop_scenes',
  'tabletop_tokens',
  'media_assets',
]
export const fixtureRpcs = [
  'consume_mesa_login',
  'resolve_mesa_login',
  'load_dice_context_v1',
  'load_resource_action_context_v1',
  'record_dice_roll_v2',
  'record_resource_action',
  'move_tabletop_token',
  'transform_tabletop_token',
  'list_encounters_v2',
  'encounter_catalog_v2',
  'save_encounter_v2',
]
export const fixtureFunctions = ['private-auth', 'game-action', 'dice-roll']

export function createAuditFixture(
  recorder,
  {role = 'jogador', users = 1, actorNumber = 1, gameAction = createGameActionHandler} = {}
) {
  const actor = fixtureId(actorNumber)
  const master = role === 'mestre'
  const owner = master ? actor : fixtureId(99)
  const scene = {id: fixtureId(21), campaign_id: campaign, status: 'active', name: 'Cena', revision: 1}
  const token = {
    id: fixtureId(22),
    scene_id: scene.id,
    x: 0.2,
    y: 0.3,
    size: 1,
    revision: 1,
    flipped: false,
    rotation: 0,
  }
  const account = {
    user_id: actor,
    username: 'fixture.audit',
    display_name: 'Fixture',
    role: master ? 'master' : 'player',
    active: true,
    must_change_password: false,
  }
  const authUser = {id: actor, email: 'fixture@example.test', aud: 'authenticated', role: 'authenticated'}
  const authResponse = {
    user: authUser,
    access_token: 'synthetic-session',
    refresh_token: 'synthetic-refresh',
    expires_in: 3600,
    token_type: 'bearer',
  }
  const campaignRow = {id: campaign, owner_id: owner, name: 'Campanha de teste', revision: 1, status: 'active'}
  const characterRows = Array.from({length: users}, (_, i) => {
    const sheet = emptySheet()
    sheet.attributes.strength = {base: 2, modifiers: []}
    sheet.skills = [
      {id: 'luta', name: 'Luta', attribute: 'strength', training: 'trained', bonus: 0, penalty: 0, modifiers: []},
    ]
    sheet.resources.pv = {current: 20, max: 30}
    sheet.resources.pe = {current: 10, max: 20}
    sheet.resources.sanidade = {current: 30, max: 40}
    return {
      id: fixtureId(2 + i),
      owner_id: i === 0 ? actor : fixtureId(50 + i),
      revision: 1,
      name: 'Agente',
      concept: '',
      ruleset: 'base',
      sheet_data: sheet,
    }
  })
  const links = characterRows.map((row, i) => ({
    id: fixtureId(30 + i),
    campaign_id: campaign,
    owner_id: row.owner_id,
    kind: 'player_character',
    name: row.name,
    revision: 1,
    link_state: 'live',
    source_character_id: row.id,
    sheet_data: emptySheet(),
  }))
  const character = characterRows[0]
  const membership = {user_id: actor, campaign_id: campaign, campaigns: campaignRow}
  const roles = {
    characters: characterRows,
    campaigns: [campaignRow],
    campaign_members: [membership],
    campaign_characters: links,
    managed_accounts: [account],
    content_instances: [],
    creations: [],
    tabletop_scenes: [scene],
    tabletop_tokens: [token],
    dice_rolls: [],
    media_assets: [],
  }
  const catalog = {id: 'fixture', name: 'Entrada de catálogo', data: {description: 'Descrição sintética'}}
  const channels = new Set()
  const commands = new Map()
  let injected = null

  function makeClient(fetcher) {
    return createClient(origin, syntheticKey, {
      auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
      global: {fetch: fetcher, headers: {Origin: web}},
    })
  }

  function project(table, url, matching) {
    const fields = url.searchParams.get('select')
    if (!fields || fields === '*') return matching
    if (table === 'campaign_members' && fields.includes('campaigns('))
      return matching.map(({campaign_id, campaigns}) => ({campaign_id, campaigns}))
    return matching.map(row =>
      Object.fromEntries(
        fields
          .split(',')
          .filter(field => Object.hasOwn(row, field))
          .map(field => [field, row[field]])
      )
    )
  }

  function select(table, url) {
    const source = roles[table] ?? [catalog]
    const matching = source.filter(row =>
      ['id', 'owner_id', 'user_id', 'campaign_id', 'revision'].every(
        key => !url.searchParams.get(key)?.startsWith('eq.') || String(row[key]) === idFilter(url, key)
      )
    )
    return project(table, url, matching)
  }

  function rpc(name, body) {
    if (name === 'consume_mesa_login') return true
    if (name === 'resolve_mesa_login') return [{email: authUser.email, active: true}]
    if (name === 'load_resource_action_context_v1')
      return {status: 'ready', row: {revision: character.revision, sheet_data: character.sheet_data}, instances: []}
    if (name === 'load_dice_context_v1')
      return {
        account,
        prior: null,
        expired: null,
        personal: character,
        instances: [],
        campaign: campaignRow,
        member: membership,
        link: links[0],
      }
    if (name === 'record_dice_roll_v2') {
      const row = {
        id: body.p_command,
        actor_id: actor,
        command_id: body.p_command,
        request_hash: body.p_hash,
        campaign_id: body.p_campaign,
        result: body.p_result,
        visibility: body.p_visibility,
      }
      return row
    }
    if (name === 'record_resource_action') {
      if (commands.has(body.p_command)) return commands.get(body.p_command)
      const resource = character.sheet_data.resources[body.p_key]
      const before = resource.current
      resource.current += body.p_delta
      character.revision++
      const row = {
        id: body.p_command,
        before_value: before,
        after_value: resource.current,
        resulting_revision: character.revision,
      }
      commands.set(body.p_command, row)
      return row
    }
    if (name === 'move_tabletop_token') Object.assign(token, {x: body.p_x, y: body.p_y, revision: token.revision + 1})
    if (name === 'transform_tabletop_token') {
      for (const field of ['size', 'rotation', 'flipped'])
        if (body['p_' + field] !== null) token[field] = body['p_' + field]
      token.revision++
    }
    if (name === 'move_tabletop_token' || name === 'transform_tabletop_token') return token
    if (name === 'list_encounters_v2' || name === 'encounter_catalog_v2') return []
    if (name === 'save_encounter_v2') return body.p_encounter
    throw new Error('RPC sem fixture')
  }

  async function backend(request) {
    request.signal.throwIfAborted()
    const url = new URL(request.url)
    const [service, , name, endpoint] = url.pathname.split('/').filter(Boolean)
    if (service === 'auth') {
      if (name === 'logout') return new Response(null, {status: 204})
      return json(name === 'user' ? authUser : authResponse)
    }
    if (service === 'functions' && handlers[name]) return handlers[name](request)
    if (service === 'rest' && name === 'rpc') return json(rpc(endpoint, await request.json()))
    if (service === 'rest' && fixtureTables.includes(name)) {
      if (injected === name) {
        injected = null
        return json({message: 'Falha sintética', code: 'fixture'}, 400)
      }
      const body = request.body ? await request.json() : null
      if (request.method === 'PATCH' && name === 'characters')
        Object.assign(character, body, {revision: character.revision + 1})
      if (request.method === 'POST' && name === 'characters') characterRows.push({id: fixtureId(80), ...body})
      if (request.method === 'POST' && name === 'content_instances')
        roles.content_instances.push({id: fixtureId(81), ...body})
      if (request.method === 'POST' && name === 'media_assets')
        roles.media_assets.push({id: fixtureId(120), object_path: 'fixture/synthetic.png', ...body})
      if (request.method === 'PATCH' && name === 'media_assets') Object.assign(roles.media_assets[0], body)
      const rows =
        request.method === 'PATCH' && name === 'characters'
          ? project(name, url, [character])
          : request.method === 'POST' && name === 'characters'
            ? [{id: fixtureId(80)}]
            : select(name, url)
      if (request.method === 'DELETE' && name === 'content_instances') roles.content_instances.length = 0
      if (request.headers.get('accept')?.includes('object+json')) return json(rows[0] ?? null)
      return json(rows)
    }
    if (service === 'storage' && endpoint === 'sign') return json({signedURL: '/object/sign/fixture'})
    if (service === 'storage' && name === 'object' && request.method === 'POST')
      return json({Key: 'mesa-images/fixture/synthetic.png', Id: fixtureId(120)}, 201)
    throw new Error('Endpoint sem fixture')
  }

  const internalFetch = recorder.observeFetch(backend, 'edge-internal', origin)
  const admin = makeClient(internalFetch)
  const handlers = {
    'private-auth': createAuthHandler({
      admin,
      authClient: () => admin,
      fetcher: internalFetch,
      env: {
        ALLOWED_ORIGINS: web,
        LOGIN_RATE_SECRET: 'synthetic-salt',
        SUPABASE_URL: origin,
        SUPABASE_ANON_KEY: syntheticKey,
      },
    }),
    'game-action': gameAction({admin, allowedOrigins: [web]}),
    'dice-roll': createDiceHandler({
      admin,
      allowedOrigins: [web],
      die: () => 3,
      loadContext: args => admin.rpc('load_dice_context_v1', args),
    }),
  }
  const browserFetch = recorder.observeFetch(backend, 'client', origin)
  const client = makeClient(browserFetch)

  client.channel = topic => {
    if (!topic.startsWith('mesa-dice-') && !topic.startsWith('mesa-scenes-')) throw Error('Canal sem fixture local')
    const service = topic.startsWith('mesa-dice-') ? 'history' : 'scenes'
    const listeners = []
    const channel = {
      service,
      listeners,
      on(_kind, filter, handler) {
        listeners.push({filter, handler})
        return channel
      },
      subscribe(status) {
        channel.status = status
        channels.add(channel)
        recorder.realtime('join', service)
        return channel
      },
    }
    return channel
  }
  client.removeChannel = async channel => {
    if (channels.delete(channel)) recorder.realtime('leave', channel.service)
  }

  return {
    actor,
    master,
    owner,
    campaign,
    character,
    token,
    scene,
    client,
    injectError(table) {
      injected = table
    },
    preflight: () => browserFetch(origin + '/functions/v1/private-auth', {method: 'OPTIONS', headers: {Origin: web}}),
    simulateStatus(service, status = 'SUBSCRIBED') {
      for (const channel of channels) if (channel.service === service) channel.status?.(status)
    },
    emit(table, eventType, row) {
      for (const channel of channels) {
        const matches = channel.listeners.filter(
          ({filter}) => filter.table === table && (filter.event === '*' || filter.event === eventType)
        )
        if (!matches.length) continue
        const payload = {schema: 'public', table, eventType, new: row, old: {}}
        recorder.realtime('dataReceived', channel.service, payload)
        for (const {handler} of matches) handler(payload)
      }
    },
  }
}
