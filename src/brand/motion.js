// Movimento da identidade MESA: só em resposta a ações, nunca em loop.
const ELEMENTS = new Set(['sangue', 'morte', 'conhecimento', 'energia', 'medo', 'evidencia'])

export function prefersReducedMotion() {
  return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
}

function canAnimate(el) {
  return Boolean(el && typeof el.animate === 'function') && !prefersReducedMotion()
}

/** Manifestação paranormal: a cor do elemento invade o documento por um instante. */
export function manifest(el, element = 'evidencia') {
  if (!canAnimate(el)) return null
  const tone = ELEMENTS.has(element) ? element : 'evidencia'
  const resolved =
    typeof globalThis.getComputedStyle === 'function'
      ? globalThis.getComputedStyle(el).getPropertyValue(`--el-${tone}`).trim()
      : ''
  const color = resolved || `var(--el-${tone})`
  return el.animate(
    [
      {boxShadow: `0 0 0 0 transparent, inset 0 0 0 0 transparent`, filter: 'none', transform: 'translateX(0)'},
      {
        boxShadow: `0 0 34px 2px ${color}, inset 0 0 60px -10px ${color}`,
        filter: 'saturate(1.25)',
        transform: 'translateX(-2px)',
        offset: 0.18,
      },
      {transform: 'translateX(2px)', offset: 0.3},
      {transform: 'translateX(-1px)', offset: 0.42},
      {boxShadow: `0 0 0 0 transparent, inset 0 0 0 0 transparent`, filter: 'none', transform: 'translateX(0)'},
    ],
    {duration: 900, easing: 'cubic-bezier(.2,.7,.3,1)'}
  )
}

/** Carimbo pequeno ao salvar: bate, assenta e some. */
export function stampSaved(el) {
  if (!canAnimate(el)) return null
  return el.animate(
    [
      {opacity: 0, transform: 'rotate(-12deg) scale(1.9)'},
      {opacity: 1, transform: 'rotate(-7deg) scale(.95)', offset: 0.25},
      {opacity: 1, transform: 'rotate(-7deg) scale(1)', offset: 0.75},
      {opacity: 0, transform: 'rotate(-7deg) scale(1)'},
    ],
    {duration: 1400, easing: 'cubic-bezier(.2,1.3,.4,1)', fill: 'both'}
  )
}
