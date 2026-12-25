// Prévia da rolagem: os dados que a ficha pede, sem sortear, gravar ou gastar nada.
// Usa as mesmas funções que a Edge Function `dice-roll`; tests/roll-plan.test.mjs compara as duas.
import {parseDiceExpression} from '../dice/engine.js'
import {resolveDiceEffects, resolveEffects} from '../effects/engine.js'
import {attackEffectSources, collectEffectSources, effectContext} from '../effects/sources.js'
import {resolveAttackSkill} from './attack-skills.js'
import {effectiveAttribute} from './character-calculations.js'
import {attackDamageTerms, findCombatAttack} from './combat-attacks.js'
import {attackEquipmentEffect} from './equipment-effects.js'
import {ATTRIBUTES} from './registry.js'
import {advantagedAttribute, attributeTestProfile, rollAdvantage, sheetSkillProfile} from './test-profile.js'

const test = (terms, selection, bonus) => ({key: 'test', label: 'Teste', terms, selection, bonus})

export function attributePlan(sheet, instances, key) {
  const entry = ATTRIBUTES.find(([id]) => id === key)
  if (!entry) throw Error('Atributo indisponível.')
  const base = effectiveAttribute(sheet, key, instances, true, collectEffectSources(sheet, instances))
  const advantage = Number.isInteger(base) ? rollAdvantage(sheet) : 0
  const {expression, selection} = attributeTestProfile(advantagedAttribute(base, advantage))
  return {groups: [test(expression, selection, 0)], notes: advantageNote(advantage)}
}

const advantageNote = advantage =>
  advantage ? [`Vantagens da ficha: ${advantage > 0 ? '+' : '−'}${Math.abs(advantage)} no atributo`] : []

export function skillPlan(sheet, instances, skillId, contexts = []) {
  const skill = sheet.skills.find(item => item.id === skillId)
  if (!skill) throw Error('Perícia indisponível.')
  const profile = sheetSkillProfile(sheet, skill, contexts, instances)
  return {
    groups: [test(profile.expression, profile.selection, profile.bonus)],
    notes: [
      ...advantageNote(profile.advantage),
      ...(profile.dicePenalty ? [`Equipamento: −${profile.dicePenalty} no teste`] : []),
    ],
  }
}

// O multiplicador do crítico só vale depois do teste, e o servidor confere se o acerto foi mesmo crítico.
export function attackDamagePlan(sheet, attack, sources, multiplier = 1) {
  if (!['melee', 'ranged'].includes(attack?.kind) || !attack.damage?.length)
    throw Error('Dano ou contexto não configurado.')
  const shared = {
    target: {kind: 'damage', key: attack.kind},
    rules: sheet.rules,
    sources: attackEffectSources(sources, attack),
    context: effectContext(sheet, {tags: [attack.kind], triggers: [attack.kind]}),
  }
  const dice = resolveDiceEffects({...shared, expression: attack.damage, policy: 'append'})
  return {
    key: 'damage',
    label: 'Dano',
    terms: attackDamageTerms(attack, dice.expression, multiplier),
    selection: 'all',
    bonus: resolveEffects({...shared, base: 0}).value,
  }
}

const usableAttack = (sheet, instances, attackId, mode) => {
  const attack = findCombatAttack(sheet, instances, attackId, mode)
  if (!attack) throw Error('Ataque indisponível.')
  if (attack.ammunitionError) throw Error(attack.ammunitionError)
  return attack
}

export function damagePlan(sheet, instances, attackId, mode) {
  const attack = usableAttack(sheet, instances, attackId, mode)
  return {
    groups: [{...attackDamagePlan(sheet, attack, collectEffectSources(sheet, instances)), key: 'test'}],
    attack,
    notes: [],
  }
}

// Primeiro só o acerto. `follow` são os dados que o resultado libera: o dano comum e o do crítico.
// O ataque pago é um pedido só no servidor: o dano vai junto na assinatura, marcado como `later`, e aparece depois.
export function attackPlan(sheet, instances, attackId, {mode, skillId, effectId} = {}) {
  const attack = usableAttack(sheet, instances, attackId, mode)
  const skill = sheet.skills.find(item => item.id === skillId)
  if (!skill) throw Error('Escolha a perícia deste ataque nas configurações dele.')
  const resolved = resolveAttackSkill(sheet, attack, skillId)
  if (!resolved.ok) throw Error(resolved.reason)
  const paid = effectId ? attack.actions?.find(action => action.id === effectId && attackEquipmentEffect(action)) : null
  if (effectId && !paid) throw Error('Maldição indisponível para o ataque.')
  const sources = collectEffectSources(sheet, instances)
  const profile = sheetSkillProfile(sheet, skill, [resolved.kind], instances, sources, attack.attackDicePenalty ?? 0)
  const hit = resolveEffects({
    base: profile.bonus,
    target: {kind: 'attack', key: resolved.kind},
    rules: sheet.rules,
    sources: attackEffectSources(sources, attack),
    context: effectContext(sheet, {tags: [resolved.kind], triggers: [resolved.kind]}),
  })
  const damage = multiplier => ({
    ...attackDamagePlan(sheet, attack, sources, multiplier),
    key: 'test',
  })
  return {
    groups: [
      {
        ...test(
          profile.expression,
          profile.selection,
          hit.value + (attack.attackBonus ?? 0) + (paid?.attackBonus ?? 0)
        ),
        label: 'Acerto',
      },
      ...(paid ? [{...attackDamagePlan(sheet, attack, sources), later: true}] : []),
    ],
    follow: paid ? null : {normal: [damage(1)], critical: [damage(attack.critical.multiplier)]},
    attack,
    paid,
    notes: [
      `Teste de ${skill.name}`,
      ...advantageNote(profile.advantage),
      ...(profile.dicePenalty ? [`Penalidade de ${profile.dicePenalty} no teste`] : []),
      `Crítico com ${attack.critical.threshold} ou mais no dado · dano ×${attack.critical.multiplier}`,
    ],
  }
}

export const expressionPlan = expression => ({
  groups: [{...test(parseDiceExpression(expression), 'all', 0), label: 'Soma'}],
  notes: [],
})
