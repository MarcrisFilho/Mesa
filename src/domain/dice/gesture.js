// Gesto de pegar, agitar e soltar. Só geometria e tempo: nada aqui conhece a tela, a rede ou os dados.
export const THRESHOLD = {mouse: 8, pen: 8, touch: 14}
const WINDOW = 90 // ms de movimento recente que viram impulso
const MAX_SPEED = 2600 // px/s

export function createGesture() {
  let active = null
  return {
    get id() {
      return active?.id ?? null
    },
    get moved() {
      return Boolean(active?.moved)
    },
    down({id, x, y, time, type = 'mouse'}) {
      if (active) return false
      active = {id, moved: false, x, y, threshold: THRESHOLD[type] ?? THRESHOLD.mouse, samples: [{x, y, time}]}
      return true
    },
    move({id, x, y, time}) {
      if (active?.id !== id) return false
      // Conta a distância do ponto inicial. Depois de passar do limite, voltar ao começo não desfaz a intenção.
      if (Math.hypot(x - active.x, y - active.y) >= active.threshold) active.moved = true
      active.samples.push({x, y, time})
      while (active.samples.length > 2 && time - active.samples[1].time > WINDOW) active.samples.shift()
      return true
    },
    // Soltar encerra o gesto: a segunda chamada, de um evento repetido, devolve null.
    up({id, x, y, time}) {
      if (active?.id !== id) return null
      this.move({id, x, y, time})
      const {moved, samples} = active
      active = null
      if (!moved) return {thrown: false}
      const recent = samples.filter(sample => time - sample.time <= WINDOW)
      const first = recent[0],
        last = recent.at(-1)
      const span = Math.max(16, time - (first?.time ?? time))
      let vx = first ? ((last.x - first.x) / span) * 1000 : 0,
        vy = first ? ((last.y - first.y) / span) * 1000 : 0
      const speed = Math.hypot(vx, vy)
      if (speed > MAX_SPEED) ((vx *= MAX_SPEED / speed), (vy *= MAX_SPEED / speed))
      return {thrown: true, vx, vy, power: Math.min(1, speed / MAX_SPEED)}
    },
    cancel(id = active?.id) {
      if (!active || active.id !== id) return false
      active = null
      return true
    },
  }
}
