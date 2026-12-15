import {useEffect, useState, useRef} from 'react'
import {
  Award,
  FlaskConical,
  Ghost,
  Package,
  Shield,
  Skull,
  Sparkles,
  Sword,
  UserRound,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import {useNavigate, useParams} from 'react-router-dom'
import Shell from '../components/Shell'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {
  checkCreation,
  copyCreation,
  ELEMENT_LABELS,
  diceText,
  ELEMENTS,
  homebrewSummary,
  ritualRolls,
  starterCreation,
  tidyRitualRolls,
  TYPE_GROUPS,
  TYPES,
} from '../domain/creations'
import {cacheKey, cacheScope, currentQueryIdentity, queryClient} from '../lib/query-cache'
import HomebrewFields, {DiceField} from '../components/creations/HomebrewFields'
import {creationRepository, CreationConflict} from '../lib/creation-repository'
import {TextField, NumberField, SelectField} from '../components/character/Fields'
import {ElementTag} from '../components/UI'
import EffectsEditor from '../components/creations/EffectsEditor'
import CreationImage from '../components/creations/CreationImage'
import CreationThumb from '../components/creations/CreationThumb'
import HomebrewImport from '../components/creations/HomebrewImport'
import './CreationsPage.css'
import '../brand/screens/creations.css'
const TYPE_ICONS = {
  ritual: Sparkles,
  ability: Award,
  power: Zap,
  weapon: Sword,
  equipment: Shield,
  item: Package,
  modification: Wrench,
  curse: Skull,
  npc: UserRound,
  creature: Ghost,
}
function TypeIcon({type, size = 20}) {
  const Icon = TYPE_ICONS[type] ?? FlaskConical
  return <Icon size={size} aria-hidden="true" />
}
const NAME_HINT = {
  ritual: 'Ex.: Lâmina de Sangue',
  ability: 'Ex.: Reflexos Treinados',
  power: 'Ex.: Visão do Oculto',
  weapon: 'Ex.: Machadinha Ritualística',
  equipment: 'Ex.: Colete Reforçado',
  item: 'Ex.: Kit de Primeiros Socorros',
  modification: 'Ex.: Mira Laser',
  curse: 'Ex.: Sedenta',
  npc: 'Nome do personagem',
  creature: 'Nome da criatura',
}
const DESCRIPTION_HINT = {
  ritual: 'O que o ritual faz na versão básica.',
  ability: 'O que a habilidade faz e quando vale.',
  power: 'O que o poder faz e quando vale.',
  curse: 'O que a maldição faz com o item e com quem usa.',
  modification: 'O que a modificação muda no item.',
}
const SHARE_STATUS = {pending: 'Aguardando', approved: 'Aprovado', rejected: 'Rejeitado'}

// Prévia em papel de como a criação aparece na ficha, atualizada ao digitar.
function HomebrewPreview({document}) {
  const summary = homebrewSummary(document)
  return (
    <div className="homebrew-preview" aria-label="Prévia na ficha">
      <div className="homebrew-preview-paper">
        <span className="dc-clip" aria-hidden="true" />
        <div className="homebrew-preview-head">
          <span>Prévia na ficha</span>
          <span>{TYPES[document.type]}</span>
        </div>
        <strong className={document.name ? '' : 'is-blank'}>{document.name || 'Sem nome'}</strong>
        {document.element && <span className="homebrew-preview-element">{ELEMENT_LABELS[document.element]}</span>}
        {summary && <p className="homebrew-preview-summary">{summary}</p>}
        <p className={document.description ? 'homebrew-preview-text' : 'homebrew-preview-text is-blank'}>
          {document.description || 'A descrição aparece aqui.'}
        </p>
        {(document.mechanics?.variants ?? []).map(
          variant =>
            (variant.description || ritualRolls(variant.effects).length > 0) && (
              <p className="homebrew-preview-variant" key={variant.id}>
                {variant.id === 'discente' ? 'Discente: ' : variant.id === 'verdadeiro' ? 'Verdadeiro: ' : ''}
                {variant.description}
                {Number.isFinite(variant.costs?.pe) ? ` (+${variant.costs.pe} PE)` : ''}
                {ritualRolls(variant.effects).length > 0 &&
                  ` · ${ritualRolls(variant.effects)
                    .map(effect => diceText([effect.dice]))
                    .join(' / ')}`}
              </p>
            )
        )}
      </div>
    </div>
  )
}
function TypeFields({document, change, onInvalid}) {
  const m = document.mechanics
  const type = document.type,
    entity = ['npc', 'creature'].includes(type)
  if (!entity) return <HomebrewFields document={document} change={change} onInvalid={onInvalid} />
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
      ) : null}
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
    [importScope, setImportScope] = useState(() => new URLSearchParams(window.location.search).get('importar')),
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
            const wanted = new URLSearchParams(window.location.search).get('tipo')
            if (wanted && TYPES[wanted]) begin(wanted)
            else {
              setRow(null)
              setDraft(null)
            }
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
  // A aba Homebrew das fichas guarda a lista por 30 s; depois de salvar,
  // a próxima abertura busca de novo.
  function forgetHomebrewCache() {
    queryClient.removeQueries({queryKey: cacheKey.models(currentQueryIdentity(), 'homebrew'), exact: true})
  }
  function abandon() {
    return (
      !draft ||
      JSON.stringify(draft) === JSON.stringify(row?.document) ||
      window.confirm('Sair sem salvar as alterações desta criação?')
    )
  }
  function begin(type) {
    setInvalidDice({})
    setTypesOpen(false)
    setRow(null)
    setDraft(starterCreation(type))
    setSelectedType(type)
    setScope('personal')
    setVisibility('private')
  }
  async function save() {
    await run(async () => {
      if (Object.values(invalidDice).some(Boolean)) throw new Error('Corrija a expressão de dados antes de salvar.')
      const checked = checkCreation(tidyRitualRolls(structuredClone(draft)))
      const payload = {document: checked, visibility: scope === 'personal' ? 'private' : visibility}
      const result = row
        ? await repo.save(row, checked, payload.visibility)
        : await repo.create({...payload, ...(scope === 'personal' ? {} : {campaign_id: scope})})
      setRow(result)
      setDraft(structuredClone(result.document))
      forgetHomebrewCache()
      setMessage('Salvo. Já aparece na aba Homebrew das fichas.')
      if (!row) navigate(`/homebrew/${result.id}`)
    })
  }
  async function importMany({documents, scope: target, visibility: seen}) {
    const created = await repo.createMany(
      documents.map(document => ({
        document,
        visibility: seen,
        ...(target === 'personal' ? {} : {campaign_id: target}),
      }))
    )
    forgetHomebrewCache()
    if (target !== 'personal')
      queryClient.removeQueries({
        queryKey: cacheKey.campaignPart(cacheScope(user, account), target, 'creation-cards'),
        exact: true,
      })
    setRows(old => [...(created ?? []), ...old])
    setImportScope(null)
    setScopeFilter(target === 'personal' ? 'personal' : target)
    navigate('/homebrew', {replace: true})
    setMessage(
      `${created?.length ?? documents.length} criaç${documents.length === 1 ? 'ão importada' : 'ões importadas'}. Já aparecem na aba Homebrew das fichas.`
    )
  }
  async function duplicate() {
    await run(async () => {
      const created = await repo.create({
        document: copyCreation(row.document),
        ...(row.campaign_id ? {campaign_id: row.campaign_id} : {}),
        visibility: 'private',
      })
      navigate(`/homebrew/${created.id}`)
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
      forgetHomebrewCache()
      navigate('/homebrew')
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
      navigate(`/homebrew/${created.id}`)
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
  const typeOf = draft?.type ?? selectedType
  return (
    <Shell mode={master ? 'mestre' : 'jogador'}>
      <div className="creations homebrew">
        <header className="creation-header">
          <div>
            <span className="eyebrow">SUAS CRIAÇÕES</span>
            <h1>Homebrew</h1>
          </div>
          <div className="creation-header-actions">
            <button
              className="btn btn-outline"
              onClick={() => {
                if (!abandon()) return
                setDraft(null)
                setSelectedType('')
                setTypesOpen(false)
                setMessage('')
                setImportScope('personal')
                navigate('/homebrew?importar=personal')
              }}
            >
              Importar JSON
            </button>
            <button
              className="btn btn-accent"
              onClick={() => {
                if (!abandon()) return
                setDraft(null)
                setSelectedType('')
                setImportScope(null)
                setTypesOpen(true)
                navigate('/homebrew?nova=1')
              }}
            >
              Nova criação
            </button>
          </div>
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
                  if (abandon()) navigate('/homebrew')
                }}
              >
                ← Homebrew
              </button>
              <span>
                {TYPES[typeOf]} · {row ? `revisão ${row.revision}` : 'nova'}
              </span>
              <button className="btn btn-accent" disabled={busy || (!owned && Boolean(row))} onClick={save}>
                {busy ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
            <div className="creation-workspace has-side" data-tint={draft.element || undefined}>
              <fieldset className="creation-main" disabled={busy || (!owned && Boolean(row))}>
                <section className="creation-panel homebrew-identity">
                  <h2>
                    <TypeIcon type={draft.type} size={18} /> {TYPES[draft.type] ?? 'Criação'}
                  </h2>
                  <TextField
                    label="Nome"
                    maxLength={120}
                    placeholder={NAME_HINT[draft.type] ?? 'Dê um nome'}
                    value={draft.name}
                    onChange={v =>
                      change(d => {
                        d.name = v
                      })
                    }
                  />
                  {!['npc', 'creature'].includes(draft.type) && (
                    <>
                      <span className="creation-elements-label">Elemento</span>
                      <div className="homebrew-elements" role="radiogroup" aria-label="Elemento">
                        {['', ...ELEMENTS].map(e => (
                          <button
                            type="button"
                            key={e || 'none'}
                            role="radio"
                            aria-checked={(draft.element ?? '') === e}
                            data-tint={e || undefined}
                            onClick={() =>
                              change(d => {
                                if (e) d.element = e
                                else delete d.element
                              })
                            }
                          >
                            {e ? ELEMENT_LABELS[e] : 'Nenhum'}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <TextField
                    multiline
                    rows={5}
                    label={draft.type === 'ritual' ? 'Efeito' : 'Descrição'}
                    placeholder={DESCRIPTION_HINT[draft.type] ?? 'O que faz, como funciona, quando usar.'}
                    value={draft.description}
                    onChange={v =>
                      change(d => {
                        d.description = v
                      })
                    }
                  />
                </section>
                <section className="creation-panel">
                  <h2>Regras</h2>
                  <TypeFields
                    document={draft}
                    change={change}
                    onInvalid={(key, bad) => setInvalidDice(v => ({...v, [key]: bad}))}
                  />
                </section>
                <section className="creation-panel">
                  <details className="homebrew-advanced">
                    <summary>Mais opções · onde guardar, vínculos e efeitos automáticos</summary>
                    <div className="creation-grid">
                      <SelectField label="Guardar em" value={scope} disabled={Boolean(row)} onChange={setScope}>
                        <option value="personal">Minha biblioteca pessoal</option>
                        {campaigns.map(c => (
                          <option key={c.id} value={c.id}>
                            Campanha: {c.name}
                          </option>
                        ))}
                      </SelectField>
                      <SelectField
                        label="Quem vê"
                        value={visibility}
                        disabled={scope === 'personal'}
                        onChange={setVisibility}
                      >
                        <option value="private">Só eu (e o mestre)</option>
                        <option value="campaign">Todos da campanha</option>
                      </SelectField>
                      <TextField
                        label="Vínculo opcional (origem, classe, trilha…)"
                        value={draft.origin?.label ?? ''}
                        onChange={v =>
                          change(d => {
                            if (v)
                              d.origin = {
                                id: `custom:${v
                                  .toLocaleLowerCase()
                                  .normalize('NFD')
                                  .replace(/[̀-ͯ]/g, '')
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
                    <p className="hint">
                      Na biblioteca pessoal, a criação vale em qualquer ficha sua, de qualquer campanha.
                    </p>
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
                          {ELEMENT_LABELS[e]}
                        </label>
                      ))}
                    </div>
                    <EffectsEditor document={draft} change={change} />
                  </details>
                </section>
              </fieldset>
              <aside className="creation-side">
                <HomebrewPreview document={draft} />
                {row && <CreationImage client={supabase} row={row} editable={owned} />}
                {row && owned && row.campaign_id && ['npc', 'creature'].includes(row.document.type) && (
                  <section className="creation-secret">
                    <h2>Informações reservadas ao mestre</h2>
                    <p className="hint">Este texto fica separado e não aparece para quem recebe a criação.</p>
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
                {row && owned && !row.campaign_id && memberships.length > 0 && (
                  <section className="creation-share">
                    <h2>Oferecer a uma campanha</h2>
                    <p className="hint">Opcional: não é preciso para usar nas suas fichas.</p>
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
                {row && owned && (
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
            </div>
          </>
        ) : (
          <>
            {importScope && (
              <HomebrewImport
                key={importScope}
                campaigns={campaigns}
                rows={rows}
                initialScope={importScope}
                onImport={importMany}
                onClose={() => {
                  setImportScope(null)
                  navigate('/homebrew')
                }}
              />
            )}
            {typesOpen && (
              <section className="homebrew-picker" aria-label="Escolha o que criar">
                <header>
                  <h2>O que você quer criar?</h2>
                  <button
                    type="button"
                    className="icon-action"
                    aria-label="Fechar"
                    onClick={() => {
                      setTypesOpen(false)
                      navigate('/homebrew')
                    }}
                  >
                    <X size={18} />
                  </button>
                </header>
                {TYPE_GROUPS.map(group => (
                  <div className="homebrew-picker-group" key={group.title}>
                    <h3>{group.title}</h3>
                    <div className="homebrew-picker-cards">
                      {group.types.map(([type, hint], index) => (
                        <button
                          type="button"
                          key={type}
                          className="homebrew-type-card"
                          style={{'--deal-i': index}}
                          onClick={() => begin(type)}
                        >
                          <TypeIcon type={type} size={22} />
                          <strong>{TYPES[type]}</strong>
                          <span>{hint}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
            <div className="creation-filters">
              <select aria-label="Biblioteca" value={scopeFilter} onChange={e => setScopeFilter(e.target.value)}>
                <option value="all">Tudo que vejo</option>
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
                    {ELEMENT_LABELS[e]}
                  </option>
                ))}
              </select>
            </div>
            {shares.length > 0 && (
              <section className="creation-share">
                <h2>Pedidos de compartilhamento</h2>
                {shares.map(item => (
                  <div className="creation-list-row" key={item.id}>
                    <strong>{item.name}</strong>
                    <span>{SHARE_STATUS[item.status] ?? item.status}</span>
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
                  onClick={() => navigate(`/homebrew/${r.id}`)}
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
              {!visible.length &&
                (rows.length ? (
                  <p className="creation-empty">Nenhuma criação encontrada com esses filtros.</p>
                ) : (
                  <div className="creation-empty">
                    <FlaskConical size={28} aria-hidden="true" />
                    <p>Seu Homebrew está vazio. Crie um ritual, item ou habilidade e use em qualquer ficha.</p>
                    {!typesOpen && (
                      <button className="btn btn-accent" onClick={() => setTypesOpen(true)}>
                        Nova criação
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </>
        )}
      </div>
    </Shell>
  )
}
