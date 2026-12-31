import {parseDiceExpression, evaluateDice} from '../../../src/domain/dice/engine.js'
import {calculateResource, effectiveAttribute} from '../../../src/domain/rules/character-calculations.js'
import {
  advantagedAttribute,
  attributeTestProfile,
  creatureSkillProfile,
  rollAdvantage,
  sheetSkillProfile,
} from '../../../src/domain/rules/test-profile.js'
import {ATTRIBUTES} from '../../../src/domain/rules/registry.js'
import {resolveAttackSkill} from '../../../src/domain/rules/attack-skills.js'
import {resolveEffects, resolveDiceEffects} from '../../../src/domain/effects/engine.js'
import {attackEffectSources, collectEffectSources, effectContext} from '../../../src/domain/effects/sources.js'
import {validateDocument} from '../../../src/domain/contracts.js'
import {findCombatAttack, isCriticalRoll, attackDamageTerms} from '../../../src/domain/rules/combat-attacks.js'
import {attackEquipmentEffect, equipmentTestContexts} from '../../../src/domain/rules/equipment-effects.js'
import {
  creatureDocument,
  CREATURE_ATTRIBUTES,
  CREATURE_TESTS,
  validateCreature,
} from '../../../src/domain/rules/creature-sheet.js'
import {creatureAttack, creatureAttackCritical, creatureDamageTerms} from '../../../src/domain/rules/creature-rolls.js'
import {ritualCatalogData, ritualCatalogId, ritualVersions} from '../../../src/domain/rules/ritual-rolls.js'
import {attackDamagePlan} from '../../../src/domain/rules/roll-plan.js'
import {rollSignature} from '../../../src/domain/dice/tray.js'
import {startEncounter} from './start-encounter.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ritualFields = ['ritual_id', 'ritual_instance_id', 'ritual_version', 'ritual_formula']
const catalogIdPattern = /^[a-z0-9_]{1,80}$/
const fail = (status, error, headers) => new Response(JSON.stringify({error}), {status, headers})
const digest = async value =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))),
    x => x.toString(16).padStart(2, '0')
  ).join('')
export function createDiceHandler({admin, allowedOrigins = [], die, expiredCommand = async () => null, loadContext}) {
  return async function handle(req) {
    const started = performance.now()
    const origin = req.headers.get('origin'),
      headers = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin'}
    if (origin && allowedOrigins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type, x-client-info'
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
    headers['Access-Control-Expose-Headers'] = 'Server-Timing'
    if (origin && !allowedOrigins.includes(origin)) return fail(403, 'Origem não autorizada.', headers)
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers})
    if (req.method !== 'POST') return fail(405, 'Método não permitido.', headers)
    try {
      const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
      if (!token) return fail(401, 'Autenticação necessária.', headers)
      let authMs = 0,
        bodyMs = 0
      const [{data: auth, error: authError}, raw] = await Promise.all([
        admin.auth.getUser(token).then(value => {
          authMs = performance.now() - started
          return value
        }),
        req.text().then(value => {
          bodyMs = performance.now() - started
          return value
        }),
      ])
      if (authError || !auth?.user) return fail(401, 'Sessão inválida.', headers)
      const actor = auth.user.id
      const authDone = performance.now()
      if (raw.length > 8192) return fail(400, 'Pedido muito grande.', headers)
      const body = JSON.parse(raw),
        keys = Object.keys(body)
      if (body.type === 'encounter_start') {
        if (
          keys.some(key => !['type', 'encounter_id', 'expected_revision'].includes(key)) ||
          !uuid.test(body.encounter_id) ||
          !Number.isSafeInteger(body.expected_revision) ||
          body.expected_revision < 1
        )
          return fail(400, 'Pedido inválido.', headers)
        const outcome = await startEncounter({admin, actor, body, die})
        return new Response(JSON.stringify(outcome.data ?? {error: outcome.error}), {status: outcome.status, headers})
      }
      if (body.type === 'ritual') {
        if (
          keys.some(
            key =>
              ![
                'command_id',
                'type',
                'character_id',
                'campaign_character_id',
                'campaign_id',
                'visibility',
                ...ritualFields,
              ].includes(key)
          ) ||
          !uuid.test(body.command_id) ||
          (body.ritual_id !== undefined) === (body.ritual_instance_id !== undefined) ||
          (body.ritual_id !== undefined &&
            (typeof body.ritual_id !== 'string' || !catalogIdPattern.test(body.ritual_id))) ||
          (body.ritual_instance_id !== undefined &&
            (typeof body.ritual_instance_id !== 'string' || !uuid.test(body.ritual_instance_id))) ||
          typeof body.ritual_version !== 'string' ||
          !/^(?:normal|discente|verdadeiro|variant:\d{1,3})$/.test(body.ritual_version) ||
          typeof body.ritual_formula !== 'string' ||
          body.ritual_formula.length > 120
        )
          return fail(400, 'Rolagem auxiliar de ritual inválida.', headers)
      } else if (
        keys.some(
          k =>
            ![
              'command_id',
              'type',
              'character_id',
              'campaign_character_id',
              'campaign_id',
              'visibility',
              'skill_id',
              'attack_id',
              'attribute_id',
              'expression',
              'contexts',
              'critical_attack_roll_id',
              'include_damage',
              'expected_revision',
              'equipment_action',
              'attack_mode',
              'target_element',
              'target_defense',
              'expected_dice',
            ].includes(k)
        ) ||
        !uuid.test(body.command_id) ||
        !['manual', 'skill', 'attack', 'damage', 'attribute'].includes(body.type) ||
        (body.contexts !== undefined &&
          (!Array.isArray(body.contexts) ||
            body.contexts.length > 10 ||
            body.contexts.some(x => typeof x !== 'string' || x.length > 100)))
      )
        return fail(400, 'Pedido inválido.', headers)
      if (
        (body.attack_mode !== undefined &&
          (!['attack', 'damage'].includes(body.type) || !['burst', 'throw'].includes(body.attack_mode))) ||
        (body.equipment_action !== undefined &&
          (body.type !== 'attack' ||
            body.include_damage !== true ||
            typeof body.equipment_action !== 'string' ||
            body.equipment_action.length > 130)) ||
        ((body.target_element !== undefined || body.target_defense !== undefined) &&
          (!body.equipment_action ||
            typeof body.target_element !== 'string' ||
            (body.target_defense !== undefined &&
              (!Number.isSafeInteger(body.target_defense) || body.target_defense < 0 || body.target_defense > 1000))))
      )
        return fail(400, 'Opção de equipamento inválida.', headers)
      if (
        body.expected_dice !== undefined &&
        (!['attribute', 'skill', 'attack', 'damage'].includes(body.type) ||
          typeof body.expected_dice !== 'string' ||
          body.expected_dice.length > 1000)
      )
        return fail(400, 'Prévia dos dados inválida.', headers)
      if (
        body.type === 'attribute'
          ? [body.expression, body.contexts, body.skill_id, body.attack_id].some(value => value !== undefined) ||
            typeof body.attribute_id !== 'string'
          : body.attribute_id !== undefined
      )
        return fail(400, 'Teste de atributo inválido.', headers)
      if (
        body.critical_attack_roll_id !== undefined &&
        (body.type !== 'damage' || !uuid.test(body.critical_attack_roll_id))
      )
        return fail(400, 'Crítico inválido.', headers)
      if (body.include_damage !== undefined && (body.type !== 'attack' || body.include_damage !== true))
        return fail(400, 'Ação de ataque inválida.', headers)
      const personal = body.character_id ?? null,
        campaignCharacter = body.campaign_character_id ?? null,
        campaign = body.campaign_id ?? null
      if (
        (personal && campaignCharacter) ||
        (personal && !uuid.test(personal)) ||
        (campaignCharacter && !uuid.test(campaignCharacter)) ||
        (campaign && !uuid.test(campaign))
      )
        return fail(400, 'Identificador inválido.', headers)
      if (body.type !== 'manual' && !personal && !campaignCharacter) return fail(400, 'Selecione uma ficha.', headers)
      let hash,
        context = null,
        account,
        prior,
        expiredHash
      if (loadContext) {
        const [computed, loaded] = await Promise.all([
          digest(body),
          loadContext({
            p_actor: actor,
            p_command: body.command_id,
            p_personal: personal,
            p_campaign_character: campaignCharacter,
            p_campaign: campaign,
            p_type: body.type,
            p_critical_source: body.critical_attack_roll_id ?? null,
          }),
        ])
        hash = computed
        if (loaded.error || !loaded.data) return fail(503, 'Dados da rolagem indisponíveis. Tente novamente.', headers)
        context = loaded.data
        account = context.account
        prior = context.prior
        expiredHash = context.expired
      } else {
        const [accountResult, computed, priorResult] = await Promise.all([
          admin.from('managed_accounts').select('active,must_change_password,role').eq('user_id', actor).single(),
          digest(body),
          admin.from('dice_rolls').select('*').eq('actor_id', actor).eq('command_id', body.command_id).maybeSingle(),
        ])
        hash = computed
        account = accountResult.data
        prior = priorResult.data
        if (accountResult.error || priorResult.error)
          return fail(503, 'Dados da rolagem indisponíveis. Tente novamente.', headers)
        const expired = await expiredCommand(actor, body.command_id)
        if (expired?.error) return fail(503, 'Histórico indisponível. Consulte antes de repetir.', headers)
        expiredHash = expired?.data
      }
      if (!account?.active || account.must_change_password) return fail(403, 'Conta indisponível.', headers)
      if (prior)
        return prior.request_hash === hash
          ? new Response(JSON.stringify(prior), {status: 200, headers})
          : fail(409, 'Comando já usado com outro pedido.', headers)
      if (typeof expiredHash === 'string' && /^[0-9a-f]{64}$/.test(expiredHash))
        return fail(
          expiredHash === hash ? 410 : 409,
          expiredHash === hash
            ? 'Este comando já foi concluído e saiu do histórico.'
            : 'Comando já usado com outro pedido.',
          headers
        )
      let sheet = null,
        row = null,
        instances = [],
        master = false
      if (campaign) {
        const {data: c, error} = context
          ? {data: context.campaign, error: null}
          : await admin.from('campaigns').select('owner_id').eq('id', campaign).single()
        if (error || !c) return fail(404, 'Campanha indisponível.', headers)
        master = c.owner_id === actor && ['admin', 'master'].includes(account.role)
        if (!master) {
          const {data: member} = context
            ? {data: context.member}
            : await admin
                .from('campaign_members')
                .select('user_id')
                .eq('campaign_id', campaign)
                .eq('user_id', actor)
                .maybeSingle()
          if (!member) return fail(403, 'Sem acesso à campanha.', headers)
        }
      }
      if (personal) {
        const {data, error} = context
          ? {data: context.personal, error: null}
          : await admin.from('characters').select('id,owner_id,name,revision,sheet_data').eq('id', personal).single()
        if (error || !data) return fail(403, 'Ficha indisponível.', headers)
        if (campaign) {
          const {data: link, error: linkError} = context
            ? {data: context.link, error: null}
            : await admin
                .from('campaign_characters')
                .select('id')
                .eq('campaign_id', campaign)
                .eq('source_character_id', personal)
                .eq('owner_id', data.owner_id)
                .eq('link_state', 'live')
                .maybeSingle()
          if (linkError || !link || (!master && data.owner_id !== actor))
            return fail(403, 'Ficha indisponível.', headers)
        } else if (data.owner_id !== actor) return fail(403, 'Ficha indisponível.', headers)
        row = data
      }
      if (campaignCharacter) {
        if (!campaign) return fail(400, 'Informe a campanha.', headers)
        const {data, error} = context
          ? {data: context.campaignCharacter, error: null}
          : await admin
              .from('campaign_characters')
              .select('id,campaign_id,owner_id,kind,name,revision,sheet_data')
              .eq('id', campaignCharacter)
              .single()
        if (error || data?.campaign_id !== campaign || (!master && data.owner_id !== actor))
          return fail(403, 'Ficha indisponível.', headers)
        row = data
      }
      if (
        (body.visibility === 'master' && !master) ||
        (body.visibility === 'campaign' && !campaign) ||
        (body.visibility === 'personal' && campaign) ||
        !['master', 'campaign', 'personal'].includes(body.visibility)
      )
        return fail(403, 'Visibilidade inválida.', headers)
      const isCreature = row?.kind === 'creature'
      if (isCreature && (body.equipment_action !== undefined || body.attack_mode !== undefined))
        return fail(400, 'Opção indisponível para ameaça.', headers)
      // Quem manda os dados que viu é conferido por eles, mais abaixo. Sem eles, vale a revisão da ficha.
      if (
        isCreature &&
        (body.expected_dice === undefined || body.expected_revision !== undefined) &&
        (!Number.isSafeInteger(body.expected_revision) || Number(row.revision) !== body.expected_revision)
      )
        return fail(409, 'Ficha da ameaça alterada. Recarregue antes de rolar.', headers)
      if (!isCreature && body.expected_revision !== undefined) return fail(400, 'Revisão inesperada.', headers)
      let creature = null
      if (row) {
        sheet = row.sheet_data
        if (isCreature) {
          if (!master || !sheet?.modules?.creature_v1) return fail(422, 'Ameaça não configurada.', headers)
          creature = creatureDocument(row)
          try {
            validateCreature(creature)
          } catch {
            return fail(422, 'Ficha de ameaça inválida.', headers)
          }
        } else {
          if (!validateDocument('sheet', sheet)) return fail(422, 'Ficha incompatível.', headers)
          const column = personal ? 'character_id' : 'campaign_character_id'
          const {data, error} = context
            ? {data: context.instances, error: null}
            : await admin.from('content_instances').select('id,data').eq(column, row.id).limit(501)
          if (error) return fail(503, 'Conteúdo indisponível.', headers)
          if ((data?.length ?? 0) > 500) return fail(422, 'Inventário grande demais para cálculo seguro.', headers)
          instances = data ?? []
        }
      }
      const readDone = performance.now()
      // O dano crítico só sai de um acerto crítico do mesmo ator, na mesma ficha, ataque e revisão.
      const criticalSource = async attackKey => {
        const {data: source, error} = context
          ? {data: context.critical, error: null}
          : await admin
              .from('dice_rolls')
              .select('actor_id,character_id,campaign_character_id,campaign_id,action_type,result')
              .eq('id', body.critical_attack_roll_id)
              .maybeSingle()
        const found = source?.result?.details
        return (
          !error &&
          source?.actor_id === actor &&
          source.character_id === personal &&
          source.campaign_character_id === campaignCharacter &&
          source.campaign_id === campaign &&
          source.action_type === 'attack' &&
          found?.attack === attackKey &&
          found.revision === row.revision &&
          found.critical?.isCritical === true &&
          found.equipmentMode === body.attack_mode
        )
      }
      let expression,
        selection = 'all',
        bonus = 0,
        name = body.type === 'manual' ? 'Rolagem manual' : row.name,
        details = {},
        sources = sheet && !isCreature && body.type !== 'ritual' ? collectEffectSources(sheet, instances) : [],
        selectedAttack = null,
        threat = null, // margem de crítico do ataque da ameaça
        paidAction = null,
        peMax = null
      if (body.type === 'manual') {
        if (typeof body.expression !== 'string' || body.skill_id || body.attack_id || personal || campaignCharacter)
          return fail(400, 'Rolagem manual inválida.', headers)
        expression = parseDiceExpression(body.expression)
      }
      if (body.type === 'ritual' && !isCreature) {
        const item = instances.find(instance => instance.id === body.ritual_instance_id)?.data?.snapshot
        if (body.ritual_instance_id && item?.type !== 'ritual')
          return fail(422, 'Ritual indisponível nesta ficha.', headers)
        const id = body.ritual_id ?? ritualCatalogId(item)
        let official = null
        if (typeof id === 'string' && catalogIdPattern.test(id)) {
          const {data, error} = await admin.from('official_rituals').select('name,data').eq('id', id).maybeSingle()
          if (error) return fail(503, 'Catálogo de rituais indisponível.', headers)
          official = data
        }
        if (!item && !official) return fail(422, 'Ritual indisponível no catálogo.', headers)
        const version = ritualVersions(official?.data ?? ritualCatalogData(item), item).find(
          variant => variant.id === body.ritual_version
        )
        const dice = version?.dice.find(entry => entry.label === body.ritual_formula)
        if (!dice) return fail(422, 'Expressão indisponível nesta versão do ritual.', headers)
        expression = parseDiceExpression(dice.label)
        const ritual = item?.name ?? official.name
        name = `${ritual} · ${version.name}`
        details = {ritual, version: version.name, formula: dice.label}
      }
      if (body.type === 'attribute') {
        const key = body.attribute_id
        const entry = ATTRIBUTES.find(([id, short]) => (isCreature ? short.toLowerCase() === key : id === key))
        if (!entry || (isCreature && !CREATURE_ATTRIBUTES.includes(key)))
          return fail(422, 'Atributo indisponível.', headers)
        const baseAttribute = isCreature
          ? creature.attributes[key]
          : effectiveAttribute(sheet, key, instances, true, sources)
        const advantage = isCreature || !Number.isInteger(baseAttribute) ? 0 : rollAdvantage(sheet)
        const attribute = advantagedAttribute(baseAttribute, advantage)
        try {
          ;({expression, selection} = attributeTestProfile(attribute, isCreature ? 100 : 20))
        } catch (cause) {
          return fail(422, cause.message, headers)
        }
        name = `${row.name} · Teste puro de ${entry[2]}`
        details = {attribute, attributeKey: key, revision: row.revision}
        if (advantage) Object.assign(details, {advantage, baseAttribute})
      }
      if (isCreature && body.type !== 'attribute') {
        if (
          !['skill', 'attack', 'damage'].includes(body.type) ||
          body.expression !== undefined ||
          body.contexts !== undefined ||
          body.include_damage !== undefined
        )
          return fail(400, 'Ação de ameaça inválida.', headers)
        let config
        if (body.type === 'skill') {
          if (body.attack_id !== undefined || typeof body.skill_id !== 'string' || body.skill_id.length > 90)
            return fail(400, 'Perícia inválida.', headers)
          config = CREATURE_TESTS.includes(body.skill_id)
            ? creature.tests[body.skill_id]
            : creature.extraSkills.find(item => item.name === body.skill_id)
          name = body.skill_id
        } else {
          if (body.skill_id !== undefined || typeof body.attack_id !== 'string')
            return fail(400, 'Ataque inválido.', headers)
          config = creatureAttack(creature, body.attack_id)
          name = config?.name
        }
        if (!config) return fail(422, 'Teste de ameaça indisponível.', headers)
        const attackKey = body.type === 'skill' ? null : (config.id ?? body.attack_id)
        const critical = attackKey === null ? null : creatureAttackCritical(config)
        if (body.type === 'damage') {
          if (!config.damage) return fail(422, 'Dano deste ataque não configurado.', headers)
          let multiplier = 1
          if (body.critical_attack_roll_id) {
            const source = await criticalSource(attackKey)
            if (!source || !critical) return fail(422, 'Crítico não confirmado para esta revisão da ficha.', headers)
            multiplier = critical.multiplier
          }
          expression = creatureDamageTerms(config, multiplier)
          name = `Dano: ${config.name}`
          details = {
            creature: true,
            attack: attackKey,
            critical: multiplier > 1 ? {multiplier, sourceRollId: body.critical_attack_roll_id} : null,
            revision: row.revision,
          }
        } else {
          let profile
          try {
            profile = creatureSkillProfile(creature, config)
          } catch {
            return fail(422, 'Configure os dados da ameaça antes de rolar.', headers)
          }
          if (body.type === 'attack') threat = critical
          ;({expression, selection, bonus} = profile)
          details = {
            creature: true,
            attribute: profile.attribute ? creature.attributes[profile.attribute] : null,
            attributeKey: profile.attribute || null,
            extraDice: profile.extraDice,
            fixedDice: config.dice,
            skill: body.type === 'skill' ? body.skill_id : null,
            attack: attackKey,
            skillBase: profile.skillBase,
            manual: profile.modifier,
            revision: row.revision,
          }
        }
      }
      if (!isCreature && (body.type === 'skill' || body.type === 'attack')) {
        const skill = sheet.skills.find(x => x.id === body.skill_id)
        if (!skill) return fail(422, 'Perícia indisponível.', headers)
        let attack = null,
          attackSkill = null
        if (body.type === 'attack') {
          // Tags livres do cliente não podem ativar bônus condicionais em um ataque.
          if (body.contexts !== undefined)
            return fail(400, 'Contexto de ataque não pode ser informado manualmente.', headers)
          attack = findCombatAttack(sheet, instances, body.attack_id, body.attack_mode)
          selectedAttack = attack
          if (attack?.ammunitionError) return fail(422, attack.ammunitionError, headers)
          if (body.equipment_action) {
            paidAction = attack?.actions?.find(
              action => action.id === body.equipment_action && attackEquipmentEffect(action)
            )
            if (!paidAction) return fail(422, 'Maldição indisponível para o ataque.', headers)
            if (
              paidAction.type === 'conditional_damage'
                ? body.target_element !== paidAction.application.targetElement
                : body.target_element !== undefined
            )
              return fail(422, 'Confirme o elemento correspondente do alvo para usar Antielemento.', headers)
            peMax = calculateResource(sheet, 'pe', instances).effective
            // PE insuficiente não trava: o gasto leva o PE a 0.
            if (!Number.isFinite(peMax) || !Number.isFinite(sheet.resources?.pe?.current))
              return fail(422, 'Configure os PE da ficha antes de usar a maldição.', headers)
          }
          attackSkill = resolveAttackSkill(sheet, attack, body.skill_id)
          if (!attackSkill.ok) return fail(422, attackSkill.reason, headers)
        }
        const contexts = attackSkill ? [attackSkill.kind] : (body.contexts ?? [])
        const equipmentContexts = contexts.filter(value => value.startsWith('equipment:'))
        if (
          equipmentContexts.length > 1 ||
          equipmentContexts.some(
            value =>
              !instances.some(instance =>
                equipmentTestContexts(sheet, instance, skill).some(context => context.id === value)
              )
          )
        )
          return fail(422, 'Contexto de equipamento inválido.', headers)
        let profile
        try {
          profile = sheetSkillProfile(sheet, skill, contexts, instances, sources, attack?.attackDicePenalty ?? 0)
        } catch (cause) {
          return fail(422, cause.message, headers)
        }
        const {attribute, calculation: calc} = profile
        expression = profile.expression
        selection = profile.selection
        bonus = profile.bonus
        name = skill.name
        details = {
          attribute,
          skill: skill.id,
          training: calc.training,
          skillBase: skill.bonus,
          manual: calc.manual,
          penalty: skill.penalty,
          resolution: calc.resolution,
          revision: row.revision,
        }
        if (profile.advantage)
          Object.assign(details, {advantage: profile.advantage, baseAttribute: profile.baseAttribute})
        if (profile.dicePenalty) details.equipmentDicePenalty = profile.dicePenalty
        if (attackSkill) {
          const kind = attackSkill.kind
          const attackCalc = resolveEffects({
            base: bonus,
            target: {kind: 'attack', key: kind},
            rules: sheet.rules,
            sources: attackEffectSources(sources, attack),
            context: effectContext(sheet, {tags: [kind], triggers: [kind]}),
          })
          bonus = attackCalc.value + (attack.attackBonus ?? 0) + (paidAction?.attackBonus ?? 0)
          name = attack.name
          details.attack = attack.id
          details.attackResolution = attackCalc
          if (body.attack_mode) details.equipmentMode = body.attack_mode
        }
      }
      if (!isCreature && body.type === 'damage') {
        const attack = findCombatAttack(sheet, instances, body.attack_id, body.attack_mode),
          kind = attack?.kind
        if (!attack || !['melee', 'ranged'].includes(kind) || !attack.damage?.length)
          return fail(422, 'Dano ou contexto não configurado.', headers)
        if (attack.ammunitionError) return fail(422, attack.ammunitionError, headers)
        const dice = resolveDiceEffects({
          expression: attack.damage,
          target: {kind: 'damage', key: kind},
          rules: sheet.rules,
          sources: attackEffectSources(sources, attack),
          context: effectContext(sheet, {tags: [kind], triggers: [kind]}),
          policy: 'append',
        })
        let multiplier = 1
        if (body.critical_attack_roll_id) {
          if (!(await criticalSource(attack.id)))
            return fail(422, 'Crítico não confirmado para esta revisão da ficha.', headers)
          multiplier = attack.critical.multiplier
        }
        expression = attackDamageTerms(attack, dice.expression, multiplier)
        const calc = resolveEffects({
          base: 0,
          target: {kind: 'damage', key: kind},
          rules: sheet.rules,
          sources: attackEffectSources(sources, attack),
          context: effectContext(sheet, {tags: [kind], triggers: [kind]}),
        })
        bonus = calc.value
        name = `Dano: ${attack.name}`
        details = {
          attack: attack.id,
          damageType: attack.damage_type ?? null,
          additionalDamageTypes: attack.extraDamage?.map(entry => entry.damageType),
          resolution: calc,
          diceEffects: dice,
          critical: multiplier > 1 ? {multiplier, sourceRollId: body.critical_attack_roll_id} : null,
          revision: row.revision,
        }
      }
      // O jogador lança os dados que viu. Se a ficha mudou desde a prévia, nada é sorteado, gravado ou gasto.
      if (body.expected_dice !== undefined) {
        const groups = [{key: 'test', terms: expression, selection, bonus}]
        if (body.include_damage) {
          if (!['melee', 'ranged'].includes(selectedAttack.kind) || !selectedAttack.damage?.length)
            return fail(422, 'Dano deste ataque não configurado.', headers)
          groups.push(attackDamagePlan(sheet, selectedAttack, sources))
        }
        if (rollSignature(groups) !== body.expected_dice)
          return new Response(
            JSON.stringify({
              error: 'Os dados desta ação mudaram. Confira a bandeja e lance de novo.',
              code: 'dice_changed',
              groups,
            }),
            {status: 409, headers}
          )
      }
      const rolled = evaluateDice(expression, {selection, bonus, die})
      if (threat)
        details.critical = {
          natural: rolled.dice.find(die => die.selected)?.value ?? null,
          ...threat,
          isCritical: isCriticalRoll(rolled, {critical: threat}),
        }
      if (!isCreature && body.type === 'attack') {
        const attack = selectedAttack
        const natural = rolled.dice.find(die => die.selected)?.value ?? null
        const critical = isCriticalRoll(rolled, attack)
        // Ataque combinado já contém dano. Sem isCritical=true, a RPC legada
        // não pode consumir esta linha novamente como fonte de dano avulso.
        details.critical = {
          natural,
          threshold: attack.critical.threshold,
          multiplier: attack.critical.multiplier,
          ...(body.include_damage ? {automaticCritical: critical} : {isCritical: critical}),
        }
        if (body.include_damage) {
          if (!['melee', 'ranged'].includes(attack.kind) || !attack.damage?.length)
            return fail(422, 'Dano deste ataque não configurado.', headers)
          const kind = attack.kind
          const context = effectContext(sheet, {tags: [kind], triggers: [kind]})
          const dice = resolveDiceEffects({
            expression: attack.damage,
            target: {kind: 'damage', key: kind},
            rules: sheet.rules,
            sources: attackEffectSources(sources, attack),
            context,
            policy: 'append',
          })
          const multiplier = critical ? attack.critical.multiplier : 1
          const damageExpression = attackDamageTerms(attack, dice.expression, multiplier)
          const antielement = paidAction?.type === 'conditional_damage'
          const antielementHit =
            antielement && body.target_defense !== undefined && (natural === 20 || rolled.total >= body.target_defense)
          if (antielementHit) damageExpression.push(...parseDiceExpression(paidAction.value))
          if (antielement && body.target_defense === undefined) details.confirmedHitAuxiliary = paidAction.value
          const damageCalc = resolveEffects({
            base: 0,
            target: {kind: 'damage', key: kind},
            rules: sheet.rules,
            sources: attackEffectSources(sources, attack),
            context,
          })
          const damage = evaluateDice(damageExpression, {bonus: damageCalc.value, die})
          details.damageRoll = {
            engine: 'mesa-dice-v1',
            type: 'damage',
            name: `Dano: ${attack.name}`,
            expression: damageExpression,
            selection: 'all',
            ...damage,
            details: {
              attack: attack.id,
              damageType: paidAction?.damageType ?? attack.damage_type ?? null,
              ignoreDamageResistance: paidAction?.ignoreDamageResistance ?? false,
              additionalDamageTypes: paidAction?.damageType ? [] : attack.extraDamage?.map(entry => entry.damageType),
              resolution: damageCalc,
              diceEffects: dice,
              critical: critical ? {multiplier, automatic: true} : null,
              revision: row.revision,
            },
          }
        }
        if (paidAction && body.visibility !== 'campaign')
          details.equipmentAction = {
            name: paidAction.entry.name,
            pe: paidAction.pe,
            ...(paidAction.type === 'delayed_damage'
              ? {auxiliary: paidAction.value, duration: 'Duas rodadas, após acerto'}
              : {}),
            ...(paidAction.type === 'on_hit_condition'
              ? {condition: paidAction.value, duration: 'Uma rodada, após acerto'}
              : {}),
          }
      }
      if (body.visibility === 'campaign') {
        for (const resolution of [
          details.resolution,
          details.attackResolution,
          details.damageRoll?.details?.resolution,
        ])
          if (resolution) {
            resolution.applied = resolution.applied.map(e => ({
              ...e,
              sourceName: 'Efeito',
              sourceId: null,
              effectId: null,
            }))
            resolution.ignored = []
            if (resolution.explanation?.steps)
              resolution.explanation.steps = resolution.explanation.steps.map(e => ({...e, source: 'Efeito'}))
          }
        for (const diceEffects of [details.diceEffects, details.damageRoll?.details?.diceEffects])
          if (diceEffects) {
            diceEffects.applied = diceEffects.applied.map(e => ({dice: e.dice, sourceName: 'Efeito'}))
            diceEffects.ignored = []
          }
      }
      const snapshot = {
        engine: 'mesa-dice-v1',
        type: body.include_damage ? 'attack_action' : body.type,
        name,
        expression: body.type === 'manual' ? body.expression : expression,
        selection,
        ...rolled,
        details,
        rules: sheet?.rules ?? {system: 'mesa-manual', version: '1'},
      }
      const computeDone = performance.now()
      // Keep the auxiliary roll compatible with the stored manual action type.
      const persistence = {
        p_actor: actor,
        p_command: body.command_id,
        p_hash: hash,
        p_personal: personal,
        p_campaign_character: campaignCharacter,
        p_campaign: campaign,
        p_visibility: body.visibility,
        p_name: body.type === 'ritual' ? Array.from(name).slice(0, 120).join('') : name,
        p_result: snapshot,
        p_revision: row?.revision ?? null,
      }
      const {data: saved, error: saveError} = paidAction
        ? await admin.rpc('record_paid_equipment_attack', {
            ...persistence,
            p_pe: paidAction.pe,
            p_pe_max: peMax,
            p_reason: paidAction.entry.name,
          })
        : await admin.rpc('record_dice_roll_v2', {
            ...persistence,
            p_type: body.type === 'ritual' ? 'manual' : body.type,
            p_critical_source: body.critical_attack_roll_id ?? null,
          })
      if (saveError || !saved)
        return fail(503, 'Rolagem não confirmada. Consulte o histórico antes de repetir.', headers)
      const written = performance.now()
      headers['Server-Timing'] = [
        ['auth', authMs],
        ['body', bodyMs],
        ['read', readDone - authDone],
        ['compute', computeDone - readDone],
        ['write', written - computeDone],
        ['total', written - started],
      ]
        .map(([name, value]) => `${name};dur=${value.toFixed(1)}`)
        .join(', ')
      return new Response(JSON.stringify(saved), {status: 200, headers})
    } catch {
      return fail(400, 'Não foi possível executar a rolagem.', headers)
    }
  }
}
