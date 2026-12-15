import {useEffect, useRef, useState} from 'react'
import {Eye, SlidersHorizontal, Wand2} from 'lucide-react'
import {flushSync} from 'react-dom'
import {Link} from 'react-router-dom'
import ImageUploadEditor from '../ImageUploadEditor'
import PrivateImage from '../PrivateImage'
import {RollToast} from '../character/RollFeedback'
import {useAuth} from '../../context/AuthContext'
import {assetsById} from '../../lib/private-image-cache'
import {uploadCharacterToken, uploadPortrait} from '../../lib/portrait-storage'
import {beginRollTrace} from '../../lib/roll-latency.js'
import {
  CREATURE_ATTRIBUTES,
  CREATURE_RESISTANCES,
  CREATURE_TESTS,
  creatureDocument,
  creatureTestExpression,
  validateCreature,
} from '../../domain/rules/creature-sheet'
import {
  ATTRIBUTE_LABEL,
  buildCreature,
  creatureProfile,
  draftFromCreature,
} from '../../domain/rules/creature-profile.js'
import {createCharacterRepository} from '../../lib/character-repository.js'
import useSessionSheetWriter from '../character/useSessionSheetWriter.js'
import CreatureInstanceResources from './CreatureInstanceResources'
import MasterResource from '../tabletop/MasterResource.jsx'
import CreatureStatBlock from './CreatureStatBlock'
import CreatureWizard from './CreatureWizard'
import './creature-sheet.css'
import '../../brand/screens/creature.css'

// O rascunho leva o perfil (elementos, poderes...) junto; creature_v1 continua no contrato do banco.
const adaptRow = row => ({...creatureDocument(row), profile: creatureProfile(row)})
const numberValue = value => (value === '' ? null : Number(value))
const numberInput = (value, change, min = 0, disabled = false) => (
  <input
    type="number"
    min={min}
    max="1000000"
    disabled={disabled}
    className="form-control"
    value={value ?? ''}
    onChange={event => change(numberValue(event.target.value))}
  />
)
const textInput = (value, change) => (
  <input className="form-control" value={value ?? ''} onChange={event => change(event.target.value)} />
)

export default function CreatureSheet({
  row,
  client,
  editable,
  campaignId,
  embedded,
  encounterInstance,
  onSaveInstance,
  compactSection,
}) {
  const {user} = useAuth(),
    [tab, setTab] = useState('status'),
    [edit, setEdit] = useState(false),
    [wizard, setWizard] = useState(false)
  const [error, setError] = useState(''),
    [rollNotice, setRollNotice] = useState(null),
    [images, setImages] = useState({}),
    [tokenPreview, setTokenPreview] = useState(false)
  const rollSequence = useRef(0),
    table = 'campaign_characters'
  const [writer, view] = useSessionSheetWriter([table, row.id], {
    row,
    draft: adaptRow(row),
    adapt: adaptRow,
    delay: 650,
    prepare: (snapshot, prior) => {
      const {profile, ...creature} = snapshot
      validateCreature(creature)
      const source = prior.sheet_data ?? {},
        modules = source.modules ?? {}
      const {present, ...storedProfile} = profile ?? {}
      const sheet_data = {
        ...source,
        modules: {
          ...modules,
          creature_v1: creature,
          ...(present ? {creature_profile_v1: storedProfile} : {}),
          token_state_v1: {...modules.token_state_v1, normal_asset_id: creature.tokenId ?? null},
        },
      }
      return {name: creature.name.trim(), sheet_data}
    },
    save: (prior, payload) => createCharacterRepository(client).save(table, prior, payload),
  })
  const doc = view.draft
  useEffect(() => {
    if (compactSection) return
    let active = true
    const ids = [doc.portraitId, doc.tokenId].filter(Boolean)
    assetsById(client, user.id, ids)
      .then(found => {
        if (active) setImages(found)
      })
      .catch(cause => {
        if (active) setError(cause.message)
      })
    return () => {
      active = false
    }
  }, [client, user.id, doc.portraitId, doc.tokenId, Boolean(compactSection)])
  useEffect(() => {
    if (!tokenPreview) return
    const close = event => {
      if (event.key === 'Escape') setTokenPreview(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [tokenPreview])
  function change(updater) {
    writer.edit(updater)
    setError('')
  }
  async function upload(kind, prepared) {
    if (!editable) return
    try {
      const asset =
        kind === 'portrait'
          ? await uploadPortrait(client, {campaign_character_id: row.id}, prepared)
          : await uploadCharacterToken(client, {campaign_character_id: row.id}, prepared)
      setImages(old => ({...old, [asset.id]: asset}))
      change(next => {
        next[kind === 'portrait' ? 'portraitId' : 'tokenId'] = asset.id
      })
    } catch (cause) {
      setError(cause.message)
    }
  }
  function showRoll(event) {
    setRollNotice({...event, sequence: ++rollSequence.current, shownAt: Date.now()})
  }
  async function throwDice(label, request) {
    const commandId = crypto.randomUUID(),
      trace = beginRollTrace(commandId)
    flushSync(() => {
      setError('')
      showRoll({pending: true, name: label})
    })
    trace.visual()
    try {
      await writer.flush()
      trace.request()
      const {
        data,
        error: rpcError,
        response,
      } = await client.functions.invoke('dice-roll', {
        body: {
          command_id: commandId,
          campaign_id: campaignId,
          visibility: 'master',
          ...request,
          ...(request.campaign_character_id ? {expected_revision: Number(writer.base.revision)} : {}),
        },
      })
      trace.confirmed(response)
      if (rpcError) throw rpcError
      if (!data?.result) throw Error('Rolagem não confirmada. Consulte o histórico antes de tentar novamente.')
      flushSync(() => showRoll({roll: {...data, result: {...data.result, name: label}}}))
      trace.rendered()
    } catch (cause) {
      setError(cause.message)
      showRoll({error: cause.message})
    }
  }
  const update = (key, value) =>
    change(next => {
      next[key] = value
    })
  const updateTest = (name, key, value) =>
    change(next => {
      next.tests[name] = {dice: null, sides: 20, bonus: 0, modifier: 0, ...next.tests[name], [key]: value}
    })
  const updateList = (key, index, field, value) =>
    change(next => {
      next[key][index][field] = value
    })
  const append = (key, value) =>
    change(next => {
      next[key].push(value)
    })
  const remove = (key, index) =>
    change(next => {
      next[key].splice(index, 1)
    })
  const field = (label, value, onChange) => (
    <label>
      {label}
      {textInput(value, onChange)}
    </label>
  )
  const numeric = (label, value, onChange, min = 0, disabled = false) => (
    <label>
      {label}
      {numberInput(value, onChange, min, disabled)}
    </label>
  )
  const testFields = (name, test, onChange) => (
    <div className="creature-test" key={name}>
      <strong>{name}</strong>
      <div className="creature-test-fields">
        {numeric('Dados fixos', test?.dice ?? null, v => onChange('dice', v), 1, Boolean(test?.attribute))}
        {numeric('Faces', test?.sides ?? 20, v => onChange('sides', v), 2)}
        {numeric('Bônus', test?.bonus ?? 0, v => onChange('bonus', v), -1000000)}
        {numeric('Modificador', test?.modifier ?? 0, v => onChange('modifier', v), -1000000)}
        <label>
          Atributo dos dados
          <select
            className="form-select"
            value={test?.attribute ?? ''}
            onChange={event => onChange('attribute', event.target.value)}
          >
            <option value="">Dados fixos</option>
            {CREATURE_ATTRIBUTES.map(key => (
              <option key={key} value={key}>
                {key.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        {numeric('Dados extras', test?.extraDice ?? 0, v => onChange('extraDice', v), 0, !test?.attribute)}
      </div>
      <small>
        {(() => {
          try {
            return creatureTestExpression(test, doc.attributes) + ' · melhor dado'
          } catch {
            return 'Configure os dados para rolar'
          }
        })()}
      </small>
    </div>
  )
  const combatActions = (
    <>
      {doc.attacks.length ? (
        doc.attacks.map((attack, index) => (
          <div className="creature-entry" key={index}>
            <h2>{attack.name || 'Ataque'}</h2>
            <p>
              {attack.type || 'Tipo pendente'} · {attack.range || 'Alcance pendente'} · Crítico {attack.critical || '—'}
            </p>
            <div className="btn-row">
              <button
                className="btn btn-outline"
                onClick={() =>
                  throwDice(attack.name, {
                    type: 'attack',
                    campaign_character_id: row.id,
                    attack_id: attack.id ?? String(index),
                  })
                }
              >
                Rolar ataque
              </button>
              {attack.damage && (
                <button
                  className="btn btn-outline"
                  onClick={() => throwDice(`Dano de ${attack.name}`, {type: 'manual', expression: attack.damage})}
                >
                  Rolar dano
                </button>
              )}
            </div>
          </div>
        ))
      ) : (
        <p>Nenhum ataque configurado.</p>
      )}
      {doc.abilities.map((ability, index) => (
        <div className="creature-entry" key={index}>
          <h2>{ability.name}</h2>
          <p>{ability.description}</p>
        </div>
      ))}
    </>
  )
  if (compactSection)
    return (
      <div className="creature-sheet tt-master-creature">
        {(error || view.error) && (
          <p role="alert" className="notice notice-error">
            {view.error || error}
            {view.error && !view.conflict && (
              <button type="button" onClick={() => writer.retry()}>
                Tentar novamente
              </button>
            )}
          </p>
        )}
        {compactSection === 'combat' ? (
          combatActions
        ) : (
          <MasterResource
            resource="pv"
            label="PV"
            current={doc.hp.current}
            max={doc.hp.max}
            enabled={editable && !view.error}
            onDelta={delta =>
              change(next => {
                next.hp.current = Math.max(0, Number(next.hp.current) + delta)
              })
            }
          />
        )}
        <RollToast key={rollNotice?.sequence} notice={rollNotice} onDismiss={() => setRollNotice(null)} />
      </div>
    )
  const legacy = !row.sheet_data?.modules?.creature_v1
  const profile = doc.profile ?? creatureProfile(row)
  const displayName = encounterInstance?.name ?? doc.name
  const hpRatio =
    doc.hp.max > 0 && doc.hp.current != null ? Math.max(0, Math.min(1, doc.hp.current / doc.hp.max)) : null
  function roll(payload) {
    if (payload.type === 'attribute')
      throwDice(`${displayName} · Teste puro de ${ATTRIBUTE_LABEL[payload.key]}`, {
        type: 'attribute',
        campaign_character_id: row.id,
        attribute_id: payload.key,
        visibility: 'master',
      })
    else if (payload.type === 'skill')
      throwDice(payload.name, {type: 'skill', campaign_character_id: row.id, skill_id: payload.name})
    else if (payload.type === 'attack')
      throwDice(payload.attack.name, {
        type: 'attack',
        campaign_character_id: row.id,
        attack_id: payload.attack.id ?? String(payload.index),
      })
    else throwDice(payload.label, {type: 'manual', expression: payload.expression})
  }
  const tokenAsset = doc.tokenId ? images[doc.tokenId] : null,
    tokenScope = 'campaign:' + campaignId + ':npc:' + row.id
  // Token ao lado da ficha: mesmo upload/armazenamento do editor avançado (creature_v1.tokenId + token_state_v1).
  const tokenCard =
    editable || doc.tokenId ? (
      <section className="cs-token" key="token">
        {doc.tokenId && (
          <div className="cs-token-head">
            <button
              type="button"
              className="cs-token-preview"
              aria-label="Ver token ampliado"
              title="Ver token ampliado"
              onClick={() => setTokenPreview(true)}
            >
              <PrivateImage
                asset={tokenAsset}
                mediaScope={tokenScope}
                variant="token"
                alt={`Token de ${doc.name}`}
                fallback={<span>…</span>}
              />
            </button>
            <div>
              <h2>Token</h2>
              <button type="button" className="cs-token-view" onClick={() => setTokenPreview(true)}>
                <Eye size={13} /> Ver ampliado
              </button>
            </div>
          </div>
        )}
        {editable && (
          <ImageUploadEditor
            profile="token"
            label={doc.tokenId ? 'Trocar token' : 'Adicionar token'}
            onConfirm={prepared => upload('token', prepared)}
          />
        )}
      </section>
    ) : null
  if (wizard)
    return (
      <div className="creature-sheet">
        <CreatureWizard
          mode="edit"
          initial={draftFromCreature(doc, profile)}
          onCancel={() => setWizard(false)}
          onSubmit={draft => {
            const built = buildCreature(draft, doc)
            change(next => {
              Object.assign(next, built.creature)
              next.profile = {...built.profile, present: true}
            })
            setWizard(false)
          }}
        />
      </div>
    )
  return (
    <div className="creature-sheet">
      {!embedded && (
        <Link className="back-link" to={`/campanhas/${campaignId}?aba=criaturas`}>
          ← Voltar às criaturas
        </Link>
      )}
      <header className="creature-heading">
        <div>
          <span className="eyebrow">{encounterInstance ? 'AMEAÇA · COMBATE' : 'AMEAÇA · CAMPANHA'}</span>
          <h1>{displayName}</h1>
        </div>
        {editable && (
          <div className="cs-heading-actions">
            {!edit && (
              <button type="button" className="btn btn-accent" onClick={() => setWizard(true)}>
                <Wand2 size={15} /> Editar no assistente
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setEdit(value => !value)}>
              <SlidersHorizontal size={15} /> {edit ? 'Fechar editor' : 'Editor avançado'}
            </button>
          </div>
        )}
      </header>
      {(error || view.error) && (
        <p className="notice notice-error" role="alert">
          {view.error || error}
          {view.error && !view.conflict && (
            <button type="button" className="btn btn-outline" onClick={() => writer.retry()}>
              Tentar novamente
            </button>
          )}
        </p>
      )}
      {legacy && (
        <p className="notice">
          Ficha anterior preservada. Use “Editar no assistente” para configurar a ameaça; nenhum valor foi preenchido
          automaticamente.
        </p>
      )}
      {!edit && (
        <div className="cs-layout" data-tint={profile.primaryElement || undefined}>
          <aside className="cs-side">
            <div className="cs-portrait">
              <PrivateImage
                asset={images[doc.portraitId]}
                mediaScope={'campaign:' + campaignId + ':npc:' + row.id}
                variant="portrait"
                alt={`Retrato de ${doc.name}`}
                fallback={<span>Sem retrato</span>}
              />
            </div>
            {editable && (
              <ImageUploadEditor
                profile="portrait"
                label="Trocar retrato"
                onConfirm={prepared => upload('portrait', prepared)}
              />
            )}
            {encounterInstance ? (
              <CreatureInstanceResources instance={encounterInstance} onSave={onSaveInstance} />
            ) : (
              <div className="cs-hp">
                <div className="cs-hp-head">
                  <span>Vida</span>
                  <strong>
                    {doc.hp.current ?? '—'} <small>/ {doc.hp.max ?? '—'}</small>
                  </strong>
                </div>
                {hpRatio != null && (
                  <div className="cs-hp-bar" aria-hidden="true">
                    <i style={{width: `${hpRatio * 100}%`}} />
                  </div>
                )}
                {editable && (
                  <div className="cs-hp-buttons">
                    {[-10, -5, -1, 1, 5, 10].map(delta => (
                      <button
                        type="button"
                        key={delta}
                        aria-label={`${delta > 0 ? 'Curar' : 'Causar'} ${Math.abs(delta)} de dano`}
                        onClick={() =>
                          change(next => {
                            const value = Math.max(0, (Number(next.hp.current) || 0) + delta)
                            next.hp.current = next.hp.max != null ? Math.min(next.hp.max, value) : value
                          })
                        }
                      >
                        {delta > 0 ? '+' : ''}
                        {delta}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {[
              ['Aparência', doc.appearance],
              ['Token', null],
              ['Comportamento', doc.behavior],
              ['História', doc.history],
            ].map(([label, value]) =>
              label === 'Token' ? (
                tokenCard
              ) : value?.trim() ? (
                <section className="cs-note" key={label}>
                  <h2>{label}</h2>
                  <p>{value}</p>
                </section>
              ) : null
            )}
          </aside>
          <CreatureStatBlock
            doc={doc}
            profile={profile}
            onRoll={roll}
            rolling={Boolean(rollNotice?.pending)}
            title={encounterInstance ? 'Ameaça em combate' : 'Registro de ameaça'}
          />
        </div>
      )}
      {edit && (
        <nav className="creature-tabs" aria-label="Seções da ameaça">
          {[
            ['status', 'Status'],
            ['combat', 'Combate'],
            ['description', 'Descrição'],
          ].map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              className={tab === key ? 'active' : ''}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      <RollToast
        key={rollNotice?.sequence}
        notice={rollNotice}
        onDismiss={() => setRollNotice(current => (current?.sequence === rollNotice?.sequence ? null : current))}
      />
      {tokenPreview && doc.tokenId && (
        <div
          className="token-preview-backdrop cs-token-backdrop"
          role="presentation"
          onClick={() => setTokenPreview(false)}
        >
          <div
            className="token-preview-dialog cs-token-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Prévia do token"
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              className="icon-action"
              aria-label="Fechar prévia"
              onClick={() => setTokenPreview(false)}
            >
              ×
            </button>
            <PrivateImage
              asset={tokenAsset}
              mediaScope={tokenScope}
              alt={`Token de ${doc.name}`}
              fallback={<span>Imagem indisponível</span>}
            />
          </div>
        </div>
      )}
      {edit && (
        <fieldset disabled={!editable} className="creature-editor">
          {tab === 'status' && (
            <>
              <div className="creature-form-grid">
                {field('Nome', doc.name, v => update('name', v))}
                {field('Tipo', doc.type, v => update('type', v))}
                {field('Tamanho', doc.size, v => update('size', v))}
                {numeric('VD', doc.vd, v => update('vd', v))}
                {field('Elementos', doc.elements, v => update('elements', v))}
                {numeric('PV atual', doc.hp.current, v =>
                  change(next => {
                    next.hp.current = v
                  })
                )}
                {numeric('PV máximo', doc.hp.max, v =>
                  change(next => {
                    next.hp.max = v
                  })
                )}
              </div>
              <h2>Atributos</h2>
              <div className="creature-form-grid">
                {CREATURE_ATTRIBUTES.map(key => (
                  <div key={key}>
                    {numeric(key.toUpperCase(), doc.attributes[key], v =>
                      change(next => {
                        next.attributes[key] = v
                      })
                    )}
                  </div>
                ))}
              </div>
              <div className="creature-form-grid">
                {numeric('Defesa', doc.defense, v => update('defense', v))}
                {numeric('Deslocamento principal (m)', doc.movement, v => update('movement', v))}
                {field('Sentidos', doc.senses, v => update('senses', v))}
              </div>
              <h2>Deslocamentos alternativos</h2>
              {doc.alternativeMovement.map((item, index) => (
                <div className="creature-form-grid" key={index}>
                  {field('Tipo', item.type, v => updateList('alternativeMovement', index, 'type', v))}
                  {numeric('Metros', item.meters, v => updateList('alternativeMovement', index, 'meters', v))}
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => remove('alternativeMovement', index)}
                  >
                    Remover
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => append('alternativeMovement', {type: '', meters: null})}
              >
                Adicionar deslocamento
              </button>
              <h2>Testes</h2>
              {CREATURE_TESTS.map(name =>
                testFields(name, doc.tests[name], (key, value) => updateTest(name, key, value))
              )}
              <h2>Perícias adicionais</h2>
              {doc.extraSkills.map((item, index) => (
                <div key={index} className="creature-entry">
                  {field('Perícia', item.name, v => updateList('extraSkills', index, 'name', v))}
                  {testFields(item.name || 'Perícia', item, (key, value) =>
                    updateList('extraSkills', index, key, value)
                  )}
                  <button type="button" className="btn btn-outline" onClick={() => remove('extraSkills', index)}>
                    Remover
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  append('extraSkills', {name: '', dice: null, sides: 20, bonus: 0, modifier: 0, attribute: ''})
                }
              >
                Adicionar perícia
              </button>
              <h2>Resistências</h2>
              <div className="creature-form-grid">
                {CREATURE_RESISTANCES.map(key =>
                  numeric(
                    key,
                    doc.resistances[key] ?? null,
                    v =>
                      change(next => {
                        next.resistances[key] = v
                      }),
                    -1000000
                  )
                )}
              </div>
              {field('Imunidades', doc.immunities, v => update('immunities', v))}
              {field('Vulnerabilidades', doc.vulnerabilities, v => update('vulnerabilities', v))}
              <h2>Token</h2>
              <PrivateImage
                asset={images[doc.tokenId]}
                mediaScope={'campaign:' + campaignId + ':npc:' + row.id}
                variant="token"
                alt="Token da criatura"
                fallback={<span>Sem token</span>}
              />
              <ImageUploadEditor
                profile="token"
                label="Enviar token"
                onConfirm={prepared => upload('token', prepared)}
              />
            </>
          )}
          {tab === 'combat' && (
            <>
              <h2>Ataques</h2>
              {doc.attacks.map((attack, index) => (
                <div className="creature-entry" key={attack.id ?? index}>
                  <div className="creature-form-grid">
                    {field('Nome', attack.name, v => updateList('attacks', index, 'name', v))}
                    {field('Tipo', attack.type, v => updateList('attacks', index, 'type', v))}
                    {field('Alcance', attack.range, v => updateList('attacks', index, 'range', v))}
                    {field('Dano (ex.: 2d6+3)', attack.damage, v => updateList('attacks', index, 'damage', v))}
                    {field('Crítico', attack.critical, v => updateList('attacks', index, 'critical', v))}
                  </div>
                  {testFields('Dados do ataque', attack, (key, value) => updateList('attacks', index, key, value))}
                  <button type="button" className="btn btn-outline" onClick={() => remove('attacks', index)}>
                    Remover ataque
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  append('attacks', {
                    id: crypto.randomUUID(),
                    name: '',
                    type: '',
                    range: '',
                    dice: null,
                    sides: 20,
                    bonus: 0,
                    modifier: 0,
                    attribute: '',
                    extraDice: 0,
                    damage: '',
                    critical: '',
                  })
                }
              >
                Adicionar ataque
              </button>
              <h2>Habilidades especiais</h2>
              {doc.abilities.map((ability, index) => (
                <div className="creature-entry" key={index}>
                  {field('Nome', ability.name, v => updateList('abilities', index, 'name', v))}
                  <label>
                    Descrição
                    <textarea
                      className="form-control"
                      value={ability.description ?? ''}
                      onChange={event => updateList('abilities', index, 'description', event.target.value)}
                    />
                  </label>
                  <button type="button" className="btn btn-outline" onClick={() => remove('abilities', index)}>
                    Remover habilidade
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => append('abilities', {name: '', description: ''})}
              >
                Adicionar habilidade
              </button>
            </>
          )}
          {tab === 'description' &&
            [
              ['appearance', 'Aparência'],
              ['behavior', 'Comportamento'],
              ['history', 'História'],
            ].map(([key, label]) => (
              <label key={key}>
                {label}
                <textarea
                  className="form-control"
                  rows={5}
                  value={doc[key] ?? ''}
                  onChange={event => update(key, event.target.value)}
                />
              </label>
            ))}
        </fieldset>
      )}
    </div>
  )
}
