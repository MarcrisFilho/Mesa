// Volumes deste aparelho. Ficam no navegador de cada pessoa e nunca passam pela rede.
export const SOUND_KEY = 'mesa:sons'
export const SOUND_DEFAULTS = Object.freeze({muted: false, master: 80, dice: 70, crit: 70, rain: 40})
export const SOUND_CHANNELS = [
  ['dice', 'Dados'],
  ['crit', 'Crítico e 20 natural'],
  ['rain', 'Chuva'],
]

export function readSoundSettings(text) {
  let saved = null
  try {
    saved = JSON.parse(text ?? 'null')
  } catch {
    /* registro ilegível: vale o padrão */
  }
  const level = key => {
    const value = saved?.[key]
    return Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : SOUND_DEFAULTS[key]
  }
  return {
    muted: saved?.muted === true,
    master: level('master'),
    dice: level('dice'),
    crit: level('crit'),
    rain: level('rain'),
  }
}

// O ouvido não é linear: metade da barra precisa soar como metade.
export const gainOf = percent => (percent / 100) ** 2
export const audible = (settings, channel) => !settings.muted && settings.master > 0 && settings[channel] > 0

const stored = () => {
  try {
    return localStorage.getItem(SOUND_KEY)
  } catch {
    return null
  }
}
let current = null
const listeners = new Set()
const tell = () => {
  for (const listener of listeners) listener()
}
export const soundSettings = () => (current ??= readSoundSettings(stored()))
export function changeSoundSettings(patch) {
  current = readSoundSettings(JSON.stringify({...soundSettings(), ...patch}))
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify(current))
  } catch {
    // Sem armazenamento local: vale só nesta aba.
  }
  tell()
}
// Outra aba do mesmo navegador mudou o volume.
const fromOtherTab = event => {
  if (event.key !== SOUND_KEY && event.key !== null) return
  current = readSoundSettings(event.newValue)
  tell()
}
export function subscribeSoundSettings(listener) {
  if (!listeners.size) globalThis.addEventListener?.('storage', fromOtherTab)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) globalThis.removeEventListener?.('storage', fromOtherTab)
  }
}
