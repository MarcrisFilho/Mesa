import {useCallback, useEffect, useId, useLayoutEffect, useRef} from 'react'
import {CloudFog, CloudRain, CloudSun, Moon, Sun, Sunset, X} from 'lucide-react'
import {LEVELS, PERIODS, QUALITIES, WEATHERS, describeAmbience, rainFrame} from '../../lib/scene-ambience.js'
import {mountRain} from '../../lib/rain-engine.js'
import {reducedMotion} from '../../lib/tabletop-token-motion.js'
import './scene-ambience.css'

const PERIOD_ICON = {original: CloudSun, day: Sun, dusk: Sunset, night: Moon}
const WEATHER_ICON = {rain: CloudRain, fog: CloudFog}

/** Cor, véu e chuva entre a arte do mapa e o resto da mesa. Fica dentro de `.tt-world`. */
export function AmbienceLayer({ambience, quality, active = true, viewport, world, camera}) {
  const {period, weather, level} = ambience
  return (
    <div
      className="tt-ambience"
      aria-hidden="true"
      data-period={period}
      data-weather={weather}
      data-level={level}
      data-still={quality === 'static' || undefined}
    >
      <div className="tt-ambience-light" />
      <div className="tt-ambience-haze" />
      {weather === 'rain' && <Rain {...{level, quality, active, viewport, world, camera}} />}
    </div>
  )
}

const TRANSFORM = /translate\((-?[\d.e+-]+)px,\s*(-?[\d.e+-]+)px\) scale\(([\d.e+-]+)\)/
const readCamera = element => {
  const [, x, y, zoom] = element?.style.transform.match(TRANSFORM) ?? []
  return zoom ? {x: Number(x), y: Number(y), zoom: Number(zoom)} : null
}

// O canvas cobre só a parte visível do mapa e desfaz o zoom do mundo: a gota tem sempre o mesmo
// tamanho na tela. O tamanho segue a câmera confirmada; durante o gesto só o encaixe acompanha.
function Rain({level, quality, active, viewport, world, camera}) {
  const host = useRef(null),
    engine = useRef(null),
    latest = useRef(null)
  const frame = rainFrame(viewport, world, camera)
  const width = Math.round(frame?.width ?? 0),
    height = Math.round(frame?.height ?? 0)
  latest.current = {viewport, world, width, height}
  const place = useCallback(view => {
    const {viewport: area, world: size, width: across, height: down} = latest.current
    const next = view && rainFrame(area, size, view)
    if (!host.current || !next || !across || !down) return
    const {left, top, width: w, height: h} = next
    host.current.style.transform = `translate(${left}px,${top}px) scale(${w / across / view.zoom},${h / down / view.zoom})`
  }, [])
  useEffect(() => {
    let rain
    try {
      rain = mountRain(host.current)
    } catch {
      // Navegador sem os recursos da chuva: a mesa segue com a cor e o véu.
      return
    }
    engine.current = rain
    return () => {
      rain.destroy()
      engine.current = null
    }
  }, [])
  useEffect(() => {
    engine.current?.update({level, quality, active, width, height})
  }, [level, quality, active, width, height])
  useLayoutEffect(() => place(camera), [place, camera, width, height, world.width, world.height])
  // Zoom e arrasto mexem direto no estilo do mundo, sem passar pelo React.
  useEffect(() => {
    const element = host.current?.closest('.tt-world')
    if (!element || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => place(readCamera(element)))
    observer.observe(element, {attributes: true, attributeFilter: ['style']})
    return () => observer.disconnect()
  }, [place])
  return <div className="tt-ambience-rain" ref={host} style={{width, height}} />
}

/** Botão e painel do mestre. Nada sai daqui antes de "Aplicar à cena". */
export function AmbienceControl({ambience, onApplied}) {
  const {store, open, shown, confirmed, dirty, conflict, saving, loaded, issue, revision, quality, setQuality} =
    ambience
  const root = useRef(null),
    trigger = useRef(null),
    panel = useRef(null)
  const id = useId()
  const close = useCallback(() => {
    store.cancel()
    trigger.current?.focus()
  }, [store])
  useEffect(() => {
    if (!open) return
    panel.current?.querySelector('input:checked')?.focus()
    const outside = event => {
      if (!root.current?.contains(event.target)) store.cancel()
    }
    // Esc vale mesmo com o foco no mapa, e não chega aos outros atalhos da mesa.
    const escape = event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open, store, close])
  const Icon = WEATHER_ICON[confirmed.weather] ?? PERIOD_ICON[confirmed.period]
  const name = 'Ambiente da cena: ' + describeAmbience(confirmed)
  const apply = async () => {
    if (!(await store.apply(revision))) return
    trigger.current?.focus()
    onApplied?.()
  }
  const status =
    issue ||
    (conflict
      ? `O ambiente mudou em outra sessão para ${describeAmbience(confirmed)}. Sua prévia continua aqui.`
      : !loaded
        ? 'Carregando o ambiente desta cena…'
        : saving
          ? 'Aplicando…'
          : dirty
            ? 'Prévia só para você. Esc cancela.'
            : 'Os jogadores veem ' + describeAmbience(confirmed) + '.')
  return (
    <div
      className="tt-ambience-control"
      ref={root}
      // As teclas do mapa (Delete, atalhos) não valem aqui dentro.
      onKeyDown={event => open && event.stopPropagation()}
    >
      <button
        type="button"
        ref={trigger}
        className="tt-ambience-button"
        aria-label={name}
        title={name}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : store.open())}
      >
        <Icon size={19} aria-hidden="true" />
      </button>
      {open && (
        <section className="tt-ambience-panel" id={id} ref={panel} role="dialog" aria-label="Ambiente da cena">
          <header>
            <h2>Ambiente da cena</h2>
            <button type="button" className="tt-ambience-close" aria-label="Fechar e cancelar a prévia" onClick={close}>
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          <fieldset disabled={!loaded || saving}>
            <Choice
              title="Período"
              name={id + 'periodo'}
              options={PERIODS}
              value={shown.period}
              onChange={period => store.edit({period})}
            />
            <Choice
              title="Clima"
              name={id + 'clima'}
              options={WEATHERS}
              value={shown.weather}
              onChange={weather => store.edit({weather})}
            />
            {shown.weather !== 'clear' && (
              <Choice
                title="Intensidade"
                name={id + 'nivel'}
                options={LEVELS}
                value={shown.level}
                onChange={level => store.edit({level})}
              />
            )}
          </fieldset>
          <p className={'tt-ambience-status' + (issue || conflict ? ' is-issue' : '')} role="status">
            {status}
          </p>
          <div className="tt-ambience-actions">
            <button type="button" disabled={!loaded || saving} onClick={() => store.restore()}>
              Restaurar
            </button>
            <button type="button" className="is-strong" disabled={!dirty || saving} onClick={() => void apply()}>
              {conflict ? 'Aplicar mesmo assim' : 'Aplicar à cena'}
            </button>
          </div>
          <QualityField quality={quality} onChange={setQuality} />
        </section>
      )}
    </div>
  )
}

/** Para o jogador: o que o mestre escolheu, em texto, e o controle dos efeitos neste aparelho. */
export function AmbienceSettings({ambience}) {
  return (
    <div className="tt-ambience-settings">
      <p>
        Ambiente: <strong>{describeAmbience(ambience.confirmed)}</strong>
      </p>
      <QualityField quality={ambience.quality} onChange={ambience.setQuality} />
    </div>
  )
}

function Choice({title, name, options, value, onChange}) {
  return (
    <div className="tt-ambience-choice" role="radiogroup" aria-label={title} data-count={options.length}>
      <span aria-hidden="true">{title}</span>
      {options.map(([key, label]) => (
        <label key={key}>
          <input type="radio" name={name} checked={key === value} onChange={() => onChange(key)} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  )
}

function QualityField({quality, onChange}) {
  return (
    <label className="tt-ambience-quality">
      <span>Efeitos neste aparelho</span>
      <select value={quality} onChange={event => onChange(event.target.value)}>
        {QUALITIES.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      {reducedMotion() && <small>Seu aparelho pede menos movimento: a chuva fica só na cor.</small>}
    </label>
  )
}
