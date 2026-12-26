// Modo presencial (TV dos jogadores), sem tela: flag, janela, leitura da projeção, comandos do mestre
// e enquadramento. A TV recebe só o que `read_presentation` devolve; o Realtime é uma campainha com
// um número de revisão e nunca leva dado de cena.
import {ambienceAllowed} from './scene-ambience.js'
import {errorMessage} from './utils.js'

// VITE_MODO_PRESENCIAL: "true" liga para todos; uma lista de ids liga só nessas campanhas.
export const presentationEnabled = campaignId => ambienceAllowed(import.meta.env?.VITE_MODO_PRESENCIAL, campaignId)

export const TV_PATH = /^\/campanhas\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/tv\/?$/i
export const tvPath = campaignId => `/campanhas/${campaignId}/tv`

// A Central dentro do Tabletop pede a janela de controle por este evento.
export const OPEN_PRESENTATION = 'mesa:abrir-presencial'

const windows = new Map()

/** Chame direto do clique, senão o navegador bloqueia. Devolve 'opened', 'focused' ou 'blocked'. */
export function openTv(campaignId, host = window) {
  const known = windows.get(campaignId)
  if (known && !known.closed) {
    known.focus()
    return 'focused'
  }
  const target = tvPath(campaignId)
  const opened = host.open('', 'mesa-tv-' + campaignId, 'popup=yes,width=1280,height=720,resizable=yes,scrollbars=no')
  if (!opened || opened.closed) return 'blocked'
  windows.set(campaignId, opened)
  let path = ''
  try {
    path = opened.location.pathname
  } catch {
    /* A janela navegou para outro site. */
  }
  // O endereço leva só o id da campanha: nada de token, senha ou cena.
  if (path !== target) opened.location.replace(target)
  opened.focus()
  return path === target ? 'focused' : 'opened'
}

// ---------------------------------------------------------------- enquadramento
export const FULL_MAP = Object.freeze({x: 0.5, y: 0.5, zoom: 1})
export const MAX_TV_ZOOM = 8
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const round = (value, unit) => Math.round(value * unit) / unit

export const tidyCamera = ({x, y, zoom}) => ({
  x: round(clamp(x, 0, 1), 1e4),
  y: round(clamp(y, 0, 1), 1e4),
  zoom: round(clamp(zoom, 1, MAX_TV_ZOOM), 1e3),
})
export const sameCamera = (a, b) => a.x === b.x && a.y === b.y && a.zoom === b.zoom

/** Zoom 1 mostra o mapa inteiro em qualquer tela. A borda do mapa nunca entra para dentro da TV. */
export function cameraFrame(camera, scene, viewport) {
  const fit = Math.max(0, Math.min(viewport.width / scene.width, viewport.height / scene.height))
  const shift = (center, size, view) => {
    const room = Math.max(0, (size * fit * camera.zoom - view) / 2)
    return clamp((0.5 - center) * size * fit * camera.zoom, -room, room)
  }
  return {
    fit,
    zoom: camera.zoom,
    x: shift(camera.x, scene.width, viewport.width) || 0,
    y: shift(camera.y, scene.height, viewport.height) || 0,
  }
}

/** Arrasto e roda sobre a prévia, com medidas em pixels da TV. */
export function panCamera(camera, scene, viewport, dx, dy) {
  const frame = cameraFrame(camera, scene, viewport)
  const at = (shift, move, size) => 0.5 - (shift + move) / (size * frame.fit * frame.zoom)
  const next = {...camera, x: at(frame.x, dx, scene.width), y: at(frame.y, dy, scene.height)}
  return settle(next, scene, viewport)
}
export function zoomCamera(camera, scene, viewport, factor, at = {x: viewport.width / 2, y: viewport.height / 2}) {
  const before = cameraFrame(camera, scene, viewport),
    zoom = clamp(camera.zoom * factor, 1, MAX_TV_ZOOM),
    ax = at.x - viewport.width / 2,
    ay = at.y - viewport.height / 2,
    ratio = zoom / camera.zoom
  const center = (shift, anchor, size) => 0.5 - (anchor - (anchor - shift) * ratio) / (size * before.fit * zoom)
  return settle({zoom, x: center(before.x, ax, scene.width), y: center(before.y, ay, scene.height)}, scene, viewport)
}
/** O menor zoom em que o mapa cobre a tela inteira, sem faixas pretas. */
export function fillZoom(scene, viewport) {
  const wide = viewport.width / scene.width,
    tall = viewport.height / scene.height
  return clamp(Math.max(wide, tall) / Math.min(wide, tall), 1, MAX_TV_ZOOM)
}
// Guarda o centro que a tela mostra de verdade: arrastar contra a borda não acumula sobra.
function settle(camera, scene, viewport) {
  const frame = cameraFrame(camera, scene, viewport)
  const center = (shift, size) => 0.5 - shift / (size * frame.fit * frame.zoom)
  return tidyCamera({zoom: camera.zoom, x: center(frame.x, scene.width), y: center(frame.y, scene.height)})
}

// ---------------------------------------------------------------- leitura
const isView = data =>
  typeof data?.active === 'boolean' &&
  Number.isSafeInteger(data.revision) &&
  (!data.active || (typeof data.session === 'string' && typeof data.blackout === 'boolean'))
const isControl = data => data?.active === false || (data?.active === true && Number.isSafeInteger(data.control))

const RETRY = [1000, 2000, 5000, 10000, 20000, 30000]
export const CHECK_EVERY = 60_000

/**
 * Lê a projeção (`view`) e, para o mestre, o estado de controle (`control`), e relê quando a campainha
 * toca. Uma leitura por vez: avisos em rajada viram uma leitura a mais, não uma por aviso. Resposta de
 * revisão menor que a mostrada é descartada. Sem rede, a última imagem fica até a sessão vencer.
 */
export function createPresentationFeed({
  client,
  campaignId,
  onChange,
  view: wantsView = true,
  control: wantsControl = false,
  clock = globalThis,
  now = () => Date.now(),
}) {
  let state = {status: 'loading', view: null, control: null, revision: 0},
    closed = false,
    running = false,
    again = false,
    failures = 0,
    retry = null,
    lease = null,
    draft
  const emit = patch => {
    if (closed) return
    state = {...state, ...patch}
    onChange(state)
  }
  const rpc = async name => {
    const {data, error} = await client.rpc(name, {p_campaign: campaignId})
    if (error) throw error
    return data
  }

  // Vencimento da sessão vale mesmo sem rede: a TV não fica com a cena de ontem.
  function watchLease(expires) {
    clock.clearTimeout(lease)
    lease = null
    const left = Date.parse(expires) - now()
    if (!Number.isFinite(left)) return
    lease = clock.setTimeout(() => (left > 2 ** 31 - 1 ? watchLease(expires) : expire()), clamp(left, 0, 2 ** 31 - 1))
  }
  function expire() {
    emit({view: state.view && {active: false, revision: state.view.revision}, control: null})
    void refresh()
  }

  function accept(view, control) {
    const patch = {status: 'online'}
    if (wantsView && isView(view) && view.revision >= (state.view?.revision ?? 0)) patch.view = view
    if (wantsControl && isControl(control)) {
      const known = state.control
      const older =
        control.active &&
        known?.active &&
        (control.revision < known.revision || (control.revision === known.revision && control.control < known.control))
      if (!older) patch.control = control
    }
    patch.revision = Math.max(state.revision, view?.revision ?? 0, control?.revision ?? 0)
    const current = (patch.view ?? state.view)?.expires_at ?? (patch.control ?? state.control)?.expires_at
    watchLease(current)
    emit(patch)
  }

  async function refresh() {
    if (closed) return
    if (running) {
      again = true
      return
    }
    running = true
    clock.clearTimeout(retry)
    retry = null
    try {
      const [view, control] = await Promise.all([
        wantsView ? rpc('read_presentation') : null,
        wantsControl ? rpc('read_presentation_control') : null,
      ])
      if (closed) return
      if ((wantsView && !isView(view)) || (wantsControl && !isControl(control))) throw new Error('Resposta inválida')
      failures = 0
      accept(view, control)
    } catch (cause) {
      if (closed) return
      // Acesso retirado: some na hora, sem esperar o vencimento.
      if (cause?.code === '42501' || cause?.code === 'PGRST301') {
        clock.clearTimeout(lease)
        emit({status: 'denied', view: null, control: null})
      } else emit({status: 'offline'})
      retry = clock.setTimeout(() => void refresh(), RETRY[Math.min(failures++, RETRY.length - 1)])
    } finally {
      running = false
      if (again) {
        again = false
        void refresh()
      }
    }
  }

  const channel = client.channel('mesa-presencial-' + campaignId + '-' + crypto.randomUUID(), {
    config: {postgres_changes_options: {wait: true}},
  })
  channel.on(
    'postgres_changes',
    {event: '*', schema: 'public', table: 'campaign_presentation_signals', filter: 'campaign_id=eq.' + campaignId},
    event => {
      const revision = Number(event?.new?.revision)
      const fresh = draft !== event?.new?.draft
      draft = event?.new?.draft
      // Aviso repetido ou atrasado não custa uma leitura. O painel também quer saber de rascunho novo.
      const known = Math.min(wantsView ? (state.view?.revision ?? -1) : Infinity, state.revision)
      if (Number.isSafeInteger(revision) && revision <= known && !(wantsControl && fresh)) return
      void refresh()
    }
  )
  let joined = false
  channel.subscribe(status => {
    if (closed) return
    if (status === 'SUBSCRIBED') {
      joined = true
      void refresh()
    } else if (joined && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')) emit({status: 'offline'})
  })
  // Rede de segurança: aviso perdido, conta trocada ou acesso retirado sem evento.
  const check = clock.setInterval(() => void refresh(), CHECK_EVERY)
  const online = () => void refresh()
  globalThis.window?.addEventListener('online', online)
  void refresh()

  return {
    refresh,
    /** Resposta de um comando do mestre: vale como leitura, sem esperar a campainha. */
    adopt(control) {
      accept(null, control)
      if (wantsView) void refresh()
    },
    close() {
      closed = true
      clock.clearTimeout(retry)
      clock.clearTimeout(lease)
      clock.clearInterval(check)
      globalThis.window?.removeEventListener('online', online)
      void client.removeChannel(channel)
    },
  }
}

// ---------------------------------------------------------------- confirmação da TV
export const SEEN_EVERY = 20_000
export const SEEN_LIFE = 45_000
export const STEER_EVERY = 90
export const STEER_LIFE = 1500

/**
 * A TV conta ao mestre qual revisão está na tela e o tamanho dela. Canal com o id da sessão, que só o
 * mestre da campanha recebe. Leva números, nunca conteúdo: serve de confirmação, não de autorização.
 * No sentido contrário vai só o enquadramento durante o gesto do mestre; o valor final é o gravado.
 */
export function createTvLink({client, session, onSeen, onCamera, clock = globalThis, now = () => Date.now()}) {
  const me = crypto.randomUUID()
  let last = null,
    ready = false,
    camera = null,
    steer = null
  const room = client.channel('mesa-tv-' + session, {config: {broadcast: {self: false, ack: false}}})
  const send = (event, payload) => ready && void room.send({type: 'broadcast', event, payload})
  const tell = () => last && send('visto', {...last, tv: me})
  room.on('broadcast', {event: 'visto'}, ({payload}) => {
    if (!onSeen || typeof payload?.tv !== 'string') return
    const {tv, revision, width, height} = payload
    if (![revision, width, height].every(Number.isSafeInteger) || width < 1 || height < 1) return
    onSeen({tv, revision, width, height, at: now()})
  })
  room.on('broadcast', {event: 'quem'}, tell)
  room.on('broadcast', {event: 'camera'}, ({payload}) => {
    if (onCamera && [payload?.x, payload?.y, payload?.zoom].every(Number.isFinite)) onCamera(tidyCamera(payload))
  })
  room.subscribe(status => {
    ready = status === 'SUBSCRIBED'
    if (!ready) return
    if (onSeen) send('quem', {})
    else tell()
  })
  const beat = onSeen ? null : clock.setInterval(tell, SEEN_EVERY)
  // O primeiro passo sai na hora, os seguintes espaçados, e o último sempre sai.
  const pass = () => {
    steer = null
    if (!camera) return
    send('camera', camera)
    camera = null
    steer = clock.setTimeout(pass, STEER_EVERY)
  }
  return {
    steer(value) {
      camera = tidyCamera(value)
      if (!steer) pass()
    },
    seen(value) {
      if (last && last.revision === value.revision && last.width === value.width && last.height === value.height) return
      last = value
      tell()
    },
    close() {
      clock.clearInterval(beat)
      clock.clearTimeout(steer)
      void client.removeChannel(room)
    },
  }
}

// ---------------------------------------------------------------- comandos do mestre
const PROBLEM = {
  40001: 'A TV mudou em outra janela sua. O painel já mostra o estado atual; confira e repita.',
  P0002: 'A sessão presencial terminou. Inicie outra para continuar.',
  42501: 'Só o mestre da campanha controla a TV.',
}

/**
 * Um comando por vez, sempre com a revisão que o painel conhece. O enquadramento espera o gesto parar e
 * só o último valor é gravado. Escrita sem resposta não é repetida: uma leitura diz como ficou.
 */
export function createPresentationCommands({
  client,
  campaignId,
  getControl,
  adopt,
  refresh,
  onState,
  clock = globalThis,
}) {
  let queue = Promise.resolve(),
    waiting = 0,
    camera = null,
    timer = null,
    closed = false,
    issue = ''
  const tell = () => !closed && onState({busy: waiting > 0, issue, camera})

  function run(name, args = {}, {guarded = true} = {}) {
    waiting++
    issue = ''
    tell()
    const job = queue.then(async () => {
      try {
        const known = guarded ? {p_control: getControl()?.control ?? 0} : {}
        const {data, error} = await client.rpc(name, {p_campaign: campaignId, ...known, ...args})
        if (error) throw error
        adopt(data)
        return true
      } catch (cause) {
        issue = PROBLEM[cause?.code] ?? 'A TV não confirmou: ' + errorMessage(cause)
        await refresh()
        return false
      } finally {
        waiting--
        tell()
      }
    })
    queue = job
    return job
  }
  async function flush() {
    clock.clearTimeout(timer)
    timer = null
    const sent = camera
    if (!sent) return true
    const done = await run('set_presentation', {p_patch: {camera: sent}})
    // Outro gesto começou durante a gravação: o valor dele continua valendo.
    if (camera === sent) camera = null
    tell()
    return done
  }
  return {
    start: () => run('start_presentation', {}, {guarded: false}),
    end: () => {
      clock.clearTimeout(timer)
      camera = null
      return run('end_presentation', {}, {guarded: false})
    },
    async publish(scene, frame) {
      clock.clearTimeout(timer)
      camera = null
      return run('publish_presentation', {p_scene: scene, p_camera: tidyCamera(frame)})
    },
    set: patch => run('set_presentation', {p_patch: patch}),
    frame(next) {
      camera = tidyCamera(next)
      clock.clearTimeout(timer)
      timer = clock.setTimeout(() => void flush(), 250)
      tell()
    },
    flush,
    close() {
      closed = true
      clock.clearTimeout(timer)
    },
  }
}

export const HUD_STYLES = [
  ['none', 'Só o mapa'],
  ['compact', 'Compacto'],
  ['full', 'Completo'],
]
