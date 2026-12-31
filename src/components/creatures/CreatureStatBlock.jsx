import {Dices, Footprints, Heart, Shield, Sparkles, Swords, Eye, Skull} from 'lucide-react'
import {CREATURE_TESTS, creatureTestExpression} from '../../domain/rules/creature-sheet.js'
import {ATTRIBUTE_LABEL, DAMAGE_LABEL, ELEMENT_LABEL} from '../../domain/rules/creature-profile.js'
import './creature-statblock.css'

const ORDER = ['agi', 'for', 'int', 'pre', 'vig']
// "3d20+0" aparece como "3d20" na ficha.
const tidy = expression => expression.replace(/\+0$/, '')
const safeExpression = (test, attributes) => {
  try {
    return tidy(creatureTestExpression(test, attributes))
  } catch {
    return null
  }
}

function ElementBadge({element, secondary = false}) {
  if (!element) return null
  return (
    <span className={`csb-element${secondary ? ' is-secondary' : ''}`} data-element={element}>
      {secondary ? 'Secundário · ' : ''}
      {ELEMENT_LABEL[element]}
    </span>
  )
}

function RollButton({onClick, disabled, label, children, className = ''}) {
  if (!onClick) return <span className={`csb-roll is-static ${className}`.trim()}>{children}</span>
  return (
    <button
      type="button"
      className={`csb-roll ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      {children}
      <Dices size={13} aria-hidden="true" />
    </button>
  )
}

/**
 * Bloco de estatísticas da ameaça. Usado na prévia do assistente e na ficha.
 * `onRoll` recebe {type, ...}; sem ele os valores aparecem só para leitura.
 */
export default function CreatureStatBlock({doc, profile, onRoll, rolling = false, title, compact = false}) {
  const roll = onRoll ? payload => () => onRoll(payload) : () => null
  const tint = profile?.primaryElement || undefined
  const attacks = doc.attacks ?? []
  const abilities = doc.abilities ?? []
  const powers = profile?.powers ?? []
  const resistances = Object.entries(doc.resistances ?? {}).filter(([, value]) => Number(value) > 0)
  const presence = profile?.presence
  const skills = [
    ...CREATURE_TESTS.map(name => [name, doc.tests?.[name]]),
    ...(doc.extraSkills ?? []).map(item => [item.name, item]),
  ]
  const otherMovement = (doc.alternativeMovement ?? []).map(item => `${item.type} ${item.meters ?? '—'} m`)
  return (
    <article
      className={`csb${compact ? ' is-compact' : ''}`}
      data-tint={tint}
      aria-label={`Ficha de ${doc.name || 'criatura'}`}
    >
      <header className="csb-head">
        <span className="csb-eyebrow">
          <Skull size={13} aria-hidden="true" /> {title ?? 'Registro de ameaça'}
        </span>
        <h3>{doc.name || 'Criatura sem nome'}</h3>
        <p className="csb-sub">
          {[doc.type || 'Tipo indefinido', doc.size || null, doc.vd != null ? `VD ${doc.vd}` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="csb-elements">
          {profile?.primaryElement ? (
            <>
              <ElementBadge element={profile.primaryElement} />
              <ElementBadge element={profile.secondaryElement} secondary />
            </>
          ) : doc.elements ? (
            <span className="csb-element">{doc.elements}</span>
          ) : null}
        </div>
      </header>

      <div className="csb-vitals">
        <div>
          <Heart size={15} aria-hidden="true" />
          <span>PV</span>
          <strong>
            {doc.hp?.current != null && doc.hp?.max != null && doc.hp.current !== doc.hp.max
              ? `${doc.hp.current}/${doc.hp.max}`
              : (doc.hp?.max ?? '—')}
          </strong>
        </div>
        <div>
          <Shield size={15} aria-hidden="true" />
          <span>Defesa</span>
          <strong>{doc.defense ?? '—'}</strong>
        </div>
        <div>
          <Footprints size={15} aria-hidden="true" />
          <span>Deslocamento</span>
          <strong>{doc.movement != null ? `${doc.movement} m` : '—'}</strong>
          {otherMovement.length > 0 && <small>{otherMovement.join(' · ')}</small>}
        </div>
      </div>

      {presence && (
        <div className="csb-presence">
          <div>
            <strong>Presença perturbadora</strong>
            <span>
              DT {presence.dt ?? '—'}
              {presence.damage ? ` · ${presence.damage} mental` : ''}
              {presence.nexImmune != null ? ` · NEX ${presence.nexImmune}% imune` : ''}
            </span>
          </div>
          {presence.damage && onRoll && (
            <RollButton
              label="Rolar dano da presença perturbadora"
              disabled={rolling}
              onClick={roll({type: 'damage', label: 'Presença perturbadora', expression: presence.damage})}
            >
              Dano
            </RollButton>
          )}
        </div>
      )}

      <section className="csb-attributes" aria-label="Atributos">
        {ORDER.map(key => (
          <RollButton
            key={key}
            className="csb-attr"
            label={`Teste puro de ${ATTRIBUTE_LABEL[key]}`}
            disabled={rolling || doc.attributes?.[key] == null}
            onClick={onRoll ? roll({type: 'attribute', key}) : null}
          >
            <small>{key.toUpperCase()}</small>
            <b>{doc.attributes?.[key] ?? '—'}</b>
          </RollButton>
        ))}
      </section>

      <section className="csb-section">
        <h4>Perícias</h4>
        <div className="csb-skills">
          {skills.map(([name, test]) => {
            const expression = safeExpression(test, doc.attributes)
            return (
              <RollButton
                key={name}
                className="csb-skill"
                label={`Rolar ${name}`}
                disabled={rolling || !expression}
                onClick={onRoll && expression ? roll({type: 'skill', name}) : null}
              >
                <span>{name}</span>
                <code>{expression ?? 'pendente'}</code>
              </RollButton>
            )
          })}
        </div>
      </section>

      {(resistances.length > 0 || doc.immunities || doc.vulnerabilities || doc.senses) && (
        <section className="csb-section csb-traits">
          {resistances.length > 0 && (
            <p>
              <b>Resistências</b>
              {resistances.map(([name, value]) => (
                <span key={name} className="csb-chip">
                  {DAMAGE_LABEL[name] ?? name} {value}
                </span>
              ))}
            </p>
          )}
          {doc.immunities && (
            <p>
              <b>Imunidades</b> <span>{doc.immunities}</span>
            </p>
          )}
          {doc.vulnerabilities && (
            <p>
              <b>Vulnerabilidades</b> <span>{doc.vulnerabilities}</span>
            </p>
          )}
          {doc.senses && (
            <p>
              <b>
                <Eye size={13} aria-hidden="true" /> Sentidos
              </b>{' '}
              <span>{doc.senses}</span>
            </p>
          )}
        </section>
      )}

      <section className="csb-section">
        <h4>
          <Swords size={14} aria-hidden="true" /> Ataques
        </h4>
        {attacks.length ? (
          <div className="csb-cards">
            {attacks.map((attack, index) => {
              const extra = profile?.attacks?.[attack.id] ?? {}
              const expression = safeExpression(attack, doc.attributes)
              return (
                <div className="csb-card" key={attack.id ?? index} data-element={extra.element || undefined}>
                  <div className="csb-card-head">
                    <strong>{attack.name || 'Ataque'}</strong>
                    {extra.element && <ElementBadge element={extra.element} />}
                  </div>
                  <p className="csb-card-meta">
                    {[attack.type, attack.range !== attack.type ? attack.range : null].filter(Boolean).join(' · ') ||
                      'Alcance não definido'}
                    {attack.critical ? ` · Crítico ${attack.critical}` : ''}
                  </p>
                  <div className="csb-card-rolls">
                    <RollButton
                      className="csb-attack"
                      label={`Atacar com ${attack.name}`}
                      disabled={rolling || !expression}
                      onClick={onRoll && expression ? roll({type: 'attack', attack, index}) : null}
                    >
                      Atacar <code>{expression ?? '—'}</code>
                    </RollButton>
                    {attack.damage && (
                      <RollButton
                        label={`Rolar dano de ${attack.name}`}
                        disabled={rolling}
                        onClick={roll({
                          type: 'damage',
                          attack,
                          index,
                          label: `Dano de ${attack.name}`,
                          expression: attack.damage,
                        })}
                      >
                        Dano <code>{attack.damage}</code>
                        {extra.damageType && <em>{DAMAGE_LABEL[extra.damageType]}</em>}
                      </RollButton>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="csb-empty">Nenhum ataque.</p>
        )}
      </section>

      {(abilities.length > 0 || powers.length > 0) && (
        <section className="csb-section">
          <h4>
            <Sparkles size={14} aria-hidden="true" /> Habilidades e poderes
          </h4>
          <div className="csb-cards">
            {abilities.map((ability, index) => (
              <div className="csb-card is-ability" key={`a${index}`}>
                <div className="csb-card-head">
                  <strong>{ability.name}</strong>
                  <span className="csb-tag">Habilidade</span>
                </div>
                {ability.description && <p className="csb-text">{ability.description}</p>}
              </div>
            ))}
            {powers.map(power => (
              <div className="csb-card is-power" key={power.id} data-element={power.element || undefined}>
                <div className="csb-card-head">
                  <strong>{power.name}</strong>
                  {power.element ? <ElementBadge element={power.element} /> : <span className="csb-tag">Poder</span>}
                </div>
                <p className="csb-card-meta">
                  {[power.action, power.cost ? `Custo ${power.cost}` : null, power.dt != null ? `DT ${power.dt}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'Poder'}
                </p>
                {power.description && <p className="csb-text">{power.description}</p>}
                {power.damage && (
                  <div className="csb-card-rolls">
                    <RollButton
                      label={`Rolar ${power.name}`}
                      disabled={rolling}
                      onClick={roll({type: 'damage', label: power.name, expression: power.damage})}
                    >
                      Dano <code>{power.damage}</code>
                      {power.damageType && <em>{DAMAGE_LABEL[power.damageType]}</em>}
                    </RollButton>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </article>
  )
}
