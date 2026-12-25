// Visual 3D ou leve. A escolha manual vence; sem escolha, valem o movimento reduzido e o que o aparelho aguenta.
const KEY = 'mesa:bandeja-visual'
export const readVisual = () => {
  try {
    const saved = localStorage.getItem(KEY)
    return ['3d', 'leve'].includes(saved) ? saved : 'auto'
  } catch {
    return 'auto'
  }
}
export const saveVisual = value => {
  try {
    localStorage.setItem(KEY, value)
  } catch {
    /* a escolha vale só nesta sessão */
  }
}
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
const modest = () => (navigator.hardwareConcurrency ?? 8) <= 2 && (navigator.deviceMemory ?? 8) <= 2
export const prefersLight = choice => choice === 'leve' || (choice === 'auto' && (reducedMotion() || modest()))
