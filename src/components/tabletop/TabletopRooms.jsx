import {memo} from 'react'
import {DoorClosed, DoorOpen} from 'lucide-react'
import {boundsOf, roomContains, roomLabel, withPoints} from '../../lib/tabletop-rooms.js'
import './tabletop-rooms.css'

/* Salas no mapa. Jogador: a sala fechada onde ele não está vira um bloco escuro com as paredes
   e as portas desenhadas, por cima dos tokens. Mestre: contorno e etiqueta com o estado. */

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
        <g key={room.id}>
          <polygon points={shape(room)} vectorEffect="non-scaling-stroke" />
          {room.doors.map(([ax, ay, bx, by], index) => (
            <line key={index} x1={ax} y1={ay} x2={bx} y2={by} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
      ))}
    </svg>
  )
})

export const RoomOutlines = memo(function RoomOutlines({rooms, scene, players = []}) {
  if (!rooms.length) return null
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
        const [x1, y1, x2] = rectOf(room)
        // Quem já estava dentro quando a porta fechou continua lá e enxerga a sala.
        const inside = players.filter(token =>
          roomContains(pointsOf(room), Number(token.x) * scene.width, Number(token.y) * scene.height)
        ).length
        return (
          <span
            key={room.id}
            className={'tt-room-tag' + (room.closed ? ' is-closed' : '')}
            style={{
              left: ((x1 + x2) / 2 / scene.width) * 100 + '%',
              top: (y1 / scene.height) * 100 + '%',
            }}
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
