import {useEffect, useId, useState} from 'react'
import {Plus, Trash2} from 'lucide-react'
import {
  CATEGORY_OPTIONS,
  diceText,
  isRitualRoll,
  parseDice,
  ritualRollEffect,
  suggestedRitualCost,
  TYPES,
} from '../../domain/creations'
import {NumberField, SelectField, TextField} from '../character/Fields'

export function DiceField({label, value, onChange, onInvalid, placeholder = '2d10+3', required = false}) {
  const [text, setText] = useState(diceText(value))
  const [error, setError] = useState('')
  useEffect(() => {
    setText(diceText(value))
  }, [value])
  return (
    <label>
      {label}
      <input
        className="form-control"
        value={text}
        placeholder={placeholder}
        onChange={e => {
          const next = e.target.value
          setText(next)
          try {
            const parsed = parseDice(next)
            if (required && !parsed.length) throw new Error('Informe os dados, ex.: 2d6+2.')
            onChange(parsed)
            setError('')
            onInvalid?.(false)
          } catch (err) {
            setError(err.message)
            onInvalid?.(true)
          }
        }}
      />
      {error && <small role="alert">{error}</small>}
    </label>
  )
}

// Campo de texto livre com sugestões prontas (o usuário pode digitar outra coisa).
function SuggestField({label, value, onChange, options, placeholder}) {
  const id = useId()
  return (
    <>
      <TextField label={label} value={value} onChange={onChange} list={id} placeholder={placeholder} maxLength={2000} />
      <datalist id={id}>
        {options.map(option => (
          <option key={option} value={option} />
        ))}
      </datalist>
    </>
  )
}

// Lista fechada que preserva um valor antigo fora da lista.
function ChoiceField({label, value, onChange, options, empty = 'Não definido'}) {
  const known = options.some(([key]) => key === (value ?? ''))
  return (
    <SelectField label={label} value={value ?? ''} onChange={onChange}>
      <option value="">{empty}</option>
      {!known && value && <option value={value}>{value}</option>}
      {options.map(([key, text]) => (
        <option key={key} value={key}>
          {text}
        </option>
      ))}
    </SelectField>
  )
}

const EXECUTION = ['Padrão', 'Movimento', 'Completa', 'Reação', 'Livre']
const RANGE = ['Pessoal', 'Toque', 'Curto', 'Médio', 'Longo', 'Extremo', 'Ilimitado']
const DURATION = ['Instantânea', 'Cena', 'Sustentada', 'Definida', 'Permanente']
const RESISTANCE = [
  'Fortitude anula',
  'Fortitude reduz à metade',
  'Reflexos reduz à metade',
  'Vontade anula',
  'Vontade parcial',
]
const ABILITY_TYPE = ['Classe', 'Trilha', 'Origem', 'Geral', 'Paranormal']
const ACTIVATION = ['Passiva', 'Padrão', 'Movimento', 'Reação', 'Livre', 'Completa']
const DAMAGE_TYPE = [
  'Corte',
  'Impacto',
  'Perfuração',
  'Balístico',
  'Fogo',
  'Eletricidade',
  'Químico',
  'Mental',
  'Sangue',
  'Morte',
  'Conhecimento',
  'Energia',
  'Medo',
]
const WEAPON_RANGE = ['Corpo a corpo', 'Curto', 'Médio', 'Longo', 'Extremo']
const CURSE_APPLICATION = ['Arma', 'Proteção', 'Acessório', 'Qualquer item']
const categories = CATEGORY_OPTIONS.map(value => [value, `Categoria ${value}`])

const VERSION_NAMES = {discente: 'Discente', verdadeiro: 'Verdadeiro'}
const ROLL_NAMES = ['Dano', 'Cura', 'PV temporários', 'Teste', 'Efeito']

// Rolagens que a ficha oferece como botão de dado no card do ritual.
// `read` devolve a lista de efeitos e `write` grava a lista nova no rascunho.
function RitualRolls({title, effects, write, onInvalid, single = false}) {
  const rolls = (effects ?? []).filter(isRitualRoll)
  const replace = next => write([...(effects ?? []).filter(effect => !isRitualRoll(effect)), ...next])
  return (
    <div className="homebrew-rolls">
      <span className="creation-elements-label">{title}</span>
      {rolls.map((roll, index) => (
        <div className="homebrew-roll" key={roll.id}>
          <SuggestField
            label="Nome"
            value={roll.source.label}
            options={ROLL_NAMES}
            onChange={label =>
              replace(rolls.map((item, i) => (i === index ? {...item, source: {...item.source, label}} : item)))
            }
          />
          <DiceField
            label="Dados"
            value={[roll.dice]}
            placeholder="2d6+2"
            required
            onInvalid={bad => onInvalid?.(roll.id, bad)}
            onChange={dice => replace(rolls.map((item, i) => (i === index ? {...item, dice: dice[0]} : item)))}
          />
          <button
            type="button"
            className="icon-action"
            aria-label={`Remover rolagem ${roll.source.label}`}
            onClick={() => {
              onInvalid?.(roll.id, false)
              replace(rolls.filter((_, i) => i !== index))
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      {(!single || rolls.length === 0) && (
        <button
          type="button"
          className="btn btn-outline homebrew-add-roll"
          onClick={() => replace([...rolls, ritualRollEffect()])}
        >
          <Plus size={14} /> Rolagem
        </button>
      )}
    </div>
  )
}

function RitualFields({m, set, change, effects, onInvalid}) {
  const variants = m.variants ?? []
  function addVariant(prefix, extra) {
    change(d => {
      const list = (d.mechanics.variants ??= [])
      // "discente" e "verdadeiro" como id fazem a ficha mostrar o nome certo da versão.
      const named = prefix && prefix.toLowerCase()
      list.push({
        id:
          named && !list.some(variant => variant.id === named)
            ? named
            : `variation_${crypto.randomUUID().replaceAll('-', '')}`,
        description: '',
        costs: Number.isFinite(extra) ? {pe: extra} : {},
        effects: [],
      })
    })
  }
  return (
    <>
      <div className="creation-grid">
        <SelectField
          label="Círculo"
          value={String(m.circle ?? '')}
          onChange={value =>
            change(d => {
              const before = suggestedRitualCost(d.mechanics.circle)
              const circle = Number(value)
              d.mechanics.circle = circle
              const current = d.mechanics.costs?.pe
              // Só ajusta o custo quando ele ainda é o sugerido (ou está vazio).
              if (current === undefined || current === null || current === before)
                d.mechanics.costs = {...d.mechanics.costs, pe: suggestedRitualCost(circle)}
            })
          }
        >
          {[1, 2, 3, 4].map(circle => (
            <option key={circle} value={circle}>
              {circle}º círculo
            </option>
          ))}
        </SelectField>
        <NumberField
          label="Custo em PE"
          min={0}
          value={m.costs?.pe}
          onChange={v => set('costs', v === null ? {} : {...m.costs, pe: v})}
        />
        <SuggestField label="Execução" value={m.execution} onChange={v => set('execution', v)} options={EXECUTION} />
        <SuggestField label="Alcance" value={m.range} onChange={v => set('range', v)} options={RANGE} />
        <TextField
          label="Alvo ou área"
          value={m.target}
          onChange={v => set('target', v)}
          placeholder="1 ser, cone de 6 m…"
        />
        <SuggestField label="Duração" value={m.duration} onChange={v => set('duration', v)} options={DURATION} />
        <SuggestField
          label="Resistência"
          value={m.resistance}
          onChange={v => set('resistance', v)}
          options={RESISTANCE}
        />
      </div>
      <RitualRolls
        title="Rolagens (aparecem como botão de dado na ficha)"
        effects={effects}
        onInvalid={onInvalid}
        write={next =>
          change(d => {
            d.effects = next
          })
        }
      />
      <div className="homebrew-variants">
        <span className="creation-elements-label">Versões do ritual</span>
        {variants.map((variant, i) => (
          <div className="homebrew-variant" key={variant.id}>
            <TextField
              multiline
              label={VERSION_NAMES[variant.id] ?? `Versão ${i + 1}`}
              value={variant.description}
              onChange={value =>
                change(d => {
                  d.mechanics.variants[i].description = value
                })
              }
            />
            <NumberField
              label="PE extra"
              min={0}
              value={variant.costs?.pe}
              onChange={value =>
                change(d => {
                  d.mechanics.variants[i].costs = value === null ? {} : {pe: value}
                })
              }
            />
            <button
              type="button"
              className="icon-action"
              aria-label={`Remover versão ${i + 1}`}
              onClick={() =>
                change(d => {
                  d.mechanics.variants.splice(i, 1)
                })
              }
            >
              <Trash2 size={16} />
            </button>
            <RitualRolls
              title="Rolagem desta versão (opcional)"
              single
              effects={variant.effects}
              onInvalid={onInvalid}
              write={next =>
                change(d => {
                  d.mechanics.variants[i].effects = next
                })
              }
            />
          </div>
        ))}
        <div className="homebrew-chip-row">
          <button type="button" className="btn btn-outline" onClick={() => addVariant('Discente')}>
            <Plus size={14} /> Discente
          </button>
          <button type="button" className="btn btn-outline" onClick={() => addVariant('Verdadeiro')}>
            <Plus size={14} /> Verdadeiro
          </button>
          <button type="button" className="btn btn-outline" onClick={() => addVariant('')}>
            <Plus size={14} /> Outra versão
          </button>
        </div>
      </div>
    </>
  )
}

function AbilityFields({m, set, prop}) {
  return (
    <>
      <div className="creation-grid">
        <SuggestField label="Tipo" value={m.type} onChange={v => set('type', v)} options={ABILITY_TYPE} />
        <SuggestField label="Ativação" value={m.activation} onChange={v => set('activation', v)} options={ACTIVATION} />
        <NumberField
          label="Custo em PE"
          min={0}
          value={m.costs?.pe}
          onChange={v => set('costs', v === null ? {} : {...m.costs, pe: v})}
        />
        <SuggestField label="Duração" value={m.duration} onChange={v => set('duration', v)} options={DURATION} />
      </div>
      <TextField
        multiline
        label="Pré-requisitos"
        placeholder="Ex.: Agilidade 2, treinado em Luta"
        value={m.properties?.prerequisites_text}
        onChange={v => prop('prerequisites_text', v)}
      />
      <TextField
        multiline
        label="Limitações (uma por linha)"
        value={m.limitations?.join('\n')}
        onChange={v => set('limitations', v ? v.split('\n') : [])}
      />
    </>
  )
}

function AmmunitionField({m, prop}) {
  return (
    <ChoiceField
      label="Família de munição"
      value={m.properties?.ammunition_type}
      onChange={value => prop('ammunition_type', value)}
      empty="Nenhuma"
      options={[
        ['balas_curtas', 'Balas curtas'],
        ['balas_longas', 'Balas longas'],
        ['cartuchos', 'Cartuchos'],
        ['flechas', 'Flechas'],
        ['combustivel', 'Combustível'],
        ['foguete', 'Foguetes'],
      ]}
    />
  )
}

function WeaponFields({m, set, prop, onInvalid}) {
  return (
    <>
      <div className="creation-grid">
        <DiceField
          label="Dano"
          onInvalid={bad => onInvalid?.('weapon', bad)}
          value={m.damage}
          onChange={v => set('damage', v)}
        />
        <SuggestField
          label="Tipo de dano"
          value={m.damage_type}
          onChange={v => set('damage_type', v)}
          options={DAMAGE_TYPE}
        />
        <NumberField
          label="Margem de crítico"
          min={1}
          max={20}
          step={1}
          placeholder="20"
          value={m.critical?.threshold}
          onChange={v => set('critical', {...m.critical, threshold: v})}
        />
        <NumberField
          label="Multiplicador de crítico"
          min={1}
          step={1}
          placeholder="2"
          value={m.critical?.multiplier}
          onChange={v => set('critical', {...m.critical, multiplier: v})}
        />
        <ChoiceField
          label="Tipo de arma"
          value={m.type}
          onChange={v => set('type', v)}
          options={[
            ['corpo_a_corpo', 'Corpo a corpo'],
            ['arremesso', 'Arremesso'],
            ['disparo', 'Disparo'],
            ['fogo', 'Arma de fogo'],
          ]}
        />
        <ChoiceField
          label="Proficiência"
          value={m.properties?.proficiency}
          onChange={v => prop('proficiency', v)}
          options={[
            ['simples', 'Simples'],
            ['tatica', 'Tática'],
            ['pesada', 'Pesada'],
          ]}
        />
        <SuggestField label="Alcance" value={m.range} onChange={v => set('range', v)} options={WEAPON_RANGE} />
        <ChoiceField label="Categoria" value={m.category} onChange={v => set('category', v)} options={categories} />
        <AmmunitionField m={m} prop={prop} />
      </div>
    </>
  )
}

function GearFields({type, m, set, prop, change}) {
  return (
    <div className="creation-grid">
      <ChoiceField label="Categoria" value={m.category} onChange={v => set('category', v)} options={categories} />
      {type === 'equipment' ? (
        <NumberField label="Espaços" min={0} value={m.slots} onChange={v => set('slots', v)} />
      ) : (
        <NumberField label="Usos" min={0} value={m.uses} onChange={v => set('uses', v)} />
      )}
      <NumberField label="Peso (opcional)" min={0} value={m.weight} onChange={v => set('weight', v)} />
      <SelectField
        label="Serve como"
        value={m.properties?.equipment_type ?? (m.properties?.armor_type ? 'protecao' : '')}
        onChange={value =>
          change(d => {
            d.mechanics.properties = {
              ...d.mechanics.properties,
              equipment_type: value,
              armor_type: value === 'protecao' ? d.mechanics.properties?.armor_type || 'light' : '',
            }
          })
        }
      >
        <option value="">Equipamento geral</option>
        <option value="acessorio">Acessório</option>
        <option value="municao">Munição</option>
        <option value="protecao">Proteção</option>
      </SelectField>
      {m.properties?.equipment_type === 'protecao' && (
        <SelectField
          label="Tipo de proteção"
          value={m.properties.armor_type ?? ''}
          onChange={value => prop('armor_type', value)}
        >
          <option value="light">Leve</option>
          <option value="heavy">Pesada</option>
          <option value="shield">Escudo</option>
        </SelectField>
      )}
      {m.properties?.equipment_type === 'municao' && <AmmunitionField m={m} prop={prop} />}
    </div>
  )
}

// Mudanças automáticas na arma quando a modificação ou maldição é ligada a ela.
// As chaves são lidas por homebrewWeaponEffects (equipment-customization.js).
const WEAPON_EFFECT_KEYS = [
  'weapon_attack_bonus',
  'weapon_base_dice',
  'weapon_damage_flat',
  'weapon_damage_dice',
  'weapon_damage_type',
  'weapon_critical_threat',
  'weapon_critical_multiplier',
  'weapon_range_steps',
  'weapon_automatic',
]
function WeaponEffectsFields({m, prop}) {
  const p = m.properties ?? {}
  const dice = String(p.weapon_damage_dice ?? '').trim()
  const diceInvalid = dice && !/^\d{1,3}d\d{1,4}([+-]\d{1,6})?$/i.test(dice.replaceAll(' ', ''))
  return (
    <details className="creation-weapon-effects" open={WEAPON_EFFECT_KEYS.some(key => p[key])}>
      <summary>Efeitos na arma (aplicados automaticamente no ataque)</summary>
      <p className="hint">Deixe em branco o que não muda. Só vale quando estiver ligada a uma arma.</p>
      <div className="creation-grid">
        <NumberField
          label="Bônus no teste de ataque"
          step={1}
          value={p.weapon_attack_bonus ?? null}
          onChange={v => prop('weapon_attack_bonus', v)}
        />
        <NumberField
          label="Dados a mais no dano da arma"
          step={1}
          value={p.weapon_base_dice ?? null}
          onChange={v => prop('weapon_base_dice', v)}
        />
        <NumberField
          label="Dano fixo a mais"
          step={1}
          value={p.weapon_damage_flat ?? null}
          onChange={v => prop('weapon_damage_flat', v)}
        />
        <label>
          Dano extra (dados)
          <input
            className="form-control"
            value={p.weapon_damage_dice ?? ''}
            placeholder="1d8"
            maxLength={20}
            onChange={e => prop('weapon_damage_dice', e.target.value)}
          />
          {diceInvalid && <small role="alert">Use dados como 1d8 ou 2d6+1.</small>}
        </label>
        <SuggestField
          label="Tipo do dano extra"
          value={p.weapon_damage_dice_type}
          onChange={v => prop('weapon_damage_dice_type', v)}
          options={DAMAGE_TYPE}
        />
        <SuggestField
          label="Novo tipo de dano da arma"
          value={p.weapon_damage_type}
          onChange={v => prop('weapon_damage_type', v)}
          options={DAMAGE_TYPE}
        />
        <NumberField
          label="Margem de ameaça a mais"
          step={1}
          value={p.weapon_critical_threat ?? null}
          onChange={v => prop('weapon_critical_threat', v)}
        />
        <NumberField
          label="Multiplicador de crítico a mais"
          step={1}
          value={p.weapon_critical_multiplier ?? null}
          onChange={v => prop('weapon_critical_multiplier', v)}
        />
        <NumberField
          label="Passos de alcance (+1 = Curto → Médio)"
          step={1}
          value={p.weapon_range_steps ?? null}
          onChange={v => prop('weapon_range_steps', v)}
        />
      </div>
      <label className="sheet-check">
        <input
          type="checkbox"
          checked={p.weapon_damage_dice_critical === true}
          onChange={e => prop('weapon_damage_dice_critical', e.target.checked)}
        />
        Dano extra é multiplicado no crítico
      </label>
      <label className="sheet-check">
        <input
          type="checkbox"
          checked={p.weapon_automatic === true}
          onChange={e => prop('weapon_automatic', e.target.checked)}
        />
        Torna a arma automática (libera Rajada)
      </label>
    </details>
  )
}

function ModificationFields({m, change, prop}) {
  const chosen = m.compatible_equipment ?? []
  return (
    <>
      <span className="creation-elements-label">Pode ser aplicada em (nenhum marcado = qualquer item)</span>
      <div className="creation-elements">
        {['weapon', 'equipment', 'item'].map(type => (
          <label key={type}>
            <input
              type="checkbox"
              checked={chosen.includes(type)}
              onChange={event =>
                change(d => {
                  const current = d.mechanics.compatible_equipment ?? []
                  d.mechanics.compatible_equipment = event.target.checked
                    ? [...current, type]
                    : current.filter(value => value !== type)
                })
              }
            />
            {TYPES[type]}
          </label>
        ))}
      </div>
      <TextField
        multiline
        label="Restrições (opcional)"
        placeholder="Ex.: só armas de fogo"
        value={m.properties?.compatibility}
        onChange={v => prop('compatibility', v)}
      />
      {(!chosen.length || chosen.includes('weapon')) && <WeaponEffectsFields m={m} prop={prop} />}
    </>
  )
}

function CurseFields({m, set, prop}) {
  return (
    <>
      <div className="creation-grid">
        <SuggestField
          label="Aplicada em"
          value={m.application}
          onChange={v => set('application', v)}
          options={CURSE_APPLICATION}
        />
        <NumberField
          label="Custo em PE para ativar (opcional)"
          min={0}
          value={m.costs?.pe}
          onChange={v => set('costs', v === null ? {} : {...m.costs, pe: v})}
        />
      </div>
      <TextField
        multiline
        label="Restrições (opcional)"
        value={m.properties?.compatibility}
        onChange={v => prop('compatibility', v)}
      />
      <WeaponEffectsFields m={m} prop={prop} />
    </>
  )
}

export default function HomebrewFields({document, change, onInvalid}) {
  const m = document.mechanics,
    type = document.type
  const set = (key, value) =>
    change(d => {
      d.mechanics[key] = value
    })
  const prop = (key, value) =>
    change(d => {
      d.mechanics.properties = {...d.mechanics.properties, [key]: value}
    })
  return (
    <section className="creation-specific">
      {type === 'ritual' && (
        <RitualFields m={m} set={set} change={change} effects={document.effects} onInvalid={onInvalid} />
      )}
      {['ability', 'power'].includes(type) && <AbilityFields m={m} set={set} prop={prop} />}
      {type === 'weapon' && <WeaponFields m={m} set={set} prop={prop} onInvalid={onInvalid} />}
      {['equipment', 'item'].includes(type) && <GearFields type={type} m={m} set={set} prop={prop} change={change} />}
      {type === 'modification' && <ModificationFields m={m} change={change} prop={prop} />}
      {type === 'curse' && <CurseFields m={m} set={set} prop={prop} />}
      <details>
        <summary>Anotações extras</summary>
        <TextField
          multiline
          label="Propriedades e observações"
          value={m.properties?.notes}
          onChange={v => prop('notes', v)}
        />
      </details>
    </section>
  )
}
