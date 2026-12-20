/*
 * Regras de movimento da pasta, sem DOM nem WebGL (cobertas por testes).
 * Progresso 0 = fechada, 1 = aberta. O clipe OpenFolder vai de CLIP_START a CLIP_END.
 */
export const CLIP_START = 1 / 30
export const CLIP_END = 25 / 30
export const OPEN_MS = 600
export const SWAP_MS = 240
export const MAX_TILT = (3 * Math.PI) / 180
export const MAX_DPR = 1.5

export const clipTime = progress => CLIP_START + (CLIP_END - CLIP_START) * clamp(progress, 0, 1)
export const smooth = value => {
  const t = clamp(value, 0, 1)
  return t * t * (3 - 2 * t)
}
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/*
 * Um passo da animação. `swap` fecha depressa antes de reabrir com outro nome;
 * mudar o alvo no meio do caminho parte sempre da posição atual.
 */
export function stepFolder({progress, open, swap}, elapsed) {
  const target = swap ? 0 : open ? 1 : 0
  const delta = elapsed / (swap ? SWAP_MS : OPEN_MS)
  const next = progress < target ? Math.min(target, progress + delta) : Math.max(target, progress - delta)
  const swapping = swap && next > 0
  return {progress: next, open, swap: swapping, moving: swapping || next !== (open ? 1 : 0)}
}

/* Aproxima a inclinação do alvo em cerca de 160 ms, sem passar do limite. */
export function stepTilt(current, target, elapsed) {
  const limited = clamp(target, -MAX_TILT, MAX_TILT)
  const next = current + (limited - current) * (1 - Math.exp(-elapsed / 55))
  return Math.abs(limited - next) < 0.0004 ? limited : next
}

/* Só liga o 3D quando o aparelho e a preferência da pessoa permitem. */
export function canUse3D(env = globalThis) {
  if (!env.matchMedia || env.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const {connection, deviceMemory, hardwareConcurrency} = env.navigator ?? {}
  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '')) return false
  if (deviceMemory && deviceMemory <= 2) return false
  if (hardwareConcurrency && hardwareConcurrency <= 2) return false
  return Boolean(env.WebGL2RenderingContext)
}
