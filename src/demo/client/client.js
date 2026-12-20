import {createDiceHandler} from '../../../supabase/functions/dice-roll/handler.js'
import {createGameActionHandler} from '../../../supabase/functions/game-action/handler.js'
import {fold} from '../../domain/mural-state.js'
import {registerSvg, svgBlob, ticketSvg} from '../case/art.js'
import {CATALOG} from '../case/catalog.js'
import {muralSearch, muralSync} from '../state/mural.js'
import {createChannels} from './channels.js'
import {createQuery, unavailable} from './query.js'

// Miniatura como a do catálogo real: imagem pequena em base64. Sem canvas, o mural espera a grande.
async function thumbnail(blob) {
  if (!globalThis.document) return null
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = 420 / Math.max(image.naturalWidth, image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.naturalWidth * scale)
    canvas.height = Math.round(image.naturalHeight * scale)
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', 0.8).split(',')[1]
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Faz o papel do cliente Supabase para os componentes reais do MESA. As regras de rolagem e de
// recursos são os mesmos módulos das Edge Functions, executados aqui no navegador com os dados
// da sessão. Nenhum método abre conexão.
export function createDemoClient(session) {
  const now = () => session.state.case
  const tables = {
    characters: () => [now().sheet],
    content_instances: () => now().instances,
    dice_rolls: () => now().rolls,
    tabletop_tokens: () => [now().token],
    campaigns: () => [{id: now().ids.campaign, name: 'Último embarque', owner_id: now().ids.master, status: 'active'}],
    campaign_characters: () => [
      {
        id: now().ids.link,
        campaign_id: now().ids.campaign,
        owner_id: now().ids.user,
        source_character_id: now().ids.character,
        kind: 'player_character',
        link_state: 'live',
        name: now().sheet.name,
      },
    ],
    media_assets: () =>
      Promise.all(
        assets().map(async ({id, object_path, blob, small}) => ({
          id,
          object_path,
          byte_size: blob.size,
          thumbnail_data: await small,
        }))
      ),
  }
  const read = table => tables[table]?.() ?? CATALOG[table] ?? []
  let files
  function assets() {
    const pages = now().mural.deliveries.map(delivery => delivery.pages[0])
    if (files?.[0].id !== pages[0].asset)
      files = [ticketSvg, registerSvg].map((draw, index) => {
        const blob = svgBlob(draw())
        return {
          id: pages[index].asset,
          object_path: 'demo/' + pages[index].asset + '.svg',
          blob,
          small: thumbnail(blob),
        }
      })
    return files
  }
  async function write(table, op, rows, payload) {
    if (table === 'content_instances' && op === 'insert') return session.perform('instance.insert', {payload})
    if (!rows[0] && ['characters', 'content_instances'].includes(table)) return null
    const {id, revision} = rows[0] ?? {}
    if (table === 'characters' && op === 'update') return session.perform('sheet.update', {revision, payload})
    if (table === 'content_instances' && op === 'update')
      return session.perform('instance.update', {id, revision, payload})
    if (table === 'content_instances' && op === 'delete') return session.perform('instance.delete', {id, revision})
    throw Object.assign(new Error(unavailable.message), {code: unavailable.code})
  }

  // ------------------------------------------------------------ regras do servidor
  const plain = () => now().instances.map(({id, data}) => ({id, data}))
  const rpc = {
    load_resource_action_context_v1: async () => ({status: 'ready', row: now().sheet, instances: plain()}),
    record_resource_action: p =>
      session.perform('resource', {
        command: p.p_command,
        key: p.p_key,
        delta: p.p_delta,
        max: p.p_max,
        reason: p.p_reason,
        revision: p.p_revision,
      }),
    record_dice_roll_v2: p =>
      session.perform('roll', {
        row: {
          actor_id: p.p_actor,
          command_id: p.p_command,
          request_hash: p.p_hash,
          character_id: p.p_personal,
          campaign_character_id: p.p_campaign_character,
          campaign_id: p.p_campaign,
          visibility: p.p_visibility,
          action_type: p.p_type,
          name: p.p_name,
          result: p.p_result,
        },
      }),
    move_tabletop_token: ({p_x: x, p_y: y, p_revision: revision}) => session.perform('token.move', {x, y, revision}),
    transform_tabletop_token: ({p_size: size, p_rotation: rotation, p_flipped: flipped, p_revision: revision}) =>
      session.perform('token.change', {
        revision,
        patch: Object.fromEntries(
          Object.entries({size, rotation, flipped}).filter(([, value]) => value !== null && value !== undefined)
        ),
      }),
    case_sync: async () => muralSync(now()),
    case_apply: ({p_op, p_ops}) => session.perform('mural.apply', {op: p_op, ops: p_ops}),
    case_read_delivery: ({p_delivery}) => session.perform('mural.read', {delivery: p_delivery}),
    case_search: async ({p_text}) => muralSearch(now(), p_text, fold),
  }
  const call = async (name, args) => {
    if (!rpc[name]) return {data: null, error: unavailable}
    try {
      return {data: structuredClone(await rpc[name](args ?? {})), error: null}
    } catch (error) {
      return {data: null, error: {message: error.message, code: error.code ?? 'P0001'}}
    }
  }
  const from = table => createQuery(table, {read, write})
  const getUser = async () => ({data: {user: {id: now().ids.user}}, error: null})
  const admin = {auth: {getUser}, rpc: call, from}
  async function loadContext({p_command, p_personal, p_campaign, p_critical_source}) {
    const {ids, role, rolls, sheet} = now()
    const master = role === 'master'
    return {
      data: structuredClone({
        account: {active: true, must_change_password: false, role},
        prior: rolls.find(row => row.command_id === p_command) ?? null,
        expired: null,
        campaign: p_campaign === ids.campaign ? {owner_id: master ? ids.user : ids.master} : null,
        member: {user_id: ids.user},
        personal: p_personal === ids.character ? sheet : null,
        link: {id: ids.link},
        campaignCharacter: null,
        critical: rolls.find(row => row.id === p_critical_source) ?? null,
        instances: plain(),
      }),
    }
  }
  const functions = {
    'dice-roll': createDiceHandler({admin, loadContext}),
    'game-action': createGameActionHandler({admin}),
  }
  async function invoke(name, {body} = {}) {
    if (!functions[name]) return {data: null, error: unavailable}
    // Request só embala o pedido para o módulo do servidor. Ele nunca é enviado.
    const response = await functions[name](
      new Request('https://demo.invalid/' + name, {
        method: 'POST',
        headers: {authorization: 'Bearer demo'},
        body: JSON.stringify(body),
      })
    )
    if (response.ok) return {data: await response.json(), error: null, response}
    return {data: null, error: {message: 'Ação recusada.', context: response}, response}
  }

  const refused = async () => ({data: null, error: unavailable})
  return {
    from,
    rpc: call,
    functions: {invoke},
    ...createChannels(session, () => now().ids.user),
    realtime: {setAuth: async () => {}},
    auth: {getUser, getSession: async () => ({data: {session: {user: {id: now().ids.user}}}, error: null})},
    storage: {
      from: () => ({
        async download(path) {
          const file = assets().find(item => item.object_path === path)
          return file ? {data: file.blob, error: null} : {data: null, error: unavailable}
        },
        createSignedUrl: refused,
        upload: refused,
        remove: refused,
      }),
    },
  }
}
