import {validateDocument} from '../../../src/domain/contracts.js'
import {previewNexProgression, isValidNex} from '../../../src/domain/rules/progression.js'
import {applyNexAdvancement} from '../../../src/domain/rules/nex-advancement.js'
import {isSurvivor, prepareSurvivorTransition} from '../../../src/domain/rules/survivor-transition.js'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function createProgressionHandler({admin, allowedOrigins = []}) {
  return async function handle(req) {
    const origin = req.headers.get('origin'),
      headers = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        Vary: 'Origin',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
      }
    if (origin && allowedOrigins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
    const reply = (status, error, data) => new Response(JSON.stringify(data ?? {error}), {status, headers})
    if (origin && !allowedOrigins.includes(origin)) return reply(403, 'Origem não autorizada.')
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers})
    if (req.method !== 'POST') return reply(405, 'Método inválido.')
    try {
      const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
      if (!token) return reply(401, 'Sessão necessária.')
      const {data: auth, error: authError} = await admin.auth.getUser(token)
      if (authError || !auth?.user) return reply(401, 'Sessão inválida.')
      const actor = auth.user.id,
        {data: account, error: accountError} = await admin
          .from('managed_accounts')
          .select('active,must_change_password,role')
          .eq('user_id', actor)
          .single()
      if (accountError || !account?.active || account.must_change_password) return reply(403, 'Conta indisponível.')
      const raw = await req.text()
      if (raw.length > 4096) return reply(400, 'Pedido muito grande.')
      const body = JSON.parse(raw)
      if (
        !body ||
        Object.keys(body).some(
          k =>
            ![
              'command_id',
              'character_id',
              'campaign_character_id',
              'target_nex',
              'confirm_manual_99',
              'choices',
            ].includes(k)
        ) ||
        !uuid.test(body.command_id) ||
        !isValidNex(body.target_nex)
      )
        return reply(400, 'NEX ou comando inválido.')
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)))),
        x => x.toString(16).padStart(2, '0')
      ).join('')
      const personal = body.character_id ?? null,
        campaignCharacter = body.campaign_character_id ?? null
      if (
        Boolean(personal) === Boolean(campaignCharacter) ||
        (personal && !uuid.test(personal)) ||
        (campaignCharacter && !uuid.test(campaignCharacter))
      )
        return reply(400, 'Ficha inválida.')
      const table = personal ? 'characters' : 'campaign_characters',
        id = personal ?? campaignCharacter
      const columns = personal
        ? 'id,owner_id,revision,sheet_data,name'
        : 'id,owner_id,campaign_id,link_state,revision,sheet_data,name'
      const {data: row, error} = await admin.from(table).select(columns).eq('id', id).single()
      if (error) {
        console.error('character-progression: erro ao consultar ficha', error)
        return reply(
          error.code === 'PGRST116' ? 404 : 500,
          error.code === 'PGRST116' ? 'Ficha indisponível.' : 'Falha ao consultar ficha.'
        )
      }
      if (!row) return reply(404, 'Ficha indisponível.')
      if (personal && row.owner_id !== actor) {
        if (!['admin', 'master'].includes(account.role)) return reply(403, 'Sem permissão.')
        const {data: links, error: linkError} = await admin
          .from('campaign_characters')
          .select('campaign_id')
          .eq('source_character_id', personal)
          .eq('owner_id', row.owner_id)
          .eq('link_state', 'live')
        if (linkError || !links?.length) return reply(403, 'Sem permissão.')
        const {data: campaigns, error: campaignError} = await admin
          .from('campaigns')
          .select('id')
          .eq('owner_id', actor)
          .in(
            'id',
            links.map(link => link.campaign_id)
          )
          .limit(1)
        if (campaignError || !campaigns?.length) return reply(403, 'Sem permissão.')
      }
      if (campaignCharacter) {
        const {data: campaign} = await admin.from('campaigns').select('owner_id').eq('id', row.campaign_id).single()
        const master = campaign?.owner_id === actor && ['admin', 'master'].includes(account.role)
        if (!master) {
          if (row.link_state !== 'legacy' || row.owner_id !== actor) return reply(403, 'Ficha indisponível.')
          const {data: membership} = await admin
            .from('campaign_members')
            .select('user_id')
            .eq('campaign_id', row.campaign_id)
            .eq('user_id', actor)
            .maybeSingle()
          if (!membership) return reply(403, 'Ficha indisponível.')
        }
      }
      const {data: prior} = await admin
        .from('progression_events')
        .select('*')
        .eq('actor_id', actor)
        .eq('command_id', body.command_id)
        .maybeSingle()
      if (prior)
        return prior.request_hash === hash
          ? reply(200, null, prior)
          : reply(409, 'Comando reutilizado com outro pedido.')
      if (!validateDocument('sheet', row.sheet_data)) return reply(422, 'Ficha incompatível.')
      const transition = isSurvivor(row.sheet_data) && body.target_nex === 5
      let preview
      try {
        preview = transition
          ? {before: 0, target: 5, path: [5]}
          : previewNexProgression(row.sheet_data, body.target_nex)
      } catch (e) {
        return reply(422, e.message)
      }
      if (preview.requiresManualAt99 && !body.confirm_manual_99)
        return reply(422, 'Confirme que o máximo automático será preservado em modo manual no NEX 99%.')
      const column = personal ? 'character_id' : 'campaign_character_id'
      const [
        {data: abilities, error: catalogError},
        {data: events, error: eventsError},
        {data: rituals, error: ritualError},
        {data: instances, error: instanceError},
        {data: milestone, error: milestoneError},
      ] = await Promise.all([
        admin.from('official_abilities').select('id,family,group_name,track,element,nex,name,data'),
        transition ? {data: []} : admin.from('progression_events').select('snapshot').eq(column, id),
        admin.from('official_rituals').select('id,name,circle,element,data'),
        admin.from('content_instances').select('id,data').eq(column, id),
        admin
          .from('official_nex_milestones')
          .select('class_id,nex,label')
          .eq(
            'class_id',
            transition && ['combatente', 'especialista', 'ocultista'].includes(body.choices?.class_id)
              ? body.choices.class_id
              : row.sheet_data.identity.class?.id
          )
          .eq('nex', body.target_nex)
          .maybeSingle(),
      ])
      if (
        catalogError ||
        eventsError ||
        ritualError ||
        instanceError ||
        milestoneError ||
        !abilities ||
        !events ||
        !rituals ||
        !instances
      )
        return reply(503, 'Catálogo, rituais ou histórico indisponíveis.')
      if (!milestone && !transition) return reply(422, 'Marco oficial de NEX indisponível para esta classe.')
      let advancement
      try {
        advancement = transition
          ? prepareSurvivorTransition({sheet: row.sheet_data, choices: body.choices, abilities, rituals, instances})
          : applyNexAdvancement({
              sheet: row.sheet_data,
              preview,
              choices: body.choices,
              abilities,
              events,
              rituals,
              instances,
            })
      } catch (cause) {
        return reply(422, cause.message)
      }
      preview.sheet = advancement.sheet
      if (transition) preview.resources = advancement.resources
      // Preflight de compatibilidade com a migration 22 revisada.
      // A regra de concessão segue em applyNexAdvancement; esta verificação não cria rituais.
      const classId = preview.sheet.identity?.class?.id
      const newRituals = advancement.rituals
      if (!Array.isArray(newRituals)) return reply(422, 'A evolução não retornou uma lista válida de rituais.')
      if (classId === 'ocultista') {
        if (newRituals.length === 0) return reply(422, 'Escolha o novo ritual antes de confirmar a evolução.')
        if (body.target_nex === 99) {
          const fearByPath = {
            Conduíte: 'canalizar_o_medo',
            Flagelador: 'medo_tangivel',
            Graduado: 'conhecendo_o_medo',
            Intuitivo: 'presenca_do_medo',
            'Lâmina Paranormal': 'lamina_do_medo',
          }
          const expected = fearByPath[preview.sheet.identity?.path?.label]
          if (
            !expected ||
            newRituals.length < 2 ||
            !newRituals.some(r => r.id === expected && r.element === 'Medo' && r.kind === 'fixed')
          ) {
            return reply(422, 'NEX 99% exige o ritual escolhido e o ritual fixo de Medo da trilha.')
          }
        }
      } else if (newRituals.length > 0) {
        return reply(422, 'Rituais de Ocultista não são concedidos por esta classe.')
      }
      const at = new Date().toISOString(),
        event = {
          id: `progression_${body.command_id.replaceAll('-', '')}`,
          at,
          kind: 'nex_progression',
          choices: advancement.references,
          resource_changes: Object.fromEntries(Object.entries(preview.resources).map(([k, v]) => [k, v.gain])),
          notes: `NEX ${preview.before}% → ${preview.target}%. Benefícios situacionais permanecem manuais.`,
        }
      preview.sheet.progression.push(event)
      if (!validateDocument('sheet', preview.sheet)) return reply(422, 'Histórico da ficha excedeu o contrato.')
      const snapshot = {
        schema_version: 1,
        rule: transition ? 'mesa-survivor-special-training-v1' : 'mesa-nex-interactive-2026-11',
        before: preview.before,
        after: preview.target,
        path: preview.path,
        resources: preview.resources,
        class: row.sheet_data.identity.class ?? null,
        choices: advancement.references,
        ability_selection: advancement.abilitySelection,
        versatility_selection: advancement.versatilitySelection,
        attribute: advancement.attribute,
        training: advancement.training,
        rituals: advancement.rituals.map(({id, element, kind}) => ({id, element, kind})),
        benefits: [],
        at,
      }
      if (transition)
        Object.assign(snapshot, {
          new_class: preview.sheet.identity.class,
          proficiencies: advancement.proficiencies,
          perito: advancement.perito,
        })
      const {data: saved, error: saveError} = await admin.rpc('confirm_nex_progression_v2', {
        p_actor: actor,
        p_command: body.command_id,
        p_hash: hash,
        p_personal: personal,
        p_campaign_character: campaignCharacter,
        p_revision: row.revision,
        p_before: preview.before,
        p_after: preview.target,
        p_path: preview.path,
        p_sheet: preview.sheet,
        p_snapshot: snapshot,
        p_rituals: snapshot.rituals,
      })
      if (saveError) {
        const reason = saveError.message ?? ''
        if (reason.includes('Occultist must learn a ritual'))
          return reply(422, 'Escolha o novo ritual antes de confirmar a evolução.')
        if (reason.includes('Missing fixed fear ritual'))
          return reply(422, 'O ritual fixo de Medo da trilha está ausente no NEX 99%.')
        if (reason.includes('Only Occultists may acquire class rituals'))
          return reply(422, 'Apenas Ocultistas recebem rituais por esta evolução.')
        if (reason.includes('Ritual limit exceeded'))
          return reply(422, 'Limite de rituais conhecidos atingido neste NEX.')
        if (reason.includes('Ritual already known')) return reply(422, 'Ritual já conhecido nesta ficha.')
        if (reason.includes('Ritual unavailable') || reason.includes('Fear ritual unavailable'))
          return reply(422, 'Ritual não permitido neste NEX ou trilha.')
        if (reason.includes('Sheet revision changed'))
          return reply(409, 'A ficha mudou durante a escolha. Recarregue antes de evoluir.')
        if (reason.includes('Command reused')) return reply(409, 'Comando reutilizado com outra evolução.')
        return reply(409, 'Evolução não confirmada. Recarregue a ficha e consulte o histórico.')
      }
      if (!saved) return reply(409, 'Evolução não confirmada. Consulte o histórico antes de repetir.')
      return reply(200, null, saved)
    } catch {
      return reply(400, 'Não foi possível confirmar a evolução.')
    }
  }
}
