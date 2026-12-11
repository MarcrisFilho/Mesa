import {validateDocument} from '../../../src/domain/contracts.js'
import {calculateResource} from '../../../src/domain/rules/character-calculations.js'
import {evaluateDice, parseDiceExpression} from '../../../src/domain/dice/engine.js'
import {equipmentProfile, validateEquipmentConfiguration} from '../../../src/domain/rules/equipment-customization.js'
import {
  attackEquipmentEffect,
  equipmentActionDefinitions,
  equipmentResourceProjection,
} from '../../../src/domain/rules/equipment-effects.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digest = async value =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))),
    byte => byte.toString(16).padStart(2, '0')
  ).join('')
const outcome = (status, error, data) => ({status, error, data})

export async function applyEquipmentCommand(admin, actor, body, {die} = {}) {
  const save = body.type === 'equipment_save'
  const baseFields = ['type', 'character_id', 'campaign_character_id', 'campaign_id', 'instance_id']
  const fields = save
    ? [...baseFields, 'revision', 'configuration']
    : [...baseFields, 'command_id', 'action', 'ritual_cost', 'ritual_id']
  const personal = body.character_id ?? null,
    campaignCharacter = body.campaign_character_id ?? null,
    campaign = body.campaign_id ?? null
  if (
    Object.keys(body).some(key => !fields.includes(key)) ||
    !uuid.test(body.instance_id) ||
    Boolean(personal) === Boolean(campaignCharacter) ||
    (personal && !uuid.test(personal)) ||
    (campaignCharacter && (!uuid.test(campaignCharacter) || !campaign)) ||
    (campaign && !uuid.test(campaign)) ||
    (save
      ? !Number.isSafeInteger(body.revision) || body.revision < 1
      : !uuid.test(body.command_id) || typeof body.action !== 'string' || body.action.length > 130)
  )
    return outcome(400, 'Pedido de equipamento inválido.')
  const identity = {p_actor: actor, p_personal: personal, p_campaign_character: campaignCharacter, p_campaign: campaign}
  const {data: context, error} = await admin.rpc('equipment_edit_context', identity)
  if (error) return outcome(503, 'Inventário indisponível.')
  if (!context) return outcome(403, 'Sem acesso ao equipamento.')
  const {sheet, revision, instances, master} = context
  if (!validateDocument('sheet', sheet) || !Array.isArray(instances) || instances.length > 500)
    return outcome(422, 'Ficha ou inventário incompatível.')
  const instance = instances.find(row => row.id === body.instance_id)
  if (!instance) return outcome(404, 'Equipamento indisponível.')
  if (save) {
    const ritualIds = new Set(),
      warnings = []
    const ritual = body.configuration?.upgrades?.find?.(
      application => application?.id === 'curse-accessory-conjuracao'
    )?.ritual
    if (typeof ritual === 'string' && ritual.length < 100) {
      // Qualquer ritual oficial é aceito; fora do 1º círculo vira aviso.
      const {data, error: ritualError} = await admin
        .from('official_rituals')
        .select('id,circle')
        .eq('id', ritual)
        .maybeSingle()
      if (ritualError) return outcome(503, 'Catálogo de rituais indisponível.')
      if (data) ritualIds.add(data.id)
      if (data && data.circle !== 1) warnings.push('Ritual acima do 1º círculo: fora da regra.')
    }
    let configuration
    try {
      configuration = validateEquipmentConfiguration(instance, body.configuration, {
        sheet,
        rows: instances,
        master,
        ritualIds,
        warnings,
      })
    } catch (cause) {
      return outcome(422, cause.message)
    }
    const {data, error: saveError} = await admin.rpc('save_equipment_customization', {
      ...identity,
      p_instance: instance.id,
      p_instance_revision: body.revision,
      p_sheet_revision: revision,
      p_configuration: JSON.stringify(configuration),
      p_resource_projection: equipmentResourceProjection(equipmentProfile(instance, sheet, instances, configuration)),
    })
    return saveError || !data
      ? outcome(409, 'A personalização não foi confirmada. Reabra o equipamento e confira a revisão.')
      : outcome(200, null, warnings.length ? {...data, warnings} : data)
  }

  const hash = await digest(body)
  const {data: prior, error: priorError} = await admin
    .from('game_actions')
    .select('request_hash')
    .eq('actor_id', actor)
    .eq('command_id', body.command_id)
    .maybeSingle()
  if (priorError) return outcome(503, 'Histórico de recursos indisponível.')
  if (prior && prior.request_hash !== hash) return outcome(409, 'Comando já utilizado.')
  const profile = equipmentProfile(instance, sheet, instances)
  const action = equipmentActionDefinitions(profile, sheet, instances).find(
    action =>
      action.id === body.action ||
      (action.type === 'floating_weapon' && body.action === action.id + ':maintain') ||
      (action.persistent && body.action === action.id + ':end') ||
      (action.type === 'store_and_release_ritual' &&
        [action.id + ':store', action.id + ':release'].includes(body.action))
  )
  if (!action) return outcome(422, 'A maldição deve estar aplicada e o equipamento em uso.')
  if (attackEquipmentEffect(action))
    return outcome(422, 'Esta maldição deve ser ativada ao rolar o ataque correspondente.')
  let cost = body.action.endsWith(':maintain') ? action.maintenancePE : action.pe
  let rolled = null,
    ritual = null
  if (action.type === 'store_and_release_ritual') {
    const store = body.action.endsWith(':store')
    if (
      body.ritual_cost !== undefined ||
      (store ? typeof body.ritual_id !== 'string' || body.ritual_id.length > 90 : body.ritual_id !== undefined)
    )
      return outcome(400, 'Ritual inválido.')
    cost = 0
    if (store) {
      // Ritual conhecido e alvo ser/área são a regra; a tela avisa, o servidor não trava.
      const {data, error: ritualError} = await admin
        .from('official_rituals')
        .select('id,name,data')
        .eq('id', body.ritual_id)
        .maybeSingle()
      if (ritualError) return outcome(503, 'Catálogo de rituais indisponível.')
      if (!data || !Number.isInteger(data.data.custo_pe_base)) return outcome(422, 'Selecione um ritual oficial.')
      cost = data.data.custo_pe_base
      ritual = data.id
    }
    const {data, error: saveError} = await admin.rpc('record_equipment_ritual', {
      ...identity,
      p_command: body.command_id,
      p_hash: hash,
      p_instance: instance.id,
      p_revision: revision,
      p_ritual: ritual,
      p_pe: cost,
      p_pe_max: calculateResource(sheet, 'pe', instances).effective,
      p_reason: action.entry.name,
    })
    return saveError || !data
      ? outcome(409, 'O ritual ou o gasto de PE não foi confirmado. Confira o estado do equipamento.')
      : outcome(200, null, data)
  }
  if (body.ritual_id !== undefined) return outcome(400, 'Ritual inesperado.')
  if (action.persistent) {
    if (body.ritual_cost !== undefined) return outcome(400, 'Custo de ritual inesperado.')
    const transition = body.action.endsWith(':end')
      ? 'end'
      : body.action.endsWith(':maintain')
        ? 'maintain'
        : 'activate'
    if (transition === 'end') cost = 0
    const {data, error: saveError} = await admin.rpc('record_equipment_activation', {
      ...identity,
      p_command: body.command_id,
      p_hash: hash,
      p_instance: instance.id,
      p_revision: revision,
      p_action: action.id,
      p_transition: transition,
      p_pe: cost,
      p_pe_max: calculateResource(sheet, 'pe', instances).effective,
      p_reason: action.entry.name,
    })
    return saveError || !data
      ? outcome(409, 'Verifique os PE e o estado do efeito antes de tentar novamente.')
      : outcome(200, null, data)
  }
  if (action.type === 'item_ritual') {
    const {data, error: ritualError} = await admin
      .from('official_rituals')
      .select('name,data')
      .eq('id', action.application.ritual)
      .maybeSingle()
    if (ritualError || !data || !Number.isInteger(data.data.custo_pe_base))
      return outcome(422, 'Ritual ou custo indisponível.')
    const known = instances.some(
      row =>
        row.data.quantity > 0 &&
        row.data.snapshot.type === 'ritual' &&
        ['official-ritual:', 'manual-catalog-ritual:'].some(
          prefix => row.data.snapshot.origin?.id === prefix + action.application.ritual
        )
    )
    cost = Math.max(0, data.data.custo_pe_base - (known ? action.knownDiscountPE : 0))
    ritual = data.name
  }
  if (cost === 'ritual_cost') {
    if (!Number.isInteger(body.ritual_cost) || body.ritual_cost < 0 || body.ritual_cost > 100)
      return outcome(422, 'Informe o custo do ritual validado pelo mestre.')
    cost = body.ritual_cost
  } else if (body.ritual_cost !== undefined) return outcome(400, 'Custo de ritual inesperado.')
  if (!Number.isInteger(cost) || cost < 0) return outcome(422, 'Use a descrição ou rolagem auxiliar desta maldição.')
  if (action.type === 'heal' && !prior) rolled = evaluateDice(parseDiceExpression(action.value), {die}).total
  if (cost === 0) return outcome(200, null, {ritual, cost})
  // PE insuficiente não trava: o gasto leva o PE a 0, como no ajuste de recursos.
  if (!prior && !Number.isFinite(sheet.resources?.pe?.current))
    return outcome(422, 'Configure os PE da ficha antes de ativar a maldição.')
  const peMax = calculateResource(sheet, 'pe', instances).effective
  const pvMax = action.type === 'heal' ? calculateResource(sheet, 'pv', instances).effective : null
  if (
    !prior &&
    (!Number.isFinite(peMax) ||
      (action.type === 'heal' && (!Number.isFinite(pvMax) || !Number.isFinite(sheet.resources?.pv?.current))))
  )
    return outcome(422, 'Configure os recursos da ficha antes de ativar a maldição.')
  const {data, error: saveError} = await admin.rpc('record_equipment_resources', {
    p_actor: actor,
    p_command: body.command_id,
    p_hash: hash,
    p_personal: personal,
    p_campaign_character: campaignCharacter,
    p_revision: revision,
    p_pe: cost,
    p_pe_max: peMax,
    p_pv: action.type === 'heal' ? (rolled ?? 1) : null,
    p_pv_max: pvMax,
    p_reason: action.entry.name + (ritual ? ' · ' + ritual : ''),
  })
  return saveError || !data
    ? outcome(409, 'A ação não foi confirmada. Consulte os recursos e tente com o mesmo comando.')
    : outcome(200, null, {...data, rolled: data.pv?.delta ?? null, ritual, cost})
}
