import {useState} from 'react'
import {Plus, Trash2} from 'lucide-react'
import {ATTRIBUTES} from '../../domain/rules/registry'
import {originData, originEffects} from '../../domain/rules/origin'
import {officialOriginId} from '../../domain/rules/official-origin.js'
import {TextField, SelectField, NumberField, moduleValue} from './Fields'
export default function OriginEditor({sheet, change}) {
  const o = originData(sheet),
    [error, setError] = useState('')
  if (officialOriginId(sheet))
    return (
      <div className="origin-editor">
        <p>
          <strong>{sheet.identity.origin.label}</strong>
        </p>
        <p>{o.description}</p>
        <p>{o.ability}</p>
        {o.paranormal_power_choice && (
          <p>
            <strong>Poder paranormal escolhido:</strong> {o.paranormal_power_choice}
          </p>
        )}
        <p className="hint">
          Perícias:{' '}
          {[o.skill_1, o.skill_2]
            .map(id => sheet.skills.find(skill => skill.id === id)?.name)
            .filter(Boolean)
            .join(' e ')}
          . Os bônus oficiais acompanham esta origem.
        </p>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() =>
            change(d => {
              d.sheet_data.identity.origin = {
                id: 'custom-origin',
                version: 'mesa-origin-v1',
                label: d.sheet_data.identity.origin.label,
              }
            })
          }
        >
          Criar origem personalizada a partir desta
        </button>
      </div>
    )
  const set = patch => change(d => moduleValue(d.sheet_data, 'origin_v1', patch))
  let effects = []
  try {
    effects = originEffects(sheet)
  } catch {}
  const saveEffects = next => {
    if (next.some(e => !Number.isFinite(e.value) || Math.abs(e.value) > 1000)) {
      setError('Informe um bônus numérico válido.')
      return
    }
    const json = JSON.stringify(next)
    if (json.length > 2000) {
      setError('Limite de configurações atingido. Reduza os textos.')
      return
    }
    setError('')
    set({effects: json})
  }
  return (
    <div className="origin-editor">
      <TextField
        label="Nome da origem / profissão"
        maxLength={120}
        value={sheet.identity.origin?.label ?? ''}
        onChange={v =>
          change(d => {
            d.sheet_data.identity.origin = {id: 'custom-origin', label: v, version: 'mesa-origin-v1'}
          })
        }
      />
      <TextField
        multiline
        label="Descrição da origem"
        maxLength={2000}
        value={o.description}
        onChange={v => set({description: v})}
      />
      <TextField
        multiline
        label="Habilidade da origem"
        maxLength={2000}
        value={o.ability}
        onChange={v => set({ability: v})}
      />
      <div className="sheet-pair">
        {[1, 2].map(n => (
          <SelectField
            key={n}
            label={`Perícia da origem ${n}`}
            value={o[`skill_${n}`]}
            onChange={v => set({[`skill_${n}`]: v})}
          >
            <option value="">Selecione</option>
            {sheet.skills.map(s => (
              <option key={s.id} value={s.id} disabled={o[`skill_${n === 1 ? 2 : 1}`] === s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
        ))}
      </div>
      <p className="hint">
        A origem concede treino +5 às duas perícias. Um treino maior é preservado; o bônus não acumula duas vezes.
      </p>
      <details>
        <summary>Configurações mecânicas</summary>
        <p className="hint">
          Bônus permanentes entram automaticamente. Com uma condição escrita, só entram ao ativá-la para aquela rolagem.
          Dano corpo a corpo aparece no painel de combate.
        </p>
        {error && <p role="alert">{error}</p>}
        {effects.map((effect, i) => {
          const update = patch => saveEffects(effects.map((e, j) => (i === j ? {...e, ...patch} : e)))
          return (
            <div className="origin-effect" key={effect.id}>
              <SelectField
                label={`Aplicação ${i + 1}`}
                value={effect.kind}
                onChange={kind =>
                  update({
                    kind,
                    target:
                      kind === 'skill' ? (sheet.skills[0]?.id ?? '') : kind === 'attribute_test' ? 'agility' : 'melee',
                  })
                }
              >
                <option value="skill">Perícia</option>
                <option value="attribute_test">Testes de atributo</option>
                <option value="melee_damage">Dano corpo a corpo</option>
              </SelectField>
              {effect.kind !== 'melee_damage' && (
                <SelectField label={`Alvo ${i + 1}`} value={effect.target} onChange={target => update({target})}>
                  {effect.kind === 'skill'
                    ? sheet.skills.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))
                    : ATTRIBUTES.map(([k, a]) => (
                        <option key={k} value={k}>
                          {a}
                        </option>
                      ))}
                </SelectField>
              )}
              <NumberField
                label={`Bônus / penalidade ${i + 1}`}
                min={-1000}
                max={1000}
                value={effect.value}
                onChange={value => update({value: value ?? 0})}
              />
              <TextField
                label={`Condição opcional ${i + 1}`}
                maxLength={120}
                value={effect.context}
                onChange={context => update({context})}
              />
              <button
                type="button"
                className="icon-action"
                aria-label={`Remover modificador ${i + 1}`}
                onClick={() => saveEffects(effects.filter((_, j) => i !== j))}
              >
                <Trash2 size={15} />
              </button>
            </div>
          )
        })}
        <button
          type="button"
          className="btn btn-outline"
          disabled={effects.length >= 10}
          onClick={() =>
            saveEffects([
              ...effects,
              {id: crypto.randomUUID(), kind: 'skill', target: sheet.skills[0]?.id ?? '', value: 0, context: ''},
            ])
          }
        >
          <Plus size={14} /> Adicionar modificador
        </button>
      </details>
    </div>
  )
}
