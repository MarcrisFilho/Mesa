import {useEffect, useId, useRef} from 'react'
import {useDiceTray, freeAction} from '../dice-tray/context.js'
import {sheetDiceTheme} from '../dice-tray/dice-colors.js'
import {attributePlan, attackPlan, damagePlan, expressionPlan, skillPlan} from '../../domain/rules/roll-plan.js'
import {attackSkillId, findCombatAttack} from '../../domain/rules/combat-attacks.js'
import {ATTRIBUTES} from '../../domain/rules/registry.js'

/**
 * Leva as ações da ficha para a bandeja. Preparar só lê a ficha: nada é sorteado, gravado ou gasto
 * antes de o jogador lançar. Sem bandeja (desligada ou fora da sessão), devolve null e a ficha rola direto.
 *
 * sheet: {data, instances, name}; writer: gravação da ficha; equipment: trava e custo das ações pagas.
 */
export default function useSheetDice({
  sheet,
  target,
  campaignId,
  master,
  visibility,
  writer,
  equipment,
  refresh,
  enabled,
}) {
  const tray = useDiceTray()
  const owner = useId()
  const latest = useRef(null)
  latest.current = {sheet, visibility, equipment, refresh}
  const active = Boolean(tray && enabled)

  useEffect(() => {
    if (active) tray.refresh(owner)
  }, [active, tray, owner, sheet.data, sheet.instances])
  useEffect(() => {
    if (!active) return undefined
    return () => tray.leave(owner)
  }, [active, tray, owner])
  if (!active) return null

  const sheetTarget = {...target, campaign_id: campaignId ?? undefined}
  const saved = async () => {
    if (writer.dirty) await writer.flush()
  }
  // Outro aparelho mudou a ficha: busca a versão gravada, se não houver nada digitado aqui.
  const reload = async () => {
    if (!writer.writesPending) writer.rebase(await writer.load())
    await latest.current.refresh?.()
  }

  const theme = () => sheetDiceTheme(latest.current.sheet.data)

  const kinds = {
    attribute: ({key}) => ({
      title: ATTRIBUTES.find(([id]) => id === key)?.[2] ?? 'Atributo',
      checked: true,
      plan: ({data, instances}) => attributePlan(data, instances, key),
      body: () => ({type: 'attribute', attribute_id: key}),
    }),
    skill: ({id, name, contexts}) => ({
      title: name,
      checked: true,
      plan: ({data, instances}) => skillPlan(data, instances, id, contexts),
      body: () => ({type: 'skill', skill_id: id, contexts}),
    }),
    damage: ({attack, mode}) => ({
      title: `${attack.name}: dano`,
      checked: true,
      plan: ({data, instances}) => damagePlan(data, instances, attack.id, mode),
      body: () => ({type: 'damage', attack_id: attack.id, ...(mode ? {attack_mode: mode} : {})}),
    }),
    attack: ({attack, mode, effect, defense}) => {
      const skillId = ({data, instances}) =>
        attackSkillId(data, findCombatAttack(data, instances, attack.id, mode) ?? attack)
      return {
        title: `Atacar com ${attack.name}`,
        checked: true,
        plan: now => {
          const plan = attackPlan(now.data, now.instances, attack.id, {
            mode,
            skillId: skillId(now),
            effectId: effect?.id,
          })
          return effect ? {...plan, notes: [...plan.notes, `${effect.entry.name}: ${effect.pe} PE ao lançar`]} : plan
        },
        body: now => ({
          type: 'attack',
          attack_id: attack.id,
          ...(mode ? {attack_mode: mode} : {}),
          skill_id: skillId(now),
          ...(effect ? {include_damage: true, equipment_action: effect.id} : {}),
          ...(effect?.type === 'conditional_damage'
            ? {target_element: effect.application.targetElement, ...(defense ? {target_defense: Number(defense)} : {})}
            : {}),
        }),
        // O acerto sai sozinho. O dano é outro lançamento, depois que o jogador vê o resultado.
        follow: effect
          ? undefined
          : {name: attack.name, body: {type: 'damage', attack_id: attack.id, ...(mode ? {attack_mode: mode} : {})}},
        // O custo sai junto com o lançamento, uma vez. Até a resposta, a ficha não grava por cima.
        begin: effect ? () => latest.current.equipment.begin(effect.pe) : undefined,
      }
    },
    ritual: ({reference, ritual, version, formula}) => ({
      title: `${ritual.name} · ${version.name}`,
      plan: () => expressionPlan(formula),
      body: () => ({type: 'ritual', ...reference, ritual_version: version.id, ritual_formula: formula}),
    }),
    // Rolagem auxiliar de equipamento: não pertence à ficha no servidor.
    expression: ({expression, name}) => ({
      title: name,
      loose: true,
      plan: () => expressionPlan(expression),
      body: () => ({type: 'manual', expression}),
    }),
  }

  return {
    openFree: ({quiet} = {}) => tray.openFree(freeAction({campaignId, master, quiet, theme: theme()})),
    /** Põe os dados da ação na bandeja. Devolve o motivo quando a ação ainda não pode ser preparada. */
    prepare(kind, spec) {
      const entry = kinds[kind](spec)
      const now = () => ({data: latest.current.sheet.data, instances: latest.current.sheet.instances})
      let plan
      try {
        plan = entry.plan(now())
      } catch (cause) {
        return cause.message
      }
      const shown = entry.loose ? (campaignId && master ? 'master' : 'personal') : visibility
      tray.prepare({
        key: `${owner}:${kind}:${JSON.stringify(entry.body(now()))}`,
        owner,
        title: entry.title,
        subtitle: sheet.name,
        visibility: shown,
        checked: entry.checked,
        plan,
        theme: theme(),
        replan: () => ({plan: entry.plan(now()), theme: theme()}),
        body: () => ({
          ...entry.body(now()),
          ...(entry.loose
            ? {visibility: shown, campaign_id: shown === 'master' ? campaignId : undefined}
            : {...sheetTarget, visibility: latest.current.visibility}),
        }),
        follow: entry.follow && {
          ...entry.follow,
          body: {...entry.follow.body, ...sheetTarget, visibility: shown},
        },
        begin: entry.begin ?? (entry.loose ? undefined : saved),
        reload,
        onResult: spec.onResult,
      })
      return ''
    },
  }
}
