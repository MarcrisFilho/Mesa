import {useEffect, useId, useRef} from 'react'
import {useDiceTray} from '../dice-tray/context.js'
import {expressionPlan} from '../../domain/rules/roll-plan.js'
import {
  creatureAttackPlan,
  creatureAttributePlan,
  creatureDamagePlan,
  creatureSkillPlan,
} from '../../domain/rules/creature-rolls.js'
import {ATTRIBUTE_LABEL} from '../../domain/rules/creature-profile.js'

const attackKey = ({attack, index}) => attack.id ?? String(index)

// O que cada botão da ameaça põe na bandeja e o pedido que o lançamento faz.
const KINDS = {
  attribute: ({key}) => ({
    title: `Teste puro de ${ATTRIBUTE_LABEL[key]}`,
    plan: doc => creatureAttributePlan(doc, key),
    body: {type: 'attribute', attribute_id: key},
  }),
  skill: ({name}) => ({
    title: name,
    plan: doc => creatureSkillPlan(doc, name),
    body: {type: 'skill', skill_id: name},
  }),
  attack: payload => {
    const id = attackKey(payload),
      {name, damage} = payload.attack
    return {
      title: `Atacar com ${name}`,
      plan: doc => creatureAttackPlan(doc, id),
      body: {type: 'attack', attack_id: id},
      follow: damage ? {name, body: {type: 'damage', attack_id: id}} : undefined,
    }
  },
  damage: payload =>
    payload.attack
      ? {
          title: `${payload.attack.name}: dano`,
          plan: doc => creatureDamagePlan(doc, attackKey(payload)),
          body: {type: 'damage', attack_id: attackKey(payload)},
        }
      : {
          // Poder ou presença: uma soma livre, que não pertence à ficha no servidor.
          title: payload.label,
          loose: true,
          plan: () => expressionPlan(payload.expression),
          body: {type: 'manual', expression: payload.expression},
        },
}

/**
 * Leva os botões da ameaça para a bandeja do mestre, no mesmo esquema da ficha do jogador.
 * Devolve `prepare(payload)`, que retorna o motivo quando não dá para preparar, ou null sem bandeja.
 */
export default function useCreatureDice({doc, name, rowId, campaignId, writer, theme}) {
  const tray = useDiceTray()
  const owner = useId()
  const latest = useRef(null)
  latest.current = {doc, theme}

  useEffect(() => {
    tray?.refresh(owner)
  }, [tray, owner, doc])
  useEffect(() => (tray ? () => tray.leave(owner) : undefined), [tray, owner])
  if (!tray) return null

  const shared = {campaign_id: campaignId, visibility: 'master'}
  return payload => {
    const entry = KINDS[payload.type](payload)
    const target = entry.loose ? shared : {...shared, campaign_character_id: rowId}
    const replan = () => ({plan: entry.plan(latest.current.doc), theme: latest.current.theme})
    let now
    try {
      now = replan()
    } catch (cause) {
      return cause.message
    }
    tray.prepare({
      key: `${owner}:${JSON.stringify(entry.body)}`,
      owner,
      title: entry.title,
      subtitle: name,
      visibility: 'master',
      checked: !entry.loose,
      ...now,
      replan,
      body: () => ({...entry.body, ...target}),
      follow: entry.follow && {...entry.follow, body: {...entry.follow.body, ...target}},
      // A ficha editada é gravada antes do lançamento: o servidor rola a versão salva.
      begin: entry.loose
        ? undefined
        : async () => {
            if (writer.dirty) await writer.flush()
          },
    })
    return ''
  }
}
