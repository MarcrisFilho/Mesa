// Toca os sons do MESA neste aparelho. O navegador só libera áudio depois de um toque ou tecla: antes disso,
// som curto é descartado (nunca toca atrasado) e a chuva espera.
import {criticalChime, diceClick, naturalChime, rainLoop} from './sound-synth.js'
import {audible, gainOf, soundSettings, subscribeSoundSettings} from './sound-settings.js'

const CLICKS = 5
const LATE = 250
// Por intensidade da cena: volume e abertura do chiado.
const RAIN = {1: [1, 1900], 2: [1.35, 3200], 3: [1.9, 5200]}

let context = null,
  output = null,
  channels = null,
  started = false
const buffers = new Map()

const buffer = (name, make) => {
  if (!buffers.has(name)) {
    const made = make(context.sampleRate),
      list = Array.isArray(made) ? made : [made]
    const target = context.createBuffer(list.length, list[0].length, context.sampleRate)
    list.forEach((data, index) => target.copyToChannel(data, index))
    buffers.set(name, target)
  }
  return buffers.get(name)
}

function applyVolumes() {
  if (!context) return
  const settings = soundSettings(),
    now = context.currentTime
  output.gain.setTargetAtTime(settings.muted || document.hidden ? 0 : gainOf(settings.master), now, 0.03)
  for (const [name, node] of Object.entries(channels)) node.gain.setTargetAtTime(gainOf(settings[name]), now, 0.03)
}

function open() {
  if (context) return context
  const Audio = window.AudioContext ?? window.webkitAudioContext
  if (!Audio) return null
  try {
    context = new Audio()
  } catch {
    return null
  }
  output = context.createGain()
  output.gain.value = 0
  // Muitos dados batendo juntos não podem estourar.
  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = -10
  limiter.ratio.value = 8
  limiter.attack.value = 0.002
  output.connect(limiter).connect(context.destination)
  channels = Object.fromEntries(
    ['dice', 'crit', 'rain'].map(name => {
      const node = context.createGain()
      node.gain.value = 0
      node.connect(output)
      return [name, node]
    })
  )
  applyVolumes()
  return context
}

const wake = () => {
  if (document.hidden || !open()) return
  if (context.state !== 'running') void context.resume().then(syncRain, () => {})
  else syncRain()
}

// Aba escondida: silêncio e nenhum gasto. Volta de onde parou.
let sleep
const onVisibility = () => {
  clearTimeout(sleep)
  if (!context) return
  applyVolumes()
  if (document.hidden) sleep = setTimeout(() => document.hidden && void context.suspend().catch(() => {}), 250)
  else wake()
}

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  const gesture = () => {
    const settings = soundSettings()
    if (!settings.muted && settings.master > 0 && context?.state !== 'running') wake()
  }
  for (const type of ['pointerdown', 'pointerup', 'keydown'])
    window.addEventListener(type, gesture, {capture: true, passive: true})
  document.addEventListener('visibilitychange', onVisibility)
  subscribeSoundSettings(() => {
    applyVolumes()
    syncRain()
  })
}
start()

/** Executa `work` com o áudio liberado, ou desiste se ele demorar: som atrasado confunde. */
function play(channel, work) {
  if (typeof window === 'undefined' || document.hidden || !audible(soundSettings(), channel)) return
  // A demonstração pública não tem o botão de volume: fica em silêncio.
  if (location.pathname.startsWith('/demo')) return
  const active = navigator.userActivation?.hasBeenActive ?? true
  if (!active || !open()) return
  if (context.state === 'running') return work()
  const asked = performance.now()
  context.resume().then(
    () => performance.now() - asked < LATE && work(),
    () => {}
  )
}

function emit(channel, source, {level = 1, rate = 1, at = 0, pan = 0} = {}) {
  const node = context.createBufferSource(),
    gain = context.createGain()
  node.buffer = source
  node.playbackRate.value = rate
  gain.gain.value = level
  node.connect(gain)
  if (pan && context.createStereoPanner) {
    const side = context.createStereoPanner()
    side.pan.value = pan
    gain.connect(side).connect(channels[channel])
  } else gain.connect(channels[channel])
  node.start(context.currentTime + at)
}

const click = (force, at = 0) => {
  const seed = 1 + Math.floor(Math.random() * CLICKS)
  emit(
    'dice',
    buffer('dado' + seed, rate => diceClick(rate, seed)),
    {
      level: 0.12 + 0.88 * Math.min(1, Math.max(0, force)),
      rate: 0.86 + Math.random() * 0.34,
      pan: (Math.random() - 0.5) * 0.5,
      at,
    }
  )
}

/** Uma batida na bandeja 3D. `force` de 0 a 1. */
export const playDieHit = force => play('dice', () => click(force))

/** Lançamento sem 3D: as batidas vão ficando próximas e fracas, como dados parando. */
export const playDiceRattle = () =>
  play('dice', () => {
    let at = 0.02
    for (let i = 0; i < 9; i++) {
      click(0.85 * 0.8 ** i, at)
      at += 0.1 * 0.86 ** i * (0.75 + Math.random() * 0.5)
    }
  })

/** kind: 'critical' ou 'natural'. */
export const playCelebration = kind =>
  play('crit', () =>
    emit('crit', kind === 'critical' ? buffer('critico', criticalChime) : buffer('natural', naturalChime))
  )

let rain = null, // {source, tone, gain} tocando
  wanted = 0,
  preview = 0,
  previewTimer

function syncRain() {
  const level = preview || wanted
  if (!level || !audible(soundSettings(), 'rain')) {
    if (rain) {
      const {source, gain} = rain
      rain = null
      gain.gain.setTargetAtTime(0, context.currentTime, 0.35)
      source.stop(context.currentTime + 2)
    }
    return
  }
  if (context?.state !== 'running') return
  const now = context.currentTime,
    [volume, brightness] = RAIN[level] ?? RAIN[2]
  if (!rain) {
    const source = context.createBufferSource(),
      tone = context.createBiquadFilter(),
      gain = context.createGain()
    source.buffer = buffer('chuva', rainLoop)
    source.loop = true
    tone.type = 'lowpass'
    tone.frequency.value = brightness
    gain.gain.value = 0
    source.connect(tone).connect(gain).connect(channels.rain)
    source.start(now, Math.random() * source.buffer.duration)
    rain = {source, tone, gain}
  }
  rain.tone.frequency.setTargetAtTime(brightness, now, 0.4)
  rain.gain.gain.setTargetAtTime(volume, now, 0.6)
}

/** Intensidade da chuva na cena aberta: 0 (sem chuva) a 3. */
export function setRainLevel(level) {
  wanted = level
  syncRain()
}

/** Amostra para ajustar o volume fora de uma cena com chuva. */
export function previewRain() {
  play('rain', () => {
    clearTimeout(previewTimer)
    preview = wanted || 2
    syncRain()
    previewTimer = setTimeout(stopRainPreview, 5000)
  })
}
export function stopRainPreview() {
  clearTimeout(previewTimer)
  if (!preview) return
  preview = 0
  syncRain()
}

// Para as bancadas: o que está tocando agora, sem depender do ouvido.
export const soundState = () => ({
  context: context?.state ?? 'closed',
  rain: rain ? preview || wanted : 0,
  buffers: [...buffers.keys()],
})
