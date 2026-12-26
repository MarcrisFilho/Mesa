import {useEffect, useId, useRef, useState, useSyncExternalStore} from 'react'
import {Play, Settings, Volume2, VolumeX, X} from 'lucide-react'
import {SOUND_CHANNELS, changeSoundSettings, soundSettings, subscribeSoundSettings} from '../lib/sound-settings.js'
import {playCelebration, playDiceRattle, previewRain, stopRainPreview} from '../lib/sounds.js'
import './sound-settings.css'

const SAMPLE = {dice: playDiceRattle, crit: () => playCelebration('critical'), rain: previewRain}

/** Botão de configurações do topo: volume de cada som e o silêncio geral, só neste aparelho. */
export default function SoundSettings() {
  const settings = useSyncExternalStore(subscribeSoundSettings, soundSettings, soundSettings)
  const [open, setOpen] = useState(false)
  const root = useRef(null),
    trigger = useRef(null),
    panel = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return undefined
    panel.current?.focus({preventScroll: true})
    const outside = event => !root.current?.contains(event.target) && setOpen(false)
    // Esc fecha só o painel, sem chegar aos atalhos da mesa.
    const escape = event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape, true)
      stopRainPreview()
    }
  }, [open])
  const {muted} = settings,
    silent = muted || !settings.master
  const slider = (key, label) => (
    <label className="sound-level" key={key}>
      <span>{label}</span>
      <output>{settings[key]}%</output>
      <input
        type="range"
        min="0"
        max="100"
        step="5"
        value={settings[key]}
        aria-label={`Volume: ${label}`}
        aria-valuetext={`${settings[key]}%`}
        onChange={event => changeSoundSettings({[key]: Number(event.target.value)})}
      />
    </label>
  )
  return (
    <div
      className="sound-settings"
      ref={root}
      // As teclas do mapa (setas, Delete) não valem aqui dentro.
      onKeyDown={event => open && event.stopPropagation()}
    >
      <button
        type="button"
        ref={trigger}
        className="sound-settings-button"
        aria-label={silent ? 'Configurações (sons desligados)' : 'Configurações'}
        title="Configurações"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(value => !value)}
      >
        <Settings size={20} aria-hidden="true" />
        {silent && <VolumeX size={13} className="sound-settings-off" aria-hidden="true" />}
      </button>
      {open && (
        <section
          className="sound-settings-panel"
          id={id}
          ref={panel}
          role="dialog"
          aria-label="Configurações de som"
          tabIndex={-1}
        >
          <header>
            <h2>Sons</h2>
            <button
              type="button"
              className="sound-settings-close"
              aria-label="Fechar configurações"
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
              }}
            >
              <X size={17} aria-hidden="true" />
            </button>
          </header>
          <button
            type="button"
            className="sound-mute"
            aria-pressed={muted}
            onClick={() => changeSoundSettings({muted: !muted})}
          >
            {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            {muted ? 'Sons desligados. Ligar' : 'Silenciar tudo'}
          </button>
          <fieldset disabled={muted}>
            <legend className="visually-hidden">Volumes</legend>
            {slider('master', 'Volume geral')}
            {SOUND_CHANNELS.map(([key, label]) => (
              <div className="sound-row" key={key}>
                {slider(key, label)}
                <button
                  type="button"
                  className="sound-sample"
                  aria-label={`Ouvir: ${label}`}
                  title="Ouvir"
                  disabled={silent || !settings[key]}
                  onClick={SAMPLE[key]}
                >
                  <Play size={15} aria-hidden="true" />
                </button>
              </div>
            ))}
          </fieldset>
          <p>A chuva toca quando a cena está com clima de chuva. Os volumes valem só neste aparelho.</p>
        </section>
      )}
    </div>
  )
}
