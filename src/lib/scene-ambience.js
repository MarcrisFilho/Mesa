// Ambiente da cena (período e clima), sem tela: regras, leitura, gravação e a prévia do mestre.
// O servidor guarda só três valores e a revisão por cena. A chuva é desenhada em cada aparelho
// (rain-engine.js) e nunca passa pela rede.
import {errorMessage} from './utils.js'

export const PERIODS = [
  ['original', 'Original'],
  ['day', 'Dia'],
  ['dusk', 'Entardecer'],
  ['night', 'Noite'],
]
export const WEATHERS = [
  ['clear', 'Limpo'],
  ['rain', 'Chuva'],
  ['fog', 'Neblina'],
]
export const LEVELS = [
  [1, 'Leve'],
  [2, 'Média'],
  [3, 'Forte'],
]
export const NEUTRAL = Object.freeze({period: 'original', weather: 'clear', level: 0})
const RETRY = [2000, 8000]

// VITE_AMBIENTE_CENA: "true" liga para todos; uma lista de ids liga só nessas campanhas.
export function ambienceAllowed(flag, campaignId) {
  if (flag === 'true') return true
  return (
    Boolean(campaignId) &&
    String(flag ?? '')
      .split(/[\s,]+/)
      .includes(campaignId)
  )
}
export const ambienceEnabled = campaignId => ambienceAllowed(import.meta.env?.VITE_AMBIENTE_CENA, campaignId)

const has = (list, key) => list.some(([value]) => value === key)
const labelOf = (list, key) => list.find(([value]) => value === key)[1]
export const sameAmbience = (a, b) => a.period === b.period && a.weather === b.weather && a.level === b.level

/** Linha do servidor conferida campo a campo, ou null. */
export function readAmbience(row, sceneId) {
  if (row?.scene_id !== sceneId || !Number.isSafeInteger(row.revision) || row.revision < 1) return null
  const {revision, period, weather, level} = row
  if (!has(PERIODS, period) || !has(WEATHERS, weather)) return null
  if (weather === 'clear' ? level !== 0 : !has(LEVELS, level)) return null
  return {revision, period, weather, level}
}

export function describeAmbience({period, weather, level}) {
  const strength = weather === 'clear' ? '' : ' ' + labelOf(LEVELS, level).toLowerCase()
  return labelOf(PERIODS, period) + ' · ' + labelOf(WEATHERS, weather) + strength
}

/**
 * Estado de uma cena aberta. `confirmed` só muda com valor do servidor mais novo; `draft` é a prévia
 * local do mestre. Trocar de cena fecha este e abre outro, então resposta atrasada não tem onde cair.
 */
export function createSceneAmbience({client, sceneId, onChange, clock = globalThis}) {
  let saved = null,
    accepted = 0,
    loaded = false,
    open = false,
    draft = null,
    base = 0,
    saving = false,
    issue = '',
    reading = 0,
    timer = null,
    closed = false

  const revision = () => saved?.revision ?? 0
  const confirmed = () => (saved ? {period: saved.period, weather: saved.weather, level: saved.level} : NEUTRAL)
  function emit() {
    if (closed) return
    const current = confirmed()
    if (draft && !saving && base !== revision() && sameAmbience(draft, current)) draft = null
    const shown = draft ?? current,
      dirty = !sameAmbience(shown, current)
    onChange({
      sceneId,
      loaded,
      open,
      confirmed: current,
      revision: revision(),
      shown,
      draft: open ? shown : null,
      dirty,
      conflict: dirty && base !== revision() && !saving,
      saving,
      issue,
    })
  }
  // Resposta da gravação, evento e leitura passam por aqui, em qualquer ordem.
  function accept(row) {
    if (row.revision <= revision()) return
    saved = row
    accepted++
  }

  async function reload(attempt = 0) {
    const request = ++reading,
      seen = accepted
    clock.clearTimeout(timer)
    timer = null
    try {
      const {data, error} = await client
        .from('tabletop_scene_environment')
        .select('scene_id,revision,period,weather,level')
        .eq('scene_id', sceneId)
        .maybeSingle()
      if (error) throw error
      if (closed) return
      const row = readAmbience(data, sceneId)
      if (row) accept(row)
      // Sem linha legível e nada mais novo no meio do caminho: cena antiga ou acesso retirado.
      else if (!data && seen === accepted) saved = null
      loaded = true
    } catch {
      if (closed || request !== reading) return
      // Fica o último valor confirmado. Duas novas tentativas; depois, só reconexão ou evento.
      if (attempt < RETRY.length) timer = clock.setTimeout(() => void reload(attempt + 1), RETRY[attempt])
      return
    }
    emit()
  }

  return {
    reload: () => reload(),
    notify(event) {
      if (closed) return
      const hint = event?.new
      if (hint?.scene_id && hint.scene_id !== sceneId) return
      const row = event?.errors?.length ? null : readAmbience(hint, sceneId)
      if (!row) return void reload()
      if (row.revision <= revision()) return
      accept(row)
      emit()
    },
    open() {
      open = true
      issue = ''
      if (!loaded) void reload()
      emit()
    },
    cancel() {
      open = false
      draft = null
      issue = ''
      emit()
    },
    edit(patch) {
      if (!open || !loaded || saving) return
      if (!draft) base = revision()
      const next = {...(draft ?? confirmed()), ...patch}
      next.level = next.weather === 'clear' ? 0 : next.level || 2
      draft = next
      issue = ''
      emit()
    },
    restore() {
      this.edit(NEUTRAL)
    },
    /** `seen` é a revisão que estava na tela de quem clicou. Devolve true quando a cena ficou como pedido. */
    async apply(seen = revision()) {
      if (closed || saving || !draft || sameAmbience(draft, confirmed())) return false
      const sent = draft
      saving = true
      issue = ''
      emit()
      let done = false
      try {
        const {data, error} = await client.rpc('save_tabletop_scene_environment', {
          p_scene: sceneId,
          p_revision: seen,
          p_period: sent.period,
          p_weather: sent.weather,
          p_level: sent.level,
        })
        if (error) throw error
        const row = readAmbience(data, sceneId)
        if (row) accept(row)
        else await reload()
        done = true
      } catch (error) {
        // Sem repetir a escrita: ela pode ter chegado. Uma leitura diz como a cena ficou.
        if (closed) return false
        await reload()
        done = error?.code !== '40001' && revision() > seen && sameAmbience(sent, confirmed())
        if (!done && error?.code !== '40001')
          issue = error?.code
            ? 'Não aplicou: ' + errorMessage(error)
            : 'Não foi possível confirmar com o servidor. A cena não mudou aqui; tente aplicar de novo.'
      }
      saving = false
      if (done) {
        draft = null
        open = false
      }
      emit()
      return done && !closed
    },
    close() {
      closed = true
      clock.clearTimeout(timer)
    },
  }
}

/** Retângulo da chuva: posição em medidas do mapa, tamanho em pixels de tela. Null se nada aparece. */
export function rainFrame(viewport, world, {x, y, zoom}) {
  if (!(viewport.width > 0 && viewport.height > 0 && world.width > 0 && world.height > 0 && zoom > 0)) return null
  const axis = (view, size, shift) => {
    const length = Math.min(view, size * zoom),
      start = size / 2 - (view / 2 + shift) / zoom
    if (start >= size || start + view / zoom <= 0) return null
    return [Math.min(Math.max(start, 0), size - length / zoom), length]
  }
  const across = axis(viewport.width, world.width, x),
    down = axis(viewport.height, world.height, y)
  return across && down ? {left: across[0], top: down[0], width: across[1], height: down[1]} : null
}

// Preferência de cada aparelho: não vai para o servidor nem entra na revisão da cena.
export const QUALITIES = [
  ['auto', 'Automático'],
  ['eco', 'Econômico'],
  ['static', 'Sem animação'],
]
const QUALITY_KEY = 'mesa:tt-ambiente-v1'
export function readQuality() {
  try {
    const value = localStorage.getItem(QUALITY_KEY)
    return has(QUALITIES, value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}
export function storeQuality(value) {
  try {
    localStorage.setItem(QUALITY_KEY, value)
  } catch {
    // Sem armazenamento local: vale só nesta aba.
  }
}
