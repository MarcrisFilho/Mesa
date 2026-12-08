// Cópia fiel de supabase/functions/game-action/handler.js no commit e7de81a (produção estável
// anterior ao LOW EGRESS). Usada por low-egress-release.test.mjs sem depender do histórico do Git.
// Os imports relativos são resolvidos a partir do caminho original da função.
import { validateDocument } from '../../../src/domain/contracts.js'
import { calculateResource } from '../../../src/domain/rules/character-calculations.js'
import { applyEquipmentCommand } from './equipment.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RESOURCE_KEYS = new Set(['pv', 'pe', 'sanidade'])
const ALLOWED_FIELDS = new Set([
  'command_id', 'character_id', 'campaign_character_id',
  'resource', 'delta', 'reason'
])
const MAX_INSTANCES_PER_SHEET = 500

export function createGameActionHandler({ admin, allowedOrigins = [] }) {
  return async function handle(req) {
    const origin = req.headers.get('origin')
    const headers = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    }

    if (origin && allowedOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin
    }

    const reply = (status, error, data) => new Response(
      JSON.stringify(data ?? { error }),
      { status, headers }
    )

    if (origin && !allowedOrigins.includes(origin)) return reply(403, 'Origem não autorizada.')
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (req.method !== 'POST') return reply(405, 'Método inválido.')

    try {
      const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
      if (!token) return reply(401, 'Sessão necessária.')

      const { data: auth, error: authError } = await admin.auth.getUser(token)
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
      if (['equipment_save','equipment_action'].includes(body?.type)) {
        const result=await applyEquipmentCommand(admin,actor,body)
        return reply(result.status,result.error,result.data)
      }
      if (raw.length > 2048) return reply(400, 'Pedido muito grande.')

      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some((field) => !ALLOWED_FIELDS.has(field))
        || typeof body.command_id !== 'string' || !uuid.test(body.command_id)
        || !RESOURCE_KEYS.has(body.resource)
        || !Number.isInteger(body.delta) || body.delta === 0
        || Math.abs(body.delta) > 1000000
        || typeof body.reason !== 'string' || body.reason.length > 240) {
        return reply(400, 'Pedido inválido.')
      }

      const personal = body.character_id ?? null
      const campaignCharacter = body.campaign_character_id ?? null
      if (Boolean(personal) === Boolean(campaignCharacter)
        || (personal && (typeof personal !== 'string' || !uuid.test(personal)))
        || (campaignCharacter && (typeof campaignCharacter !== 'string' || !uuid.test(campaignCharacter)))) {
        return reply(400, 'Ficha inválida.')
      }

      const table = personal ? 'characters' : 'campaign_characters'
      const id = personal ?? campaignCharacter
      // public.characters has NO campaign_id. Select only columns that exist.
      const fields = personal
        ? 'id,owner_id,revision,sheet_data'
        : 'id,owner_id,campaign_id,revision,sheet_data'
      const column = personal ? 'character_id' : 'campaign_character_id'
      const [accountResult, sheetResult, instanceResult] = await Promise.all([
        admin.from('managed_accounts').select('active,must_change_password,role').eq('user_id', actor).single(),
        admin.from(table).select(fields).eq('id', id).single(),
        admin.from('content_instances').select('id,data').eq(column, id).limit(MAX_INSTANCES_PER_SHEET + 1)
      ])
      const {data:account,error:accountError}=accountResult
      if(accountError||!account?.active||account.must_change_password)return reply(403,'Conta indisponível.')
      const {data:row,error}=sheetResult
      if (error || !row) return reply(404, 'Ficha indisponível.')
      const {data:instances,error:instanceError}=instanceResult
      if(instanceError)return reply(503,'Itens indisponíveis.')

      if (personal && row.owner_id !== actor) {
        if (!['admin', 'master'].includes(account.role)) return reply(403, 'Sem permissão.')
        const { data:links,error:linkError } = await admin.from('campaign_characters').select('campaign_id').eq('source_character_id',personal).eq('owner_id',row.owner_id).eq('link_state','live')
        if(linkError||!links?.length)return reply(403,'Sem permissão.')
        const {data:campaigns,error:campaignError}=await admin.from('campaigns').select('id').eq('owner_id',actor).in('id',links.map(link=>link.campaign_id)).limit(1)
        if(campaignError||!campaigns?.length)return reply(403,'Sem permissão.')
      }

      if (campaignCharacter) {
        const { data: campaign, error: campaignError } = await admin
          .from('campaigns')
          .select('owner_id')
          .eq('id', row.campaign_id)
          .single()
        if (campaignError || !campaign) return reply(404, 'Campanha indisponível.')

        const master = campaign.owner_id === actor && ['admin', 'master'].includes(account.role)
        if (!master) {
          if (row.owner_id !== actor) return reply(403, 'Sem permissão.')
          const { data: membership, error: membershipError } = await admin
            .from('campaign_members')
            .select('user_id')
            .eq('campaign_id', row.campaign_id)
            .eq('user_id', actor)
            .maybeSingle()
          if (membershipError || !membership) return reply(403, 'Sem permissão.')
        }
      }

      if (!validateDocument('sheet', row.sheet_data)) {
        return reply(422, 'Ficha incompatível.')
      }

      // Fail closed: do not compute a maximum from a silently truncated inventory.
      if ((instances?.length ?? 0) > MAX_INSTANCES_PER_SHEET) {
        return reply(422, 'Inventário muito grande para cálculo seguro. Necessária paginação.')
      }

      const maximum = calculateResource(row.sheet_data, body.resource, instances ?? []).effective
      if (!Number.isFinite(maximum) || maximum < 0
        || !Number.isFinite(row.sheet_data.resources?.[body.resource]?.current)) {
        return reply(422, 'Recurso sem valores válidos.')
      }

      const bytes = new TextEncoder().encode(JSON.stringify(body))
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const hash = Array.from(new Uint8Array(digest),
        (value) => value.toString(16).padStart(2, '0')).join('')

      // Migration 10 locks the sheet, checks authorization again and verifies
      // the revision. Its instance-change trigger invalidates stale snapshots.
      const { data: saved, error: saveError } = await admin.rpc('record_resource_action', {
        p_actor: actor,
        p_command: body.command_id,
        p_hash: hash,
        p_personal: personal,
        p_campaign_character: campaignCharacter,
        p_key: body.resource,
        p_delta: body.delta,
        p_max: maximum,
        p_reason: body.reason,
        p_revision: row.revision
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
