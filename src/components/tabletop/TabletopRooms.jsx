import {memo} from 'react'
import {DoorClosed, DoorOpen} from 'lucide-react'
import {areaOf, boundsOf, roomContains, roomLabel, withPoints} from '../../lib/tabletop-rooms.js'
import './tabletop-rooms.css'

/* Salas no mapa. Jogador: a sala fechada onde ele não está vira um bloco escuro, sem contorno nem
   marca de porta, por cima dos tokens. Mestre: contorno e etiqueta com o estado. */

const pointsOf = room => room.points ?? withPoints([room])[0].points
const shape = room => pointsOf(room).join(' ')
const rectOf = room => room.rect ?? boundsOf(pointsOf(room))

// Sala oculta dentro de outra oculta não é desenhada: o jogador não descobre que há um quarto lá.
const within = (room, other) => pointsOf(room).every(([x, y]) => roomContains(pointsOf(other), x, y))
const outermost = rooms =>
  rooms.filter(
    (room, n) => !rooms.some((other, m) => m !== n && within(room, other) && (m < n || !within(other, room)))
  )

export const RoomCovers = memo(function RoomCovers({rooms: hidden, scene}) {
  const rooms = outermost(hidden)
  if (!rooms.length) return null
  return (
    <svg
      className="tt-rooms is-cover"
      viewBox={'0 0 ' + scene.width + ' ' + scene.height}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {rooms.map(room => (
        <polygon key={room.id} points={shape(room)} />
      ))}
    </svg>
  )
})

// Etiqueta no alto da sala. Sala que envolve outras (o hospital) vai para baixo quando a etiqueta
// bateria na de uma sala de dentro encostada no mesmo alto.
function tagSpots(rooms, scene) {
  const spots = new Map()
  const placed = []
  const sized = rooms.map(room => ({room, rect: rectOf(room), area: Math.abs(areaOf(pointsOf(room)))}))
  for (const {room, rect} of [...sized].sort((a, b) => a.area - b.area)) {
    const [x1, y1, x2, y2] = rect
    const left = (x1 + x2) / 2
    const clash = top =>
      placed.some(
        item => Math.abs(item.left - left) < scene.width * 0.12 && Math.abs(item.top - top) < scene.height * 0.04
      )
    const below = clash(y1) && !clash(y2)
    const spot = {left, top: below ? y2 : y1, below}
    spots.set(room.id, spot)
    placed.push(spot)
  }
  return spots
}

// Jogadores por sala: cada um conta só na menor sala que o contém.
function countInside(rooms, players, scene) {
  const counts = new Map()
  const sized = rooms.map(room => ({room, area: Math.abs(areaOf(pointsOf(room)))})).sort((a, b) => a.area - b.area)
  for (const token of players) {
    const x = Number(token.x) * scene.width,
      y = Number(token.y) * scene.height
    const home = sized.find(({room}) => roomContains(pointsOf(room), x, y))
    if (home) counts.set(home.room.id, (counts.get(home.room.id) ?? 0) + 1)
  }
  return counts
}

export const RoomOutlines = memo(function RoomOutlines({rooms, scene, players = []}) {
  if (!rooms.length) return null
  const tags = tagSpots(rooms, scene)
  const counts = countInside(rooms, players, scene)
  return (
    <div className="tt-rooms is-master" aria-label="Salas desta cena">
      <svg viewBox={'0 0 ' + scene.width + ' ' + scene.height} preserveAspectRatio="none" aria-hidden="true">
        {rooms.map(room => (
          <polygon
            key={room.id}
            points={shape(room)}
            className={room.closed ? 'is-closed' : 'is-open'}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {rooms.map(room => {
        const Icon = room.closed ? DoorClosed : DoorOpen
        const {left, top, below} = tags.get(room.id)
        // Quem já estava dentro quando a porta fechou continua lá e enxerga a sala. Cada jogador
        // conta só na menor sala em que está.
        const inside = counts.get(room.id) ?? 0
        return (
          <span
            key={room.id}
            className={'tt-room-tag' + (room.closed ? ' is-closed' : '') + (below ? ' is-below' : '')}
            style={{left: (left / scene.width) * 100 + '%', top: (top / scene.height) * 100 + '%'}}
          >
            <Icon size={12} aria-hidden="true" />
            {roomLabel(rooms, room.id)}
            {room.closed ? ', fechada' : ', aberta'}
            {inside > 0 && ` · ${inside} ${inside === 1 ? 'jogador' : 'jogadores'} dentro`}
          </span>
        )
      })}
    </div>
  )
})
