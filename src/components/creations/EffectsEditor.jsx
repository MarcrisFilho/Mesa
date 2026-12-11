import {isRitualRoll, newEffect} from '../../domain/creations'
import {TextField, NumberField, SelectField, CheckField} from '../character/Fields'
const TARGETS = ['attribute', 'skill', 'defense', 'attack', 'damage', 'movement', 'resource_max', 'resistance'],
  OPS = ['add', 'subtract', 'multiply', 'replace', 'minimum', 'maximum', 'modify_dice']
// Nomes em português para as opções técnicas dos efeitos.
const LABEL = {
  attribute: 'Atributo',
  skill: 'Perícia',
  defense: 'Defesa',
  attack: 'Ataque',
  damage: 'Dano',
  movement: 'Deslocamento',
  resource_max: 'Máximo de PV/PE/SAN',
  resistance: 'Resistência',
  add: 'Somar',
  subtract: 'Subtrair',
  multiply: 'Multiplicar',
  replace: 'Substituir',
  minimum: 'Mínimo',
  maximum: 'Máximo',
  modify_dice: 'Alterar dados',
  instant: 'Instantâneo',
  round: 'Rodada',
  turn: 'Turno',
  scene: 'Cena',
  session: 'Sessão',
  second: 'Segundo',
  until_removed: 'Até remover',
  stack: 'Soma com outros',
  highest: 'Só o maior',
  lowest: 'Só o menor',
  eq: 'igual a',
  ne: 'diferente de',
  gt: 'maior que',
  gte: 'maior ou igual a',
  lt: 'menor que',
  lte: 'menor ou igual a',
}
export default function EffectsEditor({document, change}) {
  function update(i, patch) {
    change(d => {
      d.effects[i] = {...d.effects[i], ...patch}
    })
  }
  return (
    <details className="creation-advanced">
      <summary>
        Efeitos automáticos na ficha · {document.effects.filter(effect => !isRitualRoll(effect)).length}
      </summary>
      <p className="hint">
        Opcional. Ex.: Perícia · acrobacia · Somar 2. A chave usa o nome sem acento (agility, pv, luta…).
      </p>
      {document.effects.map((effect, i) =>
        isRitualRoll(effect) ? null : (
          <fieldset key={effect.id} className="creation-effect">
            <legend>Efeito {i + 1}</legend>
            <TextField
              label="Nome / fonte"
              value={effect.source.label}
              maxLength={120}
              onChange={label => update(i, {source: {...effect.source, label}})}
            />
            <div className="creation-grid">
              <SelectField
                label="Alvo"
                value={effect.target.kind}
                onChange={kind => update(i, {target: {kind, key: effect.target.key}})}
              >
                {TARGETS.map(k => (
                  <option key={k} value={k}>
                    {LABEL[k] ?? k}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Chave do alvo"
                value={effect.target.key}
                maxLength={80}
                onChange={key => update(i, {target: {...effect.target, key}})}
              />
              <SelectField
                label="Operação"
                value={effect.operation}
                onChange={operation =>
                  change(d => {
                    const item = d.effects[i]
                    item.operation = operation
                    if (operation === 'modify_dice') {
                      delete item.value
                      item.dice = {count: 1, sides: 20, modifier: 0}
                    } else {
                      delete item.dice
                      item.value = 0
                    }
                  })
                }
              >
                {OPS.map(k => (
                  <option key={k} value={k}>
                    {LABEL[k] ?? k}
                  </option>
                ))}
              </SelectField>
            </div>
            {effect.operation === 'modify_dice' ? (
              <div className="creation-grid">
                {['count', 'sides', 'modifier'].map(k => (
                  <NumberField
                    key={k}
                    label={k}
                    value={effect.dice?.[k]}
                    onChange={value => update(i, {dice: {...effect.dice, [k]: value}})}
                  />
                ))}
              </div>
            ) : (
              <NumberField label="Valor" value={effect.value} onChange={value => update(i, {value})} />
            )}
            <div className="creation-grid">
              <TextField
                label="Tipo de bônus"
                value={effect.bonus_type}
                maxLength={80}
                onChange={bonus_type => update(i, {bonus_type})}
              />
              <TextField
                label="Gatilho"
                value={effect.trigger}
                maxLength={80}
                onChange={trigger => update(i, {trigger})}
              />
              <SelectField
                label="Duração"
                value={effect.duration.unit}
                onChange={unit => update(i, {duration: {unit}})}
              >
                {['instant', 'round', 'turn', 'scene', 'session', 'second', 'until_removed'].map(k => (
                  <option key={k} value={k}>
                    {LABEL[k] ?? k}
                  </option>
                ))}
              </SelectField>
              <NumberField
                label="Prioridade"
                step={1}
                min={-1000}
                max={1000}
                value={effect.priority}
                onChange={priority => update(i, {priority})}
              />
              <SelectField label="Acumulação" value={effect.stacking} onChange={stacking => update(i, {stacking})}>
                {['stack', 'highest', 'lowest', 'replace'].map(k => (
                  <option key={k} value={k}>
                    {LABEL[k] ?? k}
                  </option>
                ))}
              </SelectField>
            </div>
            <details>
              <summary>Condições ({effect.conditions.length})</summary>
              {effect.conditions.map((condition, j) => (
                <div className="creation-grid" key={j}>
                  <SelectField
                    label="Alvo da condição"
                    value={condition.target.kind}
                    onChange={kind =>
                      change(d => {
                        d.effects[i].conditions[j].target.kind = kind
                      })
                    }
                  >
                    {TARGETS.map(k => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </SelectField>
                  <TextField
                    label="Chave"
                    value={condition.target.key}
                    onChange={key =>
                      change(d => {
                        d.effects[i].conditions[j].target.key = key
                      })
                    }
                  />
                  <SelectField
                    label="Comparação"
                    value={condition.comparison}
                    onChange={comparison =>
                      change(d => {
                        d.effects[i].conditions[j].comparison = comparison
                      })
                    }
                  >
                    {['eq', 'ne', 'gt', 'gte', 'lt', 'lte'].map(k => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </SelectField>
                  <NumberField
                    label="Valor"
                    value={condition.value}
                    onChange={value =>
                      change(d => {
                        d.effects[i].conditions[j].value = value
                      })
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() =>
                      change(d => {
                        d.effects[i].conditions.splice(j, 1)
                      })
                    }
                  >
                    Remover condição
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  change(d => {
                    d.effects[i].conditions.push({
                      target: {kind: 'skill', key: 'acrobacia'},
                      comparison: 'gte',
                      value: 0,
                    })
                  })
                }
              >
                Adicionar condição
              </button>
            </details>
            <CheckField label="Ativo inicialmente" value={effect.active} onChange={active => update(i, {active})} />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                change(d => {
                  d.effects.splice(i, 1)
                })
              }
            >
              Remover efeito
            </button>
          </fieldset>
        )
      )}
      <button
        type="button"
        className="btn btn-outline"
        onClick={() =>
          change(d => {
            d.effects.push(newEffect(d))
          })
        }
      >
        Adicionar efeito
      </button>
    </details>
  )
}
