import {useEffect, useRef} from 'react'
import {ChevronDown, ChevronUp, Settings2} from 'lucide-react'
import OriginEditor from './OriginEditor'
import {ATTRIBUTES, CLASSES} from '../../domain/rules/registry'
import {SURVIVOR_SPECIALIZATIONS} from '../../domain/rules/survivor-specialization.js'
import {RANKS, normalizeEquipmentName} from '../../domain/rules/equipment-customization.js'
import {attributeBreakdown} from '../../domain/rules/character-calculations'
import {ROLL_ADVANTAGE_LIMIT, rollAdvantage} from '../../domain/rules/test-profile.js'
import {TextField, NumberField, SelectField, moduleValue} from './Fields'
export function IdentityPanel({draft, change}) {
  const s = draft.sheet_data
  const survivor = s.identity.class?.id === 'sobrevivente',
    fixedClass = survivor || Boolean(s.modules.survivor_transition_v1)
  const nex = survivor ? 0 : s.identity.nex
  const identity = (key, value) =>
    change(d => {
      d.sheet_data.identity[key] = value
    })
  const reference = (key, value) => identity(key, {id: value || 'manual', label: value, version: 'manual-1'})
  return (
    <section className="sheet-section identity-panel">
      <div className="section-heading-inline">
        <h2>Identidade</h2>
        <details className="section-settings">
          <summary aria-label="Configurar identidade e origem" title="Configurar identidade e origem">
            <Settings2 size={16} aria-hidden="true" />
          </summary>
          <div className="section-settings-content">
            <TextField
              label="Conceito"
              value={draft.concept}
              maxLength={1000}
              onChange={v =>
                change(d => {
                  d.concept = v
                })
              }
            />
            <TextField
              label="Classe personalizada / nome"
              value={s.identity.class?.label}
              maxLength={120}
              onChange={v =>
                identity('class', {
                  id: s.identity.class?.id || 'manual',
                  label: v,
                  version: s.identity.class?.version || 'manual-1',
                })
              }
            />
            <OriginEditor sheet={s} change={change} />
            <div className="sheet-pair">
              <TextField
                label="Trilha"
                value={s.identity.path?.label ?? s.identity.path?.id}
                maxLength={120}
                onChange={v => reference('path', v)}
              />
            </div>
            <div className="sheet-pair">
              <TextField label="Patente" value={s.identity.rank} onChange={v => identity('rank', v)} />
              <SelectField
                label="Afinidade"
                value={s.identity.affinity ?? ''}
                onChange={v =>
                  change(d => {
                    if (v) d.sheet_data.identity.affinity = v
                    else delete d.sheet_data.identity.affinity
                  })
                }
              >
                <option value="">Não definida</option>
                {['realidade', 'morte', 'sangue', 'conhecimento', 'energia', 'medo'].map(e => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </SelectField>
            </div>
          </div>
        </details>
      </div>
      <TextField
        label="Nome"
        value={draft.name}
        maxLength={90}
        required
        onChange={v =>
          change(d => {
            d.name = v
          })
        }
      />
      <SelectField
        label="Classe"
        disabled={fixedClass}
        value={s.identity.class?.id ?? ''}
        onChange={v =>
          change(d => {
            if (d.sheet_data.identity.class?.id !== v) {
              delete d.sheet_data.modules.survivor_specialization_v1
              if (v === 'sobrevivente')
                d.sheet_data.combat.proficiencies = [
                  ...new Set([...(d.sheet_data.combat.proficiencies ?? []), 'Armas simples']),
                ]
            }
            d.sheet_data.identity.class = {id: v || 'manual', label: CLASSES[v] ?? v, version: 'manual-1'}
          })
        }
      >
        <option value="">Não definida</option>
        {Object.entries(CLASSES)
          .filter(([id]) => id !== 'sobrevivente' || survivor)
          .map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        {s.identity.class && !CLASSES[s.identity.class.id] && (
          <option value={s.identity.class.id}>{s.identity.class.label || s.identity.class.id}</option>
        )}
      </SelectField>
      {s.identity.class?.id === 'sobrevivente' && (
        <SelectField
          label="Especialização inicial"
          required
          value={s.modules.survivor_specialization_v1?.id ?? ''}
          onChange={id => change(d => moduleValue(d.sheet_data, 'survivor_specialization_v1', {id}))}
        >
          <option value="">Escolha uma especialização</option>
          {Object.entries(SURVIVOR_SPECIALIZATIONS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <div className="identity-split">
        <div className="identity-split-inner">
          <div className="identity-split-main">
            {s.identity.class?.id === 'sobrevivente' ? (
              <div className="identity-reference">
                <span>Especialização</span>
                <strong>{SURVIVOR_SPECIALIZATIONS[s.modules.survivor_specialization_v1?.id] ?? '—'}</strong>
              </div>
            ) : (
              <div className="identity-reference">
                <span>Trilha</span>
                <strong>{s.identity.path?.label ?? s.identity.path?.id ?? '—'}</strong>
              </div>
            )}
            <div className="identity-reference">
              <span>Origem</span>
              <strong>{s.identity.origin?.label ?? s.identity.origin?.id ?? '—'}</strong>
            </div>
          </div>
          <RankPicker value={s.identity.rank} onChange={v => identity('rank', v)} />
        </div>
      </div>
      <div className="identity-nex">
        NEX <strong>{nex ?? '—'}%</strong>
      </div>
      <div className="identity-nex-track" aria-hidden="true">
        <span style={{width: `${Math.max(0, Math.min(100, Number(nex) || 0))}%`}} />
      </div>
    </section>
  )
}
// Patente no cabeçalho: escolha livre, salva pelo autosave da ficha.
// Valores fora da lista (digitados antes) continuam aparecendo.
function RankPicker({value, onChange}) {
  const current = RANKS.find(rank => rank.id === normalizeEquipmentName(value))
  const limits = current?.limits
  return (
    <div
      className="identity-rank"
      title={limits ? `Itens por categoria: I ${limits[0]} · II ${limits[1]} · III ${limits[2]} · IV ${limits[3]}` : ''}
    >
      <span id="identity-rank-label">Patente</span>
      <select
        aria-labelledby="identity-rank-label"
        value={current?.label ?? value ?? ''}
        onChange={event => onChange(event.target.value)}
      >
        <option value="">—</option>
        {RANKS.map(rank => (
          <option key={rank.id} value={rank.label}>
            {rank.label}
          </option>
        ))}
        {value && !current && <option value={value}>{value}</option>}
      </select>
    </div>
  )
}
export function AttributePanel({sheet, change, instances = [], editable = true, onRoll, rolling, secret, setSecret}) {
  const settings = useRef(null)
  useEffect(() => {
    const outside = e => {
      if (settings.current?.open && !settings.current.contains(e.target)) settings.current.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  const attributes = ATTRIBUTES.map(([key, , name]) => ({key, name, ...attributeBreakdown(sheet, key, instances)}))
  const setBase = (key, value) =>
    change(d => {
      d.sheet_data.attributes[key] = {
        ...d.sheet_data.attributes[key],
        base: value,
        modifiers: d.sheet_data.attributes[key]?.modifiers ?? [],
      }
    })
  const setAdjustment = (key, value) =>
    change(d => moduleValue(d.sheet_data, 'attribute_adjustments', {[key]: value ?? 0}))
  const advantage = rollAdvantage(sheet)
  const stepAdvantage = delta =>
    change(d => {
      const next = Math.max(-ROLL_ADVANTAGE_LIMIT, Math.min(ROLL_ADVANTAGE_LIMIT, rollAdvantage(d.sheet_data) + delta))
      if (next) moduleValue(d.sheet_data, 'roll_advantage_v1', {value: next})
      else delete d.sheet_data.modules.roll_advantage_v1
    })
  const advantageText = advantage > 0 ? `+${advantage}` : advantage < 0 ? `−${-advantage}` : '0'
  return (
    <section className="sheet-section attributes-panel">
      <h2>Atributos</h2>
      <div className="attribute-wheel-shell">
        <div className="attribute-wheel" role="group" aria-label="Testes puros de atributos">
          <img src="/assets/sheet/attributes-wheel.webp" alt="" draggable="false" />
          {attributes.map(({key, name, effective}) => (
            <button
              type="button"
              key={key}
              className={`attribute-wheel-value attribute-wheel-${key}`}
              title={`Rolar teste puro de ${name}`}
              aria-label={`Rolar teste puro de ${name} (${effective ?? 'não definido'})`}
              aria-busy={rolling === key}
              disabled={!onRoll || effective == null}
              onClick={() => onRoll(key, name)}
            >
              {effective ?? '—'}
            </button>
          ))}
        </div>
        <div
          className={`attribute-advantage${advantage > 0 ? ' is-positive' : advantage < 0 ? ' is-negative' : ''}`}
          role="group"
          aria-label="Vantagens"
          title="Vantagens: soma ao atributo em toda rolagem (0 = normal)"
        >
          <span className="attribute-advantage-label">Vantagens</span>
          <div className="attribute-advantage-control">
            {editable && (
              <button
                type="button"
                aria-label="Diminuir vantagens"
                disabled={advantage <= -ROLL_ADVANTAGE_LIMIT}
                onClick={() => stepAdvantage(-1)}
              >
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            )}
            <output aria-live="polite" aria-label={`Vantagens ${advantageText}`}>
              {advantageText}
            </output>
            {editable && (
              <button
                type="button"
                aria-label="Aumentar vantagens"
                disabled={advantage >= ROLL_ADVANTAGE_LIMIT}
                onClick={() => stepAdvantage(1)}
              >
                <ChevronUp size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <details
          className="attribute-wheel-settings"
          ref={settings}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              settings.current.open = false
              settings.current.querySelector('summary')?.focus()
              e.stopPropagation()
            }
          }}
        >
          <summary
            aria-label={editable ? 'Editar atributos' : 'Ver detalhes dos atributos'}
            title={editable ? 'Editar atributos' : 'Ver detalhes dos atributos'}
          >
            <Settings2 size={16} aria-hidden="true" />
          </summary>
          <div className="attribute-wheel-editor">
            <strong>{editable ? 'Editar atributos' : 'Detalhes dos atributos'}</strong>
            {setSecret && (
              <label className="sheet-check">
                <input type="checkbox" checked={secret} onChange={event => setSecret(event.target.checked)} /> Testes
                puros ocultos
              </label>
            )}
            <p className="hint">
              A base armazenada pode incluir ganhos permanentes anteriores. A ficha não separa esses ganhos da base.
              Ajustes manuais e efeitos aplicados permanecem distintos.
            </p>
            {attributes.map(({key, name, base, adjustment, effective, applied}) => (
              <div className="attribute-wheel-row" key={key}>
                <strong>{name}</strong>
                {editable ? (
                  <div className="sheet-pair">
                    <NumberField label={`Base de ${name}`} value={base} step={1} onChange={v => setBase(key, v)} />
                    <NumberField
                      label={`Ajuste manual de ${name}`}
                      value={adjustment}
                      onChange={v => setAdjustment(key, v)}
                    />
                  </div>
                ) : (
                  <p>
                    Base: {base ?? '—'} · ajuste manual: {adjustment}
                  </p>
                )}
                <p>
                  Valor efetivo: <strong>{effective ?? '—'}</strong>
                </p>
                {applied.map((effect, i) => (
                  <p className="hint" key={`${effect.sourceId}:${effect.effectId}:${i}`}>
                    {effect.sourceName}: {effect.operation} {effect.value}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </details>
      </div>
    </section>
  )
}
