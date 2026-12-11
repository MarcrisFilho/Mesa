import {originEffects} from '../rules/origin.js'
import {officialFlatEffects} from '../rules/official-origin.js'
import {officialAbilityEffects} from '../rules/official-ability-effects.js'
import {officialItemEffects} from '../rules/official-item-effects.js'

const permanent = {unit: 'until_removed'}
function fromOrigin(sheet) {
  const name = sheet.identity.origin?.label ?? 'Origem'
  return originEffects(sheet).map(e => ({
    instanceId: `origin:${e.id}`,
    type: 'origin',
    name,
    context: e.context ? e.id : null,
    rules: sheet.rules,
    effect: {
      schema_version: 1,
      id: `origin_${e.id
        .replace(/[^a-z0-9_:-]/gi, '_')
        .toLowerCase()
        .slice(0, 68)}`,
      source: {id: 'origin', version: '1', label: name},
      target:
        e.kind === 'attribute_test'
          ? {kind: 'skill', key: `test:${e.target}`}
          : e.kind === 'melee_damage'
            ? {kind: 'damage', key: 'melee'}
            : {kind: 'skill', key: e.target},
      operation: e.value < 0 ? 'subtract' : 'add',
      value: Math.abs(e.value),
      bonus_type: 'origin',
      trigger: 'always',
      duration: permanent,
      conditions: [],
      priority: 0,
      stacking: 'stack',
      active: true,
    },
  }))
}
function fromInstance(row) {
  const data = row.data,
    snapshot = data?.snapshot
  if (!snapshot) return []
  const equipment = ['weapon', 'equipment', 'item'].includes(snapshot.type)
  const state = data.state ?? {}
  const lists = [
    [snapshot, 'creation', snapshot.effects],
    [snapshot, 'creation', snapshot.mechanics?.effects],
    [snapshot, 'power', snapshot.mechanics?.passive_effects],
    [snapshot, 'power', snapshot.mechanics?.active_effects],
  ]
  for (const [index, modification] of (data.modifications ?? []).entries()) {
    const compatible = modification.mechanics?.compatible_equipment ?? []
    if (compatible.length && !compatible.includes(snapshot.type)) continue
    lists.push(
      [modification, `modification:${index}`, modification.effects],
      [modification, `modification:${index}`, modification.mechanics?.bonuses],
      [modification, `modification:${index}`, modification.mechanics?.penalties]
    )
  }
  for (const [index, curse] of (data.curses ?? []).entries())
    lists.push(
      [curse, `curse:${index}`, curse.effects],
      [curse, `curse:${index}`, curse.mechanics?.benefits],
      [curse, `curse:${index}`, curse.mechanics?.penalties],
      [curse, `curse:${index}`, curse.mechanics?.special_effects]
    )
  lists.push([snapshot, 'adjustment', data.adjustments])
  const output = []
  for (const [model, type, effects] of lists)
    for (const effect of effects ?? []) {
      const activeList = snapshot.mechanics?.active_effects === effects || snapshot.type === 'ritual'
      const stateId = `${type.replace(':', '_')}_${effect.id}`,
        key = `effect_${stateId}`
      const provenance = type.startsWith('modification:') || type.startsWith('curse:') ? type : 'snapshot'
      // Bônus de ataque e dano de uma arma (dela, das modificações e das
      // maldições ligadas a ela) valem só para os ataques com essa arma.
      const weapon = snapshot.type === 'weapon' && ['attack', 'damage'].includes(effect?.target?.kind) ? row.id : null
      output.push({
        ...(weapon ? {weapon} : {}),
        instanceId: `${row.id}:${provenance}`,
        stateId,
        type: snapshot.type === 'ritual' ? 'ritual' : type.split(':')[0],
        name: model.name ?? snapshot.name,
        rules: model.rules ?? snapshot.rules,
        equipment,
        equipped: Boolean(data.quantity > 0 && (data.equipped || snapshot.type === 'weapon')),
        active: state[key] === undefined ? !activeList && effect.active : state[key] === true,
        ended: state[`ended_${stateId}`] === true,
        remaining: state[`remaining_${stateId}`],
        effect,
      })
    }
  return output
}
export function collectEffectSources(sheet, instances = []) {
  const states = sheet.modules?.effect_state_v1 ?? {}
  const direct = [
    ...sheet.effects,
    ...Object.values(sheet.attributes ?? {}).flatMap(a => a?.modifiers ?? []),
    ...sheet.skills.flatMap(s => s.modifiers ?? []),
  ].map(effect => ({
    instanceId: 'sheet',
    type: 'sheet',
    name: effect.source?.label ?? 'Ficha',
    rules: sheet.rules,
    active: states[`active_${effect.id}`] === undefined ? effect.active : states[`active_${effect.id}`] === true,
    ended: states[`ended_${effect.id}`] === true,
    remaining: states[`remaining_${effect.id}`],
    effect,
  }))
  return [
    ...direct,
    ...fromOrigin(sheet),
    ...officialFlatEffects(sheet),
    ...officialAbilityEffects(sheet, instances),
    ...officialItemEffects(sheet, instances),
    ...instances.flatMap(fromInstance),
  ]
}
export function effectContext(sheet, extra = {}) {
  const triggers = (sheet.conditions ?? [])
    .filter((_, i) => sheet.modules?.[`condition_${i}`]?.active !== false)
    .map(c => `condition:${c.id}`)
  const values = {}
  for (const [key, attribute] of Object.entries(sheet.attributes ?? {}))
    if (typeof attribute?.base === 'number') values[`attribute:${key}`] = attribute.base
  for (const [key, resource] of Object.entries(sheet.resources ?? {})) {
    if (typeof resource?.current === 'number') values[`resource_max:${key}:current`] = resource.current
    if (typeof resource?.max === 'number') values[`resource_max:${key}`] = resource.max
  }
  return {...extra, triggers: [...triggers, ...(extra.triggers ?? [])], values: {...values, ...extra.values}}
}

// Fontes para resolver ataque e dano de um ataque específico. Efeitos ligados a
// uma arma só entram no ataque dessa arma, e qualquer chave de alvo vale para
// ela (a criação homebrew não precisa saber se o ataque é corpo a corpo).
export function attackEffectSources(sources, attack) {
  // Valor editado à mão na ficha substitui o cálculo: efeitos de dano ou de
  // acerto não somam por cima do que o jogador ou o mestre digitou.
  const fields = attack?.overrides?.fields ?? []
  const skipped = new Set([
    ...(fields.includes('damage') ? ['damage'] : []),
    ...(fields.includes('attack_bonus') ? ['attack'] : []),
  ])
  return sources.flatMap(source => {
    if (skipped.has(source.effect?.target?.kind)) return []
    if (!source.weapon) return [source]
    if (!attack?.instanceId || source.weapon !== attack.instanceId || !attack.kind) return []
    if (source.effect?.target?.key === attack.kind) return [source]
    return [{...source, effect: {...source.effect, target: {...source.effect.target, key: attack.kind}}}]
  })
}
