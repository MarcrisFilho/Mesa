import {useEffect, useState, useRef} from 'react'
import {useNavigate, useParams} from 'react-router-dom'
import Shell from '../components/Shell'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {blankCreation, checkCreation, copyCreation, diceText, parseDice, TYPES, ELEMENTS} from '../domain/creations'
import {creationRepository, CreationConflict} from '../lib/creation-repository'
import {TextField, NumberField, SelectField} from '../components/character/Fields'
import {ElementTag} from '../components/UI'
import EffectsEditor from '../components/creations/EffectsEditor'
import CreationImage from '../components/creations/CreationImage'
import CreationThumb from '../components/creations/CreationThumb'
import './CreationsPage.css'
import '../brand/screens/creations.css'
function DiceField({label, value, onChange, onInvalid}) {
  const [text, setText] = useState(diceText(value))
  const [error, setError] = useState('')
  useEffect(() => {
    setText(diceText(value))
  }, [value])
  return (
    <label>
      {label}
      <input
        value={text}
        onChange={e => {
          const next = e.target.value
          setText(next)
          try {
            onChange(parseDice(next))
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
const textFields = {
  weapon: [
    ['category', 'Categoria'],
    ['type', 'Tipo de arma'],
    ['damage_type', 'Tipo de dano'],
    ['range', 'Alcance'],
  ],
  ritual: [
    ['execution', 'Execução'],
    ['range', 'Alcance'],
    ['target', 'Alvo'],
    ['duration', 'Duração'],
    ['resistance', 'Resistência'],
  ],
  power: [
    ['type', 'Tipo'],
    ['activation', 'Ativação'],
    ['duration', 'Duração'],
  ],
  ability: [
    ['type', 'Tipo'],
    ['activation', 'Ativação'],
    ['duration', 'Duração'],
  ],
  curse: [['application', 'Aplicação']],
  equipment: [['category', 'Categoria']],
  item: [['category', 'Categoria']],
  modification: [],
}
function TypeFields({document, change, onInvalid}) {
  const m = document.mechanics,
    set = (key, value) =>
      change(d => {
        d.mechanics[key] = value
      }),
    prop = (key, value) =>
      change(d => {
        d.mechanics.properties = {...d.mechanics.properties, [key]: value}
      })
  const type = document.type,
    entity = ['npc', 'creature'].includes(type)
  return (
    <section className="creation-specific">
      <h2>Características</h2>
      {entity ? (
        <>
          <div className="creation-grid">
            {['agility', 'strength', 'intellect', 'presence', 'vigor'].map(k => (
              <NumberField
                key={k}
                label={k}
                value={m.attributes[k]?.base}
                onChange={base =>
                  change(d => {
                    d.mechanics.attributes[k] = {base, modifiers: []}
                  })
                }
              />
            ))}
          </div>
          <div className="creation-grid">
            <NumberField
              label="PV máximo"
              value={m.resources.pv?.max}
              onChange={max =>
                change(d => {
                  d.mechanics.resources.pv = {current: max, max}
                })
              }
            />
            <NumberField
              label="Defesa"
              value={m.combat.defense}
              onChange={v =>
                change(d => {
                  d.mechanics.combat.defense = v
                })
              }
            />
            <NumberField
              label="Deslocamento"
              value={m.combat.movement}
              onChange={v =>
                change(d => {
                  d.mechanics.combat.movement = v
                })
              }
            />
          </div>
          <details>
            <summary>Perícias, recursos e resistências</summary>
            {m.skills.map((skill, i) => (
              <div className="creation-grid" key={skill.id}>
                <TextField
                  label="Perícia"
                  value={skill.name}
                  onChange={name =>
                    change(d => {
                      d.mechanics.skills[i].name = name
                    })
                  }
                />
                <NumberField
                  label="Bônus"
                  value={skill.bonus}
                  onChange={bonus =>
                    change(d => {
                      d.mechanics.skills[i].bonus = bonus
                    })
                  }
                />
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    change(d => {
                      d.mechanics.skills.splice(i, 1)
                    })
                  }
                >
                  Remover
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                change(d => {
                  d.mechanics.skills.push({
                    id: `skill_${crypto.randomUUID().replaceAll('-', '')}`,
                    name: 'Nova perícia',
                    attribute: 'agility',
                    training: 'untrained',
                    bonus: 0,
                    penalty: 0,
                    modifiers: [],
                  })
                })
              }
            >
              Adicionar perícia
            </button>
            {Object.entries(m.combat.resistances ?? {}).map(([key, value]) => (
              <NumberField
                key={key}
                label={`Resistência ${key}`}
                value={value}
                onChange={v =>
                  change(d => {
                    d.mechanics.combat.resistances[key] = v
                  })
                }
              />
            ))}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                const key = window.prompt('Identificador da resistência (letras minúsculas)')
                if (key && /^[a-z][a-z0-9_:-]{0,79}$/.test(key))
                  change(d => {
                    ;(d.mechanics.combat.resistances ??= {})[key] = 0
                  })
              }}
            >
              Adicionar resistência
            </button>
          </details>
          <TextField
            multiline
            label="Observações públicas"
            value={m.identity.notes}
            onChange={v =>
              change(d => {
                d.mechanics.identity.notes = v
              })
            }
          />
          <TextField
            label="Tipo narrativo"
            value={m.modules.entity_v1?.type}
            onChange={v =>
              change(d => {
                d.mechanics.modules.entity_v1 = {type: v}
              })
            }
          />
          <details>
            <summary>Ataques e atributos adicionais</summary>
            <p className="hint">Ataques possuem nome e dados estruturados.</p>
            {m.combat.attacks?.map((attack, i) => (
              <div className="creation-grid" key={attack.id}>
                <TextField
                  label="Ataque"
                  value={attack.name}
                  onChange={v =>
                    change(d => {
                      d.mechanics.combat.attacks[i].name = v
                    })
                  }
                />
                <DiceField
                  label="Dano"
                  onInvalid={bad => onInvalid?.(attack.id, bad)}
                  value={attack.damage}
                  onChange={v =>
                    change(d => {
                      d.mechanics.combat.attacks[i].damage = v
                    })
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    change(d => {
                      d.mechanics.combat.attacks.splice(i, 1)
                    })
                  }
                >
                  Remover
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                change(d => {
                  ;(d.mechanics.combat.attacks ??= []).push({
                    id: `attack_${crypto.randomUUID().replaceAll('-', '')}`,
                    name: 'Novo ataque',
                    damage: [],
                  })
                })
              }
            >
              Adicionar ataque
            </button>
          </details>
        </>
      ) : (
        <>
          <div className="creation-grid">
            {(textFields[type] ?? []).map(([key, label]) => (
              <TextField key={key} label={label} value={m[key]} onChange={v => set(key, v)} />
            ))}
          </div>
          {type === 'weapon' && (
            <>
              <DiceField
                label="Dano (ex.: 2d10+3)"
                onInvalid={bad => onInvalid?.('weapon', bad)}
                value={m.damage}
                onChange={v => set('damage', v)}
              />
              <div className="creation-grid">
                <NumberField
                  label="Margem de crítico"
                  value={m.critical?.threshold}
                  onChange={v => set('critical', {...m.critical, threshold: v})}
                />
                <NumberField
                  label="Multiplicador"
                  value={m.critical?.multiplier}
                  onChange={v => set('critical', {...m.critical, multiplier: v})}
                />
              </div>
            </>
          )}
          {type === 'ritual' && (
            <>
              <NumberField label="Círculo" min={0} step={1} value={m.circle} onChange={v => set('circle', v)} />
              <NumberField label="Custo PE" min={0} value={m.costs?.pe} onChange={v => set('costs', {pe: v})} />
              <details>
                <summary>Variações</summary>
                {(m.variants ?? []).map((v, i) => (
                  <div key={v.id}>
                    <TextField
                      label="Descrição"
                      value={v.description}
                      onChange={value =>
                        change(d => {
                          d.mechanics.variants[i].description = value
                        })
                      }
                    />
                    <NumberField
                      label="Custo PE"
                      value={v.costs?.pe}
                      onChange={value =>
                        change(d => {
                          d.mechanics.variants[i].costs = {pe: value}
                        })
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    change(d => {
                      ;(d.mechanics.variants ??= []).push({
                        id: `variation_${crypto.randomUUID().replaceAll('-', '')}`,
                        description: '',
                        costs: {},
                        effects: [],
                      })
                    })
                  }
                >
                  Adicionar variação
                </button>
              </details>
            </>
          )}
          {['power', 'ability'].includes(type) && (
            <>
              <NumberField label="Custo PE" min={0} value={m.costs?.pe} onChange={v => set('costs', {pe: v})} />
              <TextField
                multiline
                label="Pré-requisitos"
                value={m.properties?.prerequisites_text}
                onChange={v => prop('prerequisites_text', v)}
              />
              <TextField
                multiline
                label="Limitações"
                value={m.limitations?.join('\n')}
                onChange={v => set('limitations', v.split('\n'))}
              />
            </>
          )}
          {['equipment', 'item'].includes(type) && (
            <div className="creation-grid">
              <SelectField
                label="Classificação para melhorias"
                value={m.properties?.equipment_type ?? (m.properties?.armor_type ? 'protecao' : '')}
                onChange={value =>
                  change(d => {
                    d.mechanics.properties = {
                      ...d.mechanics.properties,
                      equipment_type: value,
                      armor_type: value === 'protecao' ? 'light' : '',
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
            </div>
          )}
          {(type === 'weapon' || m.properties?.equipment_type === 'municao') && (
            <SelectField
              label="Família de munição"
              value={m.properties?.ammunition_type ?? ''}
              onChange={value => prop('ammunition_type', value)}
            >
              <option value="">Nenhuma</option>
              <option value="balas_curtas">Balas curtas</option>
              <option value="balas_longas">Balas longas</option>
              <option value="cartuchos">Cartuchos</option>
              <option value="flechas">Flechas</option>
              <option value="combustivel">Combustível</option>
              <option value="foguete">Foguetes</option>
            </SelectField>
          )}
          {['equipment', 'item'].includes(type) && (
            <>
              <NumberField label="Peso" min={0} value={m.weight} onChange={v => set('weight', v)} />
              {type === 'equipment' ? (
                <NumberField label="Espaços" min={0} value={m.slots} onChange={v => set('slots', v)} />
              ) : (
                <NumberField label="Usos" min={0} value={m.uses} onChange={v => set('uses', v)} />
              )}
            </>
          )}
          {['curse', 'modification'].includes(type) && (
            <TextField
              multiline
              label="Compatibilidade / restrições"
              value={m.properties?.compatibility}
              onChange={v => prop('compatibility', v)}
            />
          )}
          <details>
            <summary>Outras propriedades</summary>
            <TextField
              multiline
              label="Propriedades e observações"
              value={m.properties?.notes}
              onChange={v => prop('notes', v)}
            />
          </details>
        </>
      )}
    </section>
  )
}
export default function CreationsPage() {
  const {id} = useParams(),
    navigate = useNavigate(),
    lock = useRef(false),
    {user, account} = useAuth(),
    repo = creationRepository(supabase)
  const [rows, setRows] = useState([]),
    [campaigns, setCampaigns] = useState([]),
    [memberships, setMemberships] = useState([]),
    [shares, setShares] = useState([]),
    [secret, setSecret] = useState(null),
    [secretDraft, setSecretDraft] = useState(''),
    [shareTarget, setShareTarget] = useState(''),
    [row, setRow] = useState(null),
    [draft, setDraft] = useState(null),
    [selectedType, setSelectedType] = useState(''),
    [scope, setScope] = useState('personal'),
    [visibility, setVisibility] = useState('private'),
    [search, setSearch] = useState(''),
    [filter, setFilter] = useState(''),
    [scopeFilter, setScopeFilter] = useState('all'),
    [element, setElement] = useState(''),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [typesOpen, setTypesOpen] = useState(() => new URLSearchParams(window.location.search).has('nova')),
    [invalidDice, setInvalidDice] = useState({})
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    async function load() {
      try {
        if (!id) {
          const [all, c, s] = await Promise.all([
            repo.listSummaries(),
            supabase.from('campaigns').select('id,name,owner_id').eq('owner_id', user.id).order('name'),
            repo.shareSummaries(),
          ])
          if (c.error) throw c.error
          if (active) {
            setRows(all ?? [])
            setCampaigns(c.data ?? [])
            setShares(s ?? [])
            setRow(null)
            setDraft(null)
          }
          return
        }
        const found = await repo.load(id)
        if (!active) return
        let ownedCampaigns = [],
          joined = [],
          reserved = null
        if (found.campaign_id) {
          const owned = await supabase
            .from('campaigns')
            .select('id,name,owner_id')
            .eq('id', found.campaign_id)
            .eq('owner_id', user.id)
          if (owned.error) throw owned.error
          ownedCampaigns = owned.data ?? []
          if (ownedCampaigns.length && ['npc', 'creature'].includes(found.document.type)) {
            const secret = await supabase
              .from('entity_secrets')
              .select('id,notes,revision')
              .eq('creation_id', found.id)
              .maybeSingle()
            if (secret.error) throw secret.error
            reserved = secret.data
          }
        } else if (found.author_id === user.id) {
          const memberships = await supabase
            .from('campaign_members')
            .select('campaign_id,campaigns(id,name)')
            .eq('user_id', user.id)
          if (memberships.error) throw memberships.error
          joined = (memberships.data ?? []).filter(item => item.campaigns)
        }
        if (!active) return
        setCampaigns(ownedCampaigns)
        setMemberships(joined)
        setRow(found)
        setDraft(structuredClone(found.document))
        setScope(found.campaign_id ?? 'personal')
        setVisibility(found.visibility)
        setSecret(reserved)
        setSecretDraft(reserved?.notes ?? '')
      } catch (cause) {
        if (active) {
          setRow(null)
          setDraft(null)
          setError(cause.message)
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [id, user.id])
  useEffect(() => {
    const warn = e => {
      if (draft && JSON.stringify(draft) !== JSON.stringify(row?.document)) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft, row])
  const change = fn =>
    setDraft(old => {
      const next = structuredClone(old)
      fn(next)
      return next
    })
  async function run(fn) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function abandon() {
    return (
      !draft ||
      JSON.stringify(draft) === JSON.stringify(row?.document) ||
      window.confirm('Sair sem salvar as alterações desta Criação?')
    )
  }
  function begin(type) {
    setInvalidDice({})
    setTypesOpen(false)
    setRow(null)
    setDraft(blankCreation(type))
    setSelectedType(type)
    setScope('personal')
    setVisibility('private')
  }
  async function save() {
    await run(async () => {
      if (Object.values(invalidDice).some(Boolean)) throw new Error('Corrija a expressão de dados antes de salvar.')
      const checked = checkCreation(structuredClone(draft))
      const payload = {document: checked, visibility: scope === 'personal' ? 'private' : visibility}
      const result = row
        ? await repo.save(row, checked, payload.visibility)
        : await repo.create({...payload, ...(scope === 'personal' ? {} : {campaign_id: scope})})
      setRow(result)
      setDraft(structuredClone(result.document))
      setMessage('Salvo e confirmado pelo banco.')
      if (!row) navigate(`/criacoes/${result.id}`)
    })
  }
  async function duplicate() {
    await run(async () => {
      const created = await repo.create({
        document: copyCreation(row.document),
        ...(row.campaign_id ? {campaign_id: row.campaign_id} : {}),
        visibility: 'private',
      })
      navigate(`/criacoes/${created.id}`)
    })
  }
  async function remove() {
    const assets = await supabase.from('media_assets').select('id').eq('creation_id', row.id)
    if (assets.error) {
      setError(assets.error.message)
      return
    }
    if (assets.data?.length) {
      setError('Remova as imagens vinculadas antes de excluir a Criação, para evitar arquivos órfãos.')
      return
    }
    if (
      !window.confirm(
        'Excluir esta Criação? Instâncias existentes mantêm seu snapshot; pedidos e imagens vinculados podem perder a referência.'
      )
    )
      return
    await run(async () => {
      await repo.remove(row)
      navigate('/criacoes')
    })
  }
  async function offer() {
    if (!shareTarget) return
    await run(async () => {
      await repo.offer(row.id, shareTarget)
      setMessage('Pedido enviado e confirmado pelo banco.')
      setShares(await repo.shareSummaries())
    })
  }
  async function decide(item, status) {
    await run(async () => {
      await repo.decision(item, status)
      setShares(await repo.shareSummaries())
      setMessage(
        status === 'approved' ? 'Pedido aprovado. A incorporação da cópia é uma ação separada.' : 'Pedido rejeitado.'
      )
    })
  }
  async function incorporate(item) {
    await run(async () => {
      const created = await repo.incorporate(item.campaign_id, item.id)
      navigate(`/criacoes/${created.id}`)
    })
  }
  async function saveSecret() {
    await run(async () => {
      const payload = {notes: secretDraft}
      const query = secret
        ? supabase
            .from('entity_secrets')
            .update(payload)
            .eq('id', secret.id)
            .eq('revision', secret.revision)
            .select('*')
            .maybeSingle()
        : supabase
            .from('entity_secrets')
            .insert({creation_id: row.id, ...payload})
            .select('*')
            .single()
      const {data, error} = await query
      if (error) throw error
      if (!data) throw new CreationConflict()
      setSecret(data)
      setMessage('Segredo salvo no banco, separado do documento compartilhável.')
    })
  }
  const owned = row && (row.campaign_id ? campaigns.some(c => c.id === row.campaign_id) : row.author_id === user.id),
    visible = rows.filter(
      r =>
        (scopeFilter === 'all' || (scopeFilter === 'personal' ? !r.campaign_id : r.campaign_id === scopeFilter)) &&
        (!filter || r.type === filter) &&
        (!element || r.element === element) &&
        (!search || r.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
    ),
    master = ['master', 'admin'].includes(account?.role)
  return (
    <Shell mode={master ? 'mestre' : 'jogador'}>
      <div className="creations">
        <header className="creation-header">
          <div>
            <span className="eyebrow">BIBLIOTECA</span>
            <h1>Criações</h1>
          </div>
          <button
            className="btn btn-accent"
            onClick={() => {
              if (!abandon()) return
              setDraft(null)
              setSelectedType('')
              setTypesOpen(true)
              navigate('/criacoes?nova=1')
            }}
          >
            Nova Criação
          </button>
        </header>
        {error && (
          <p role="alert" className="notice notice-error">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="notice notice-success">
            {message}
          </p>
        )}
        {loading ? (
          <p>Carregando…</p>
        ) : draft ? (
          <>
            <div className="creation-editor-head">
              <button
                className="btn btn-outline"
                onClick={() => {
                  if (abandon()) navigate('/criacoes')
                }}
              >
                ← Biblioteca
              </button>
              <span>{row ? `Revisão ${row.revision}` : 'Nova Criação'}</span>
              <button className="btn btn-accent" disabled={busy || (!owned && Boolean(row))} onClick={save}>
                {busy ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
            <div
              className={row ? 'creation-workspace has-side' : 'creation-workspace'}
              data-tint={draft.element || undefined}
            >
              <fieldset className="creation-main" disabled={busy || (!owned && Boolean(row))}>
                <section className="creation-panel">
                  <h2>Identificação</h2>
                  <div className="creation-grid">
                    <TextField
                      label="Nome"
                      maxLength={120}
                      value={draft.name}
                      onChange={v =>
                        change(d => {
                          d.name = v
                        })
                      }
                    />
                    <SelectField label="Escopo" value={scope} disabled={Boolean(row)} onChange={setScope}>
                      <option value="personal">Pessoal</option>
                      {campaigns.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                  <TextField
                    multiline
                    label={draft.type === 'ritual' ? 'Efeito principal / descrição' : 'Descrição'}
                    value={draft.description}
                    onChange={v =>
                      change(d => {
                        d.description = v
                      })
                    }
                  />
                  <div className="creation-grid">
                    <SelectField
                      label="Elemento"
                      value={draft.element ?? ''}
                      onChange={v =>
                        change(d => {
                          if (v) d.element = v
                          else delete d.element
                        })
                      }
                    >
                      <option value="">Sem elemento</option>
                      {ELEMENTS.map(e => (
                        <option key={e} value={e}>
                          {e}
                        </option>
                      ))}
                    </SelectField>
                    <SelectField
                      label="Visibilidade"
                      value={visibility}
                      disabled={scope === 'personal'}
                      onChange={setVisibility}
                    >
                      <option value="private">Privada</option>
                      <option value="campaign">Participantes da campanha</option>
                    </SelectField>
                  </div>
                  <div className="creation-grid">
                    <TextField
                      label="Vínculo opcional (origem, classe, trilha ou outra Criação)"
                      value={draft.origin?.label ?? ''}
                      onChange={v =>
                        change(d => {
                          if (v)
                            d.origin = {
                              id: `custom:${v
                                .toLocaleLowerCase()
                                .normalize('NFD')
                                .replace(/[\u0300-\u036f]/g, '')
                                .replace(/[^a-z0-9]+/g, '_')
                                .slice(0, 70)}`,
                              label: v,
                              version: 'manual-1',
                            }
                          else delete d.origin
                        })
                      }
                    />
                  </div>
                  <span className="creation-elements-label">Elementos secundários</span>
                  <div className="creation-elements">
                    {ELEMENTS.map(e => (
                      <label key={e}>
                        <input
                          type="checkbox"
                          checked={draft.secondary_elements.includes(e)}
                          onChange={event =>
                            change(d => {
                              d.secondary_elements = event.target.checked
                                ? [...d.secondary_elements, e]
                                : d.secondary_elements.filter(x => x !== e)
                            })
                          }
                        />
                        {e}
                      </label>
                    ))}
                  </div>
                </section>
                <section className="creation-panel">
                  <h2>{TYPES[draft.type] ?? 'Detalhes'}</h2>
                  <TypeFields
                    document={draft}
                    change={change}
                    onInvalid={(key, bad) => setInvalidDice(v => ({...v, [key]: bad}))}
                  />
                </section>
                <section className="creation-panel">
                  <EffectsEditor document={draft} change={change} />
                </section>
              </fieldset>
              {row && (
                <aside className="creation-side">
                  <CreationImage client={supabase} row={row} editable={owned} />
                  {owned && row.campaign_id && ['npc', 'creature'].includes(row.document.type) && (
                    <section className="creation-secret">
                      <h2>Informações reservadas ao mestre</h2>
                      <p className="hint">Este texto fica em entity_secrets e não integra a Criação pública.</p>
                      <TextField
                        multiline
                        label="Segredo, comportamento, fraquezas e estratégia"
                        maxLength={20000}
                        value={secretDraft}
                        onChange={setSecretDraft}
                      />
                      <button className="btn btn-accent" disabled={busy} onClick={saveSecret}>
                        Salvar segredo
                      </button>
                    </section>
                  )}
                  {owned && !row.campaign_id && (
                    <section className="creation-share">
                      <h2>Oferecer a uma campanha</h2>
                      <select
                        aria-label="Campanha de destino"
                        value={shareTarget}
                        onChange={e => setShareTarget(e.target.value)}
                      >
                        <option value="">Selecione uma campanha</option>
                        {memberships.map(j => (
                          <option key={j.campaign_id} value={j.campaign_id}>
                            {j.campaigns.name}
                          </option>
                        ))}
                      </select>
                      <button className="btn btn-outline" disabled={busy || !shareTarget} onClick={offer}>
                        Enviar para aprovação
                      </button>
                    </section>
                  )}
                  {owned && (
                    <div className="creation-actions">
                      <button className="btn btn-outline" onClick={duplicate}>
                        Duplicar
                      </button>
                      <button className="btn btn-danger-outline" onClick={remove}>
                        Excluir
                      </button>
                    </div>
                  )}
                </aside>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="creation-filters">
              <select aria-label="Biblioteca" value={scopeFilter} onChange={e => setScopeFilter(e.target.value)}>
                <option value="all">Todas as bibliotecas</option>
                <option value="personal">Minha biblioteca</option>
                {campaigns.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="Buscar por nome"
                placeholder="Buscar por nome"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              <select aria-label="Filtrar tipo" value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="">Todos os tipos</option>
                {Object.entries(TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select aria-label="Filtrar elemento" value={element} onChange={e => setElement(e.target.value)}>
                <option value="">Todos os elementos</option>
                {ELEMENTS.map(e => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </select>
            </div>
            {typesOpen && (
              <div className="creation-types">
                {Object.entries(TYPES).map(([k, v]) => (
                  <button type="button" key={k} className="btn btn-outline" onClick={() => begin(k)}>
                    {v}
                  </button>
                ))}
              </div>
            )}
            {shares.length > 0 && (
              <section className="creation-share">
                <h2>Pedidos de compartilhamento</h2>
                {shares.map(item => (
                  <div className="creation-list-row" key={item.id}>
                    <strong>{item.name}</strong>
                    <span>{item.status}</span>
                    {item.status === 'pending' && campaigns.some(c => c.id === item.campaign_id) && (
                      <>
                        <button className="btn btn-outline" onClick={() => decide(item, 'approved')}>
                          Aprovar
                        </button>
                        <button className="btn btn-outline" onClick={() => decide(item, 'rejected')}>
                          Rejeitar
                        </button>
                      </>
                    )}
                    {item.status === 'approved' && campaigns.some(c => c.id === item.campaign_id) && (
                      <button className="btn btn-outline" onClick={() => incorporate(item)}>
                        Incorporar cópia
                      </button>
                    )}
                  </div>
                ))}
              </section>
            )}
            <div className="creation-list">
              {visible.map((r, index) => (
                <button
                  className="creation-list-row"
                  key={r.id}
                  data-tint={r.element || undefined}
                  data-type={r.type}
                  style={{'--deal-i': Math.min(index, 12)}}
                  onClick={() => navigate(`/criacoes/${r.id}`)}
                >
                  <span className="creation-row-title">
                    <CreationThumb client={supabase} id={r.id} name={r.name} campaignId={r.campaign_id} />
                    <strong>{r.name}</strong>
                  </span>
                  <span className="creation-row-type">{TYPES[r.type] ?? r.type}</span>
                  <span className="creation-row-element">
                    <ElementTag element={r.element} />
                  </span>
                  <small>{r.campaign_id ? 'Campanha' : 'Pessoal'}</small>
                </button>
              ))}
              {!visible.length && <p className="creation-empty">Nenhuma criação encontrada com esses filtros.</p>}
            </div>
          </>
        )}
      </div>
    </Shell>
  )
}
