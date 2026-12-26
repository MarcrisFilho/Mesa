import {useEffect, useMemo, useRef} from 'react'
import {DEFAULT_LIGHT, createLightStore} from '../../lib/tabletop-vision.js'

const nothing = async () => {}
const same = (a, b) => a.enabled === b.enabled && a.direction === b.direction

/**
 * Lanternas da cena no ar. O valor de verdade vem na projeção; enquanto o jogador gira, os passos chegam
 * pelo mesmo canal que já os leva ao mestre. Só gira a lanterna de quem a projeção já mostra, e só a
 * direção: posição, cena e o que cada um vê continuam vindo do servidor. `live` falso ignora os passos.
 */
export default function useLiveLanterns({client, scene, live}) {
  const sceneId = scene?.id ?? '',
    dark = scene?.mode === 'dark' && !scene.covered
  const store = useMemo(() => createLightStore(nothing), [sceneId]) // eslint-disable-line react-hooks/exhaustive-deps -- uma guarda por cena
  const players = useRef(new Set()),
    known = useRef({store: null, live: false, lights: {}})
  useEffect(() => {
    const ids = dark ? scene.tokens.filter(token => token.player).map(token => token.id) : []
    players.current = new Set(ids)
    const before = known.current
    const kept = before.store === store && before.live && live
    const lights = Object.fromEntries(ids.map(id => [id, scene.lights?.[id] ?? DEFAULT_LIGHT]))
    known.current = {store, live, lights}
    // Outra parte da cena mudou no meio do giro: a direção gravada, ainda antiga, não volta para trás.
    store.load(
      Object.fromEntries(
        ids.map(id => [
          id,
          kept && before.lights[id] && same(before.lights[id], lights[id]) ? store.get(id) : lights[id],
        ])
      )
    )
  }, [store, scene, dark, live])
  useEffect(() => {
    if (!dark || !live) return
    const room = client.channel('mesa-visao-luz-' + sceneId, {config: {broadcast: {self: false, ack: false}}})
    room.on('broadcast', {event: 'luz'}, ({payload}) => {
      if (!players.current.has(payload?.id)) return
      const {id, enabled, direction, ms} = payload
      store.receive(id, {enabled, direction, ms})
    })
    room.subscribe()
    return () => void client.removeChannel(room)
  }, [client, sceneId, dark, live, store])
  return dark ? store : null
}
