import {validateDocument} from '../../../src/domain/contracts.js'
import {calculateResource} from '../../../src/domain/rules/character-calculations.js'
import {applyEquipmentCommand} from './equipment.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RESOURCE_KEYS = new Set(['pv', 'pe', 'sanidade'])
const ALLOWED_FIELDS = new Set(['command_id', 'character_id', 'campaign_character_id', 'resource', 'delta', 'reason'])
const MAX_INSTANCES_PER_SHEET = 500

export function createGameActionHandler({admin, allowedOrigins = []}) {
  return async function handle(req) {
    const origin = req.headers.get('origin')
    const headers = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    }

    if (origin && allowedOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin
    }

    const reply = (status, error, data) => new Response(JSON.stringify(data ?? {error}), {status, headers})

    if (origin && !allowedOrigins.includes(origin)) return reply(403, 'Origem não autorizada.')
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers})
    if (req.method !== 'POST') return reply(405, 'Método inválido.')

    try {
      const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
      if (!token) return reply(401, 'Sessão necessária.')

      const {data: auth, error: authError} = await admin.auth.getUser(token)
      if (authError || !auth?.user) return reply(401, 'Sessão inválida.')

      const actor = auth.user.id
      const raw = await req.text()
      if (raw.length > 8192) return reply(400, 'Pedido muito grande.')

      let body
      try {
        body = JSON.parse(raw)
      } catch {
        return reply(400, 'JSON inválido.')
      }
      if (['equipment_save', 'equipment_action'].includes(body?.type)) {
        const result = await applyEquipmentCommand(admin, actor, body)
        return reply(result.status, result.error, result.data)
      }
      if (raw.length > 2048) return reply(400, 'Pedido muito grande.')

      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).some(field => !ALLOWED_FIELDS.has(field)) ||
        typeof body.command_id !== 'string' ||
        !uuid.test(body.command_id) ||
        !RESOURCE_KEYS.has(body.resource) ||
        !Number.isInteger(body.delta) ||
        body.delta === 0 ||
        Math.abs(body.delta) > 1000000 ||
        typeof body.reason !== 'string' ||
        body.reason.length > 240
      ) {
        return reply(400, 'Pedido inválido.')
      }

      const personal = body.character_id ?? null
      const campaignCharacter = body.campaign_character_id ?? null
      if (
        Boolean(personal) === Boolean(campaignCharacter) ||
        (personal && (typeof personal !== 'string' || !uuid.test(personal))) ||
        (campaignCharacter && (typeof campaignCharacter !== 'string' || !uuid.test(campaignCharacter)))
      ) {
        return reply(400, 'Ficha inválida.')
      }

      const {data: context, error: contextError} = await admin.rpc('load_resource_action_context_v1', {
        p_actor: actor,
        ...(personal ? {p_personal: personal} : {p_campaign_character: campaignCharacter}),
      })
      if (contextError || !context) return reply(503, 'Dados da ação indisponíveis.')
      if (context.status === 'account') return reply(403, 'Conta indisponível.')
      if (context.status === 'sheet') return reply(404, 'Ficha indisponível.')
      if (context.status === 'campaign') return reply(404, 'Campanha indisponível.')
      if (context.status === 'forbidden') return reply(403, 'Sem permissão.')
      if (context.status !== 'ready' || !context.row || !Array.isArray(context.instances)) {
        return reply(503, 'Dados da ação indisponíveis.')
      }
      const {row, instances} = context

      if (!validateDocument('sheet', row.sheet_data)) {
        return reply(422, 'Ficha incompatível.')
      }

      // Fail closed: do not compute a maximum from a silently truncated inventory.
      if (instances.length > MAX_INSTANCES_PER_SHEET) {
        return reply(422, 'Inventário muito grande para cálculo seguro. Necessária paginação.')
      }

      const maximum = calculateResource(row.sheet_data, body.resource, instances).effective
      if (
        !Number.isFinite(maximum) ||
        maximum < 0 ||
        !Number.isFinite(row.sheet_data.resources?.[body.resource]?.current)
      ) {
        return reply(422, 'Recurso sem valores válidos.')
      }

      // Regra da mesa: o jogador pode passar do máximo de PV/PE/SAN. A
      // recuperação só para no máximo quando a ficha liga "limitar ao
      // máximo" (limit_current), igual ao cálculo da ficha no navegador.
      const current = row.sheet_data.resources[body.resource].current
      const cap = row.sheet_data.modules?.[`resource_${body.resource}`]?.limit_current
        ? maximum
        : Math.max(maximum, current + body.delta)

      const bytes = new TextEncoder().encode(JSON.stringify(body))
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')

      // Migration 10 locks the sheet, checks authorization again and verifies
      // the revision. Its instance-change trigger invalidates stale snapshots.
      const {data: saved, error: saveError} = await admin.rpc('record_resource_action', {
        p_actor: actor,
        p_command: body.command_id,
        p_hash: hash,
        p_personal: personal,
        p_campaign_character: campaignCharacter,
        p_key: body.resource,
        p_delta: body.delta,
        p_max: cap,
        p_reason: body.reason,
        p_revision: row.revision,
      })

      if (saveError || !saved) {
        return reply(409, 'Ação não confirmada. Recarregue a ficha e consulte o histórico.')
      }
      return reply(200, null, saved)
    } catch {
      return reply(500, 'Erro inesperado ao executar a ação.')
    }
  }
}
