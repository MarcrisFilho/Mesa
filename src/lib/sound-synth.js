// Os sons do MESA são calculados aqui, amostra por amostra: nenhum arquivo para baixar nem licença para cuidar.
// Funções puras: recebem a taxa de amostragem e devolvem um Float32Array por canal.
const TAU = Math.PI * 2

export function noiseSource(seed = 1) {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 2 ** 31 - 1
  }
}

const silence = (rate, seconds) => new Float32Array(Math.ceil(rate * seconds))

// Sino: parciais que somem em tempos diferentes. `at` e `decay` em segundos.
function bell(out, rate, {at = 0, frequency, level, decay, partials}) {
  const from = Math.round(at * rate)
  for (const [ratio, amount, life] of partials) {
    const step = (TAU * frequency * ratio) / rate
    if (step >= Math.PI) continue
    for (let i = from; i < out.length; i++) {
      const t = (i - from) / rate
      out[i] += Math.sin(step * (i - from)) * level * amount * Math.min(1, t / 0.003) * Math.exp(-t / (decay * life))
    }
  }
}

function finish(out, rate, peak) {
  const tail = Math.min(out.length, Math.round(rate * 0.02))
  for (let i = 0; i < tail; i++) out[out.length - 1 - i] *= i / tail
  const top = out.reduce((max, value) => Math.max(max, Math.abs(value)), 0) || 1
  for (let i = 0; i < out.length; i++) out[i] *= peak / top
  return out
}

/** Uma batida de dado na bandeja: estalo curto de resina e o fundo de madeira. */
export function diceClick(rate, seed = 1) {
  const out = silence(rate, 0.16),
    noise = noiseSource(seed * 7919)
  const pitch = 1 + noise() * 0.12
  const modes = [
    [1750, 0.5, 0.011],
    [2930, 0.36, 0.008],
    [4610, 0.2, 0.005],
    [310, 0.55, 0.022],
    [168, 0.4, 0.03],
  ].map(([frequency, level, decay]) => [
    (TAU * frequency * pitch * (1 + noise() * 0.05)) / rate,
    level * (1 + noise() * 0.25),
    decay,
  ])
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    let value = noise() * 0.5 * Math.exp(-t / 0.0022)
    for (const [step, level, decay] of modes) value += Math.sin(step * i) * level * Math.exp(-t / decay)
    out[i] = value * Math.min(1, t / 0.0004)
  }
  return finish(out, rate, 0.8)
}

const CHIME = [
  [1, 1, 1],
  [2.01, 0.34, 0.6],
  [3.03, 0.14, 0.36],
  [5.4, 0.06, 0.18],
]

/** Crítico: um golpe grave e cinco sinos subindo. */
export function criticalChime(rate) {
  const out = silence(rate, 2.1)
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    out[i] += Math.sin(TAU * (58 * t + 5 * (1 - Math.exp(-t / 0.05)))) * 0.75 * Math.exp(-t / 0.16)
  }
  const notes = [440, 554.37, 659.26, 880, 1318.51]
  notes.forEach((frequency, i) =>
    bell(out, rate, {at: 0.04 + i * 0.075, frequency, level: 0.34 + i * 0.03, decay: 0.42, partials: CHIME})
  )
  // Brilho final, bem leve.
  for (const [i, frequency] of [2637, 3520, 3951].entries())
    bell(out, rate, {at: 0.46 + i * 0.06, frequency, level: 0.09, decay: 0.3, partials: [[1, 1, 1]]})
  return finish(out, rate, 0.8)
}

/** 20 natural: dois sinos claros, mais curto que o crítico e sem o golpe. */
export function naturalChime(rate) {
  const out = silence(rate, 1.3)
  bell(out, rate, {at: 0, frequency: 987.77, level: 0.4, decay: 0.26, partials: CHIME})
  bell(out, rate, {at: 0.1, frequency: 1318.51, level: 0.45, decay: 0.38, partials: CHIME})
  return finish(out, rate, 0.6)
}

/** Chuva que recomeça sem emenda: um chiado macio e gotas espalhadas. Dois canais. */
export function rainLoop(rate, seconds = 7) {
  const size = Math.round(rate * seconds),
    fade = Math.round(rate * 0.6)
  return [11, 29].map(seed => {
    const noise = noiseSource(seed * 104729),
      raw = new Float32Array(size + fade)
    const low = 1 - Math.exp((-TAU * 5200) / rate),
      base = 1 - Math.exp((-TAU * 420) / rate)
    let soft = 0,
      deep = 0
    for (let i = -rate / 10; i < raw.length; i++) {
      soft += low * (noise() - soft)
      deep += base * (soft - deep)
      if (i >= 0) raw[Math.floor(i)] = (soft - deep * 0.8) * 0.3
    }
    // O fim se mistura com o começo, com energia constante.
    const out = raw.slice(0, size)
    for (let i = 0; i < fade; i++) {
      const part = (i / fade) * (Math.PI / 2)
      out[i] = raw[i] * Math.sin(part) + raw[size + i] * Math.cos(part)
    }
    const drops = Math.round(seconds * 26)
    for (let drop = 0; drop < drops; drop++) {
      const from = Math.floor(((noise() + 1) / 2) * size)
      const frequency = 900 + (noise() + 1) * 1500,
        level = 0.03 + (noise() + 1) ** 3 * 0.02,
        decay = 0.006 + (noise() + 1) * 0.006
      for (let i = 0; i < rate * decay * 6; i++) {
        const t = i / rate
        out[(from + i) % size] +=
          Math.sin(TAU * frequency * (1 + t * 6) * t) * level * Math.min(1, t / 0.001) * Math.exp(-t / decay)
      }
    }
    return out
  })
}
