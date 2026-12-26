// Chuva do Tabletop num canvas só, adaptada do módulo do kit "Clima e luz". Sem rede e sem React:
// quem usa informa tamanho e intensidade; o laço existe apenas enquanto há chuva visível.
const LIMIT = {
  auto: {pixels: 950_000, drops: 240, fps: 24, share: 1},
  eco: {pixels: 400_000, drops: 100, fps: 12, share: 0.52},
}
const DENSITY = [0, 84, 165, 260]
const INK = ['rgba(196,212,239,.27)', 'rgba(211,228,247,.44)', 'rgba(231,244,255,.64)']
const WINDOW = 2000

/** Resolução do canvas em pixels CSS, sem multiplicar pela densidade da tela. */
export function bufferSize(width, height, eco = false) {
  if (!(width > 0 && height > 0)) return [0, 0]
  const scale = Math.min(1, Math.sqrt((eco ? LIMIT.eco : LIMIT.auto).pixels / (width * height)))
  return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))]
}

const browser = () => ({
  document,
  matchMedia: query => window.matchMedia(query),
  requestAnimationFrame: work => requestAnimationFrame(work),
  cancelAnimationFrame: id => cancelAnimationFrame(id),
})

export function mountRain(host, env = browser()) {
  const page = env.document,
    motion = env.matchMedia('(prefers-reduced-motion: reduce)')
  let options = {level: 0, width: 0, height: 0, quality: 'auto', active: true}
  let canvas = null,
    context = null,
    drops = null,
    count = 0,
    fps = 0
  let frame = null,
    last = null,
    next = 0,
    since = null,
    samples = 0,
    slow = 0
  let reduction = 0,
    failed = false,
    draws = 0,
    disposed = false

  const restartClock = () => {
    last = since = null
    next = samples = slow = 0
  }
  function stop() {
    if (frame !== null) env.cancelAnimationFrame(frame)
    frame = null
    restartClock()
    if (canvas) {
      canvas.remove()
      // Zerar o tamanho devolve a memória na hora, sem esperar o coletor.
      canvas.width = canvas.height = 0
    }
    canvas = context = drops = null
    count = fps = 0
  }
  // Sem chuva a mesa continua: ficam a cor, o véu e o texto.
  function fail() {
    failed = true
    stop()
  }

  function draw(step) {
    const {width, height, level} = options
    context.clearRect(0, 0, width, height)
    for (let group = 0; group < 3; group++) {
      const length = (8 + group * 5) * (level === 1 ? 0.8 : 1)
      context.strokeStyle = INK[group]
      context.lineWidth = 0.9 + group * 0.32
      context.beginPath()
      for (let n = group; n < count; n += 3) {
        const at = n * 3
        let y = drops[at + 1] + drops[at + 2] * step
        if (y > height + length) {
          y = -length
          drops[at] = Math.random() * width
        }
        drops[at + 1] = y
        context.moveTo(drops[at], y)
        context.lineTo(drops[at] - 1.4, y + length)
      }
      context.stroke()
    }
  }

  function tick(now) {
    frame = null
    if (now + 0.25 >= next) {
      const step = last === null ? 0 : Math.min(0.08, (now - last) / 1000),
        period = 1000 / fps
      next = last === null || now - next > period ? now + period : next + period
      last = now
      try {
        draw(step)
      } catch {
        return fail()
      }
      draws++
      samples++
      since ??= now
      if (now - since >= WINDOW) {
        slow = (samples * 1000) / (now - since) < fps * 0.75 ? slow + 1 : 0
        since = now
        samples = 0
        if (slow >= 2) {
          // Só desce, para não ficar alternando.
          reduction = fps === LIMIT.auto.fps ? 1 : 2
          stop()
          return sync()
        }
      }
    }
    frame = env.requestAnimationFrame(tick)
  }

  function sync() {
    if (disposed) return
    const {level, width, height, quality, active} = options
    const still = motion.matches || quality === 'static' || reduction === 2 || failed
    if (!level || still || !active || page.hidden || !(width > 0 && height > 0)) return stop()
    const eco = quality === 'eco' || reduction === 1,
      limit = eco ? LIMIT.eco : LIMIT.auto
    try {
      if (!canvas) {
        canvas = page.createElement('canvas')
        context = canvas.getContext('2d')
        if (!context) return fail()
        host.append(canvas)
      }
      const [across, down] = bufferSize(width, height, eco)
      const wanted = Math.min(
        limit.drops,
        Math.max(14, Math.round(((width * height) / 1e6) * DENSITY[level] * limit.share))
      )
      if (across !== canvas.width || down !== canvas.height || wanted !== count || fps !== limit.fps) {
        canvas.width = across
        canvas.height = down
        count = wanted
        fps = limit.fps
        drops = new Float32Array(count * 3)
        for (let n = 0; n < count; n++) {
          drops[n * 3] = Math.random() * width
          drops[n * 3 + 1] = Math.random() * height
          drops[n * 3 + 2] = 355 + (n % 3) * 100 + Math.random() * 130
        }
        restartClock()
      }
      context.setTransform(across / width, 0, 0, down / height, 0, 0)
    } catch {
      return fail()
    }
    frame ??= env.requestAnimationFrame(tick)
  }

  page.addEventListener('visibilitychange', sync)
  motion.addEventListener('change', sync)
  return {
    update(value) {
      if (disposed) return
      if (value.quality !== undefined && value.quality !== options.quality) reduction = 0
      options = {...options, ...value}
      sync()
    },
    stats: () => ({
      fps,
      drops: count,
      draws,
      pixels: canvas ? canvas.width * canvas.height : 0,
      running: frame !== null,
      reduction,
      failed,
    }),
    destroy() {
      if (disposed) return
      stop()
      disposed = true
      page.removeEventListener('visibilitychange', sync)
      motion.removeEventListener('change', sync)
    },
  }
}
