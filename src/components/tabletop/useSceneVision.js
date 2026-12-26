import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react'
import {
  NOISE_LIFETIME,
  SIGNAL_LIFETIME,
  blockersOf,
  compileWalls,
  createLightStore,
  createLiveSender,
  createView,
  doorsOf,
  onWall,
  sightBlocked,
  visionEnabled,
  visionPaused,
} from '../../lib/tabletop-vision.js'
import {reducedMotion, slideTime} from '../../lib/tabletop-token-motion.js'
import {publishedRooms, withPoints} from '../../lib/tabletop-rooms.js'

// Visão da cena: estado publicado, lanternas, portas, sinais e ruídos.
//
// Canal próprio, separado do de tokens: uma falha aqui cobre o mapa, mas não derruba o resto da
// Mesa. O Realtime só toca a campainha; o estado completo vem sempre de read_tabletop_vision.

const inUse = visionEnabled || visionPaused
const RETRY = [800, 2500, 6000, 15_000]
// O banco ainda não tem a migração: a Mesa segue como antes.
const missing = cause => ['PGRST202', '42883'].includes(cause?.code)
const EMPTY = []

function useVisionRecord({client, sceneId, userId, master, onNotice}) {
  const [state, setState] = useState({sceneId: '', status: 'loading', record: null})
  const reader = useRef(null),
    notice = useRef(onNotice)
  useEffect(() => {
    notice.current = onNotice
  }, [onNotice])
  useEffect(() => {
    if (!inUse || !sceneId) return
    let alive = true,
      started = false,
      running = false,
      again = false,
      joined = null,
      online = navigator.onLine !== false,
      attempts = 0,
      timer = 0,
      behind = false,
      latest = null
    const put = status => {
      if (alive) setState({sceneId, status, record: latest})
    }
    // Uma leitura por vez. Aviso que chega no meio pede outra no fim: a última sempre vence.
    const read = async () => {
      clearTimeout(timer)
      started = true
      if (running) {
        again = true
        return
      }
      running = true
      try {
        // O jogador lê as salas à parte, em todos os modos. O mestre relê as salas (com os nomes)
        // só quando a revisão muda; abrir e fechar porta ele calcula das paredes.
        const readRooms = () =>
          client.rpc('read_tabletop_rooms', {p_scene: sceneId}).abortSignal(AbortSignal.timeout(8000))
        const [{data, error}, playerRooms] = await Promise.all([
          client
            .rpc('read_tabletop_vision', {p_scene: sceneId, p_known: master && latest ? latest.revision : null})
            .abortSignal(AbortSignal.timeout(8000)),
          master ? null : readRooms(),
        ])
        if (error) throw error
        const rooms = master && data.walls ? await readRooms() : playerRooms
        if (rooms?.error && !missing(rooms.error)) throw rooms.error
        if (!alive) return
        attempts = 0
        if (!again) behind = false
        latest = master && !data.walls ? {...data, walls: latest?.walls ?? EMPTY, rooms: latest?.rooms ?? EMPTY} : data
        if (rooms) latest = {...latest, rooms: withPoints(rooms.data)}
        put(joined === false || !online ? 'offline' : 'ready')
      } catch (cause) {
        if (!alive) return
        if (missing(cause)) {
          put('absent')
          return
        }
        // Sem aviso pendente, o último estado lido ainda vale como "sem conexão".
        put(cause.code === '42501' ? 'denied' : latest && !behind ? 'offline' : 'failed')
        if (attempts < RETRY.length) timer = setTimeout(read, RETRY[attempts++])
      } finally {
        running = false
        if (again && alive) {
          again = false
          void read()
        }
      }
    }
    reader.current = () => {
      attempts = 0
      void read()
    }
    put('loading')
    const fallback = setTimeout(() => {
      if (alive && !started) void read()
    }, 180)
    const channel = client.channel('mesa-visao-' + sceneId + '-' + userId + '-' + crypto.randomUUID(), {
      config: {postgres_changes_options: {wait: true}},
    })
    for (const event of ['INSERT', 'UPDATE'])
      channel.on(
        'postgres_changes',
        {event, schema: 'public', table: 'tabletop_vision_signals', filter: 'scene_id=eq.' + sceneId},
        ({new: row}) => {
          if (!alive || row?.master !== master || (latest && Number(row.revision) <= latest.signal)) return
          behind = true
          reader.current()
        }
      )
    channel.on(
      'postgres_changes',
      {event: 'INSERT', schema: 'public', table: 'tabletop_vision_notices', filter: 'recipient_id=eq.' + userId},
      ({new: row}) => {
        if (alive && row?.scene_id === sceneId && row.payload) notice.current?.(row)
      }
    )
    channel.subscribe(status => {
      if (!alive) return
      joined = status === 'SUBSCRIBED'
      clearTimeout(fallback)
      if (joined) reader.current()
      else {
        put(latest ? 'offline' : 'loading')
        if (!started) void read()
      }
    })
    const lost = () => {
      online = false
      put(latest ? 'offline' : 'loading')
    }
    const back = () => {
      online = true
      reader.current()
    }
    window.addEventListener('offline', lost)
    window.addEventListener('online', back)
    return () => {
      alive = false
      reader.current = null
      clearTimeout(fallback)
      clearTimeout(timer)
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', back)
      void client.removeChannel(channel)
    }
  }, [client, sceneId, userId, master])
  const refresh = useCallback(() => reader.current?.(), [])
  // Estado de outra cena nunca vale para esta, nem por um quadro.
  return state.sceneId === sceneId ? {...state, refresh} : {sceneId, status: 'loading', record: null, refresh}
}

// Motivo para esconder tudo do jogador, ou '' quando o estado é confiável.
function coverReason(status, record, scene) {
  if (status === 'absent') return ''
  if (!record || status === 'failed' || status === 'denied') return status === 'ready' ? 'loading' : status
  if (record.mode === 'free') return ''
  if (visionPaused) return 'paused'
  if (status !== 'ready') return status
  if (!record.aligned || record.width !== scene?.width || record.height !== scene?.height) return 'map'
  return ''
}

// tokens: todos os da cena. droppedAt: ref com o lugar onde esta tela soltou cada um.
// preview: {token, record?} quando o mestre olha pela visão de um jogador. record traz o rascunho.
export default function useSceneVision({
  client,
  sceneId,
  scene,
  userId,
  master,
  ownToken,
  allies = EMPTY,
  tokens = EMPTY,
  droppedAt,
  preview,
  onMessage,
}) {
  const [pings, setPings] = useState(EMPTY),
    [noise, setNoise] = useState(null)
  const timers = useRef(new Set()),
    message = useRef(onMessage)
  useEffect(() => {
    message.current = onMessage
  }, [onMessage])
  const later = useCallback((action, delay) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      action()
    }, delay)
    timers.current.add(timer)
  }, [])
  const showPing = useCallback(
    (payload, mine) => {
      const ping = {id: crypto.randomUUID(), x: Number(payload.x), y: Number(payload.y), name: payload.name ?? '', mine}
      setPings(current => [...current.slice(-11), ping])
      later(() => setPings(current => current.filter(item => item.id !== ping.id)), SIGNAL_LIFETIME)
    },
    [later]
  )
  const onNotice = useCallback(
    ({id, kind, payload}) => {
      if (kind === 'signal') showPing(payload, false)
      else if (kind === 'door')
        message.current(payload.accepted ? 'O mestre abriu a porta.' : 'O mestre não abriu a porta.')
      else if (kind === 'noise') {
        setNoise({id, text: payload.text, sector: payload.sector})
        later(() => setNoise(current => (current?.id === id ? null : current)), NOISE_LIFETIME)
      }
    },
    [later, showPing]
  )
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending) clearTimeout(timer)
      pending.clear()
      setPings(EMPTY)
      setNoise(null)
    }
  }, [sceneId])

  const {status, record, refresh} = useVisionRecord({client, sceneId, userId, master, onNotice})
  const rpc = useCallback(
    async (name, args) => {
      const {data, error} = await client.rpc(name, args)
      if (error) throw error
      return data
    },
    [client]
  )
  // Última posição confirmada de cada token.
  const placed = useRef(new Map())
  const lightRoom = useRef(null),
    liveSender = useRef(null)
  const lights = useMemo(
    () =>
      createLightStore(
        async (id, light) => {
          await rpc('set_tabletop_light', {p_token: id, p_enabled: light.enabled, p_direction: light.direction})
          // Os outros jogadores veem a nova direção sem ler a cena de novo.
          liveSender.current?.drop(id)
          void lightRoom.current?.send?.({
            type: 'broadcast',
            event: 'luz',
            payload: {id, ...light, ...lightsRef.current?.at(id)},
          })
        },
        {
          onError: () => message.current('Não deu para salvar a lanterna. Tente de novo.'),
          home: id => placed.current.get(id),
          // Cada passo do gesto vai para os outros, espaçado. Nada disso é gravado.
          onLive: (id, light, spot) => liveSender.current?.push(id, {id, ...light, ...spot}),
        }
      ),
    // Uma guarda por cena: nada de outra cena vaza para esta.
    [rpc, sceneId] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const lightsRef = useRef(lights)
  lightsRef.current = lights
  useEffect(() => () => lights.flush(), [lights])
  useEffect(() => {
    if (record?.lights) lights.load(record.lights)
  }, [lights, record])

  const viewer = master ? preview?.token : ownToken
  const source = preview?.record ?? record
  const dark = inUse && Boolean(sceneId) && source?.mode === 'dark'
  // Canal leve só de lanternas: o giro e o arrasto ao vivo, e o valor final ao soltar. Não grava
  // nada além do que já grava. Na prévia o mestre gira uma cópia local, então nada sai daqui.
  const previewing = Boolean(preview)
  useEffect(() => {
    if (!dark) return
    const room = client.channel('mesa-visao-luz-' + sceneId, {config: {broadcast: {self: false, ack: false}}})
    room.on('broadcast', {event: 'luz'}, ({payload}) => {
      if (!payload || typeof payload.id !== 'string') return
      liveSender.current?.heard(payload.id)
      lights.receive(payload.id, payload)
    })
    room.subscribe()
    lightRoom.current = room
    const sender = previewing
      ? null
      : createLiveSender(payload => void room.send({type: 'broadcast', event: 'luz', payload}))
    liveSender.current = sender
    return () => {
      sender?.stop()
      if (liveSender.current === sender) liveSender.current = null
      if (lightRoom.current === room) lightRoom.current = null
      void client.removeChannel(room)
    }
  }, [client, sceneId, dark, lights, previewing])
  const width = scene?.width,
    height = scene?.height
  // Paredes iguais, polígono igual: uma lanterna girada por outra pessoa não refaz a conta.
  const shape = useMemo(() => (source && source.mode !== 'free' ? JSON.stringify(blockersOf(source)) : ''), [source])
  const geo = useMemo(
    () => (shape && width && height ? compileWalls(JSON.parse(shape), width, height) : null),
    [shape, width, height]
  )
  const covered = !inUse ? '' : master ? '' : coverReason(status, record, scene)
  const mode = source?.mode ?? 'free'
  const restricted = inUse && (covered ? true : mode !== 'free' && status !== 'absent')
  const masked = restricted && (!master || Boolean(preview))
  const observerId = viewer?.id ?? '',
    x = Number(viewer?.x),
    y = Number(viewer?.y)
  const range = source?.range,
    aperture = source?.aperture
  const stats = useRef({polygons: 0})
  // Posições dos outros jogadores. Só muda quando alguém anda, não quando gira.
  const allyKey = mode === 'dark' ? allies.map(item => item.id + ':' + item.x + ':' + item.y).join(' ') : ''
  const allyList = useMemo(
    () =>
      allyKey
        ? allyKey.split(' ').map(item => {
            const [id, ax, ay] = item.split(':')
            return {id, x: Number(ax), y: Number(ay)}
          })
        : EMPTY,
    [allyKey]
  )
  const view = useMemo(
    () =>
      masked
        ? createView({
            sceneId,
            mode,
            geo,
            observer: observerId ? {id: observerId, x, y} : null,
            allies: allyList,
            covered: covered || (geo ? '' : 'loading'),
            range,
            aperture,
            light: () => lights.shown(observerId),
            lightOf: id => lights.shown(id),
            at: id => lights.at(id),
            stats: stats.current,
          })
        : null,
    [masked, sceneId, mode, geo, observerId, x, y, allyList, covered, range, aperture, lights]
  )
  // O mestre também vê os feixes, com a cena inteira visível por baixo.
  const lit = master && !preview && restricted && mode === 'dark' && Boolean(geo) && record?.aligned
  const overview = useMemo(
    () =>
      lit
        ? createView({
            sceneId,
            mode,
            geo,
            allies: allyList,
            range,
            aperture,
            lightOf: id => lights.shown(id),
            at: id => lights.at(id),
            overview: true,
            stats: stats.current,
          })
        : null,
    [lit, sceneId, mode, geo, allyList, range, aperture, lights]
  )
  // Posição confirmada chegou. Se foi esta tela que moveu, a posição ao vivo perde a vez. Se foi
  // outra pessoa, no Escuro o token desliza até lá com a luz e a sombra junto. Fora do Escuro
  // quem desliza é o próprio TabletopToken.
  useLayoutEffect(() => {
    const before = placed.current,
      next = new Map(tokens.map(token => [token.id, {x: Number(token.x), y: Number(token.y)}]))
    placed.current = next
    for (const [id, to] of next) {
      const from = before.get(id)
      if (from?.x === to.x && from.y === to.y) continue
      const mine = droppedAt?.current.get(id)
      const local = mine && Math.hypot(mine.x - to.x, mine.y - to.y) < 0.001
      if (!from || mode !== 'dark' || local || reducedMotion()) lights.settle(id)
      else lights.slide(id, from, to, slideTime(lights.at(id) ?? from, to))
    }
  }, [tokens, mode, lights, droppedAt])
  // Arrastar o token leva a luz junto. A luz de um jogador para na parede: ele não espia o outro
  // lado só arrastando o marcador.
  const carry = useCallback(
    (token, spot) => {
      if (mode !== 'dark' || !geo || previewing) return
      // Sem lanterna, só interrompe o deslize que estivesse em andamento.
      if (token.id !== observerId && !allyList.some(ally => ally.id === token.id)) return lights.settle(token.id)
      if (spot && !master) {
        const tx = spot.x * geo.width,
          ty = spot.y * geo.height
        if (onWall(geo, tx, ty) || sightBlocked(geo, token.x * geo.width, token.y * geo.height, tx, ty)) return
      }
      lights.move(token.id, spot)
    },
    [mode, geo, previewing, observerId, allyList, master, lights]
  )
  // Salas valem em todos os modos, inclusive Livre.
  const rooms = useMemo(
    () => (!inUse || !source ? EMPTY : master ? publishedRooms(source) : (source.rooms ?? EMPTY)),
    [source, master]
  )
  // Em Livre o jogador recebe só as portas das salas (o servidor manda quando há sala).
  const doors = useMemo(
    () => (source && (restricted || rooms.length) ? doorsOf(source) : EMPTY),
    [source, restricted, rooms.length]
  )

  const signal = useCallback(
    async (px, py) => {
      if (!master) {
        if (record?.signals === false) return message.current('O mestre desligou os sinais nesta cena.')
        if (!view?.sees(px, py)) return message.current('Esse ponto está fora da sua visão.')
      }
      try {
        await rpc('send_tabletop_signal', {
          p_scene: sceneId,
          p_token: master ? null : observerId,
          p_x: px,
          p_y: py,
          p_action: crypto.randomUUID(),
        })
        showPing({x: px, y: py}, true)
        message.current('Sinal enviado a quem vê este ponto.')
      } catch (cause) {
        message.current(
          cause.code === '54000' ? 'Espere um instante antes de sinalizar de novo.' : 'Sinal não enviado.'
        )
      }
    },
    [master, record?.signals, view, rpc, sceneId, observerId, showPing]
  )
  const asked = useRef(new Map())
  const askDoor = useCallback(
    async door => {
      // O reenvio do mesmo pedido leva o mesmo número, então não vira um segundo pedido.
      const key = sceneId + door.id
      if (!asked.current.has(key)) asked.current.set(key, crypto.randomUUID())
      try {
        const reply = await rpc('request_tabletop_door', {
          p_token: observerId,
          p_door: door.id,
          p_action: asked.current.get(key),
        })
        asked.current.delete(key)
        message.current(reply.state === 'pending' ? 'Pedido enviado ao mestre.' : 'Essa porta já está resolvida.')
        refresh()
      } catch (cause) {
        if (cause.code) asked.current.delete(key)
        message.current(
          cause.code === '42501'
            ? 'Não dá para abrir essa porta daqui.'
            : cause.code === '54000'
              ? 'Espere um instante antes de pedir de novo.'
              : 'Pedido não enviado. Tente de novo.'
        )
      }
    },
    [rpc, observerId, sceneId, refresh]
  )
  return {
    available: inUse && status !== 'absent',
    paused: visionPaused,
    status,
    record,
    mode,
    restricted,
    view,
    overview,
    carry,
    lights,
    doors,
    rooms,
    pings,
    noise,
    refresh,
    rpc,
    signal,
    askDoor,
    reach: source?.reach ?? 0,
    // Barreiras atuais (paredes e portas fechadas), ou null em Livre.
    geo: restricted ? geo : null,
    asked: record?.asked ?? EMPTY,
    stats: stats.current,
  }
}

// Ids visíveis agora. Só causa render quando o conjunto muda, não a cada grau girado.
export function useSeen(view, lights, items, test) {
  const key = useSyncExternalStore(lights.subscribe, () =>
    view
      ? items
          .filter(item => test(view, item))
          .map(item => item.id)
          .join(' ')
      : ''
  )
  return useMemo(() => new Set(key ? key.split(' ') : []), [key])
}
export const useLight = (lights, id) => useSyncExternalStore(lights.subscribe, () => lights.get(id))
