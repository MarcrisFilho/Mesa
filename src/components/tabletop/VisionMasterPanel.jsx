import {useState} from 'react'
import {BrickWall, Crosshair, Ear, Eye, Radar} from 'lucide-react'
import {VISION_MODES, doorLabel} from '../../lib/tabletop-vision.js'

/* Controles do mestre durante a sessão. Editar paredes fica no editor, que só baixa quando abre. */
export default function VisionMasterPanel({
  vision,
  scene,
  players,
  previewId,
  onPreview,
  onEdit,
  onLocateDoor,
  picking,
  onPickNoise,
  noiseText,
  onNoiseText,
  showDoors,
  onShowDoors,
  onMessage,
}) {
  const [busy, setBusy] = useState(false),
    [leaving, setLeaving] = useState(false)
  const {record, rpc, refresh, paused} = vision
  const act = async (name, args) => {
    setBusy(true)
    try {
      await rpc(name, {p_scene: scene.id, ...args})
      refresh()
    } catch {
      onMessage('A mudança não foi salva. Confira a conexão e tente de novo.')
    } finally {
      setBusy(false)
    }
  }
  if (!record)
    return (
      <section className="tt-vision-panel">
        <h3>Visão e luz</h3>
        <p className="hint">
          {vision.status === 'failed' ? 'A configuração de visão não carregou.' : 'Carregando a visão da cena…'}
        </p>
        {vision.status === 'failed' && (
          <button type="button" className="btn btn-outline" onClick={refresh}>
            Tentar de novo
          </button>
        )}
      </section>
    )
  const {mode} = record
  const restricted = mode !== 'free'
  // Sala fechada vale até em Livre: as portas e o "Ver como" continuam úteis.
  const rooms = vision.rooms?.length ?? 0
  const choose = next => {
    if (next === mode) return setLeaving(false)
    if (next === 'free') return setLeaving(true)
    void act('set_tabletop_vision_live', {p_mode: next})
  }
  return (
    <section className="tt-vision-panel" aria-label="Visão e luz">
      <h3>Visão e luz</h3>
      <div className="tt-vision-modes" role="group" aria-label="Modo de visão dos jogadores">
        {VISION_MODES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            disabled={busy || (paused && key !== 'free')}
            onClick={() => choose(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="hint">{VISION_MODES.find(([key]) => key === mode)[2]}</p>
      {leaving && restricted && (
        <div className="tt-vision-warning" role="alert">
          <p>Em Livre, todos os jogadores passam a ver o mapa inteiro.</p>
          <button
            type="button"
            className="is-strong"
            disabled={busy}
            onClick={() => {
              setLeaving(false)
              void act('set_tabletop_vision_live', {p_mode: 'free'})
            }}
          >
            Mostrar o mapa inteiro
          </button>
          <button type="button" onClick={() => setLeaving(false)}>
            Manter {mode === 'dark' ? 'Escuro' : 'Claro'}
          </button>
        </div>
      )}
      {paused ? (
        <p className="tt-vision-warning">
          A visão está pausada neste site. Cenas em Claro ou Escuro ficam cobertas para os jogadores.
        </p>
      ) : (
        <>
          {!record.aligned && (
            <p className="tt-vision-warning" role="alert">
              O mapa mudou depois das paredes. Os jogadores veem a tela coberta até você abrir o editor, conferir e
              publicar.
            </p>
          )}
          <div className="tt-tool-list">
            <button type="button" onClick={onEdit}>
              <BrickWall size={16} aria-hidden="true" />
              {record.walls.length ? `Editar paredes (${record.walls.length})` : 'Desenhar paredes'}
            </button>
          </div>
          <label className="tt-vision-field">
            <span>
              <Eye size={15} aria-hidden="true" /> Ver como
            </span>
            <select
              className="form-select"
              value={previewId}
              disabled={!restricted && !rooms}
              onChange={event => onPreview(event.target.value)}
            >
              <option value="">Minha visão de mestre</option>
              {players.map(token => (
                <option key={token.id} value={token.id}>
                  {token.display_name}
                </option>
              ))}
            </select>
          </label>
          {!restricted && rooms ? (
            <p className="hint">Em Livre os jogadores veem tudo, menos as salas fechadas.</p>
          ) : !restricted ? (
            <p className="hint">Em Livre não há o que prever: todos veem tudo.</p>
          ) : !players.length ? (
            <p className="hint">Nenhum token de jogador visível nesta cena. Quem não tem token vê a tela coberta.</p>
          ) : null}
          {(restricted || rooms > 0) && vision.doors.length > 0 && (
            <div className="tt-vision-list" role="group" aria-label="Portas">
              <label className="tt-check">
                <input type="checkbox" checked={showDoors} onChange={event => onShowDoors(event.target.checked)} />
                Mostrar portas no mapa
              </label>
              {vision.doors.map(door => {
                const secret = record.walls.find(item => item.id === door.id)?.secret
                const name = doorLabel(vision.doors, door.id)
                return (
                  <div key={door.id}>
                    <button type="button" className="tt-vision-name" onClick={() => onLocateDoor(door.id)}>
                      {name}
                      <small>
                        {door.open ? 'aberta' : 'fechada'}
                        {secret && (door.secret ? ' · secreta' : ' · revelada')}
                      </small>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={(door.open ? 'Fechar ' : 'Abrir ') + name}
                      onClick={() => void act('set_tabletop_door', {p_door: door.id, p_open: !door.open})}
                    >
                      {door.open ? 'Fechar' : 'Abrir'}
                    </button>
                    {secret && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={(door.secret ? 'Revelar ' : 'Esconder ') + name}
                        onClick={() => void act('set_tabletop_door', {p_door: door.id, p_revealed: door.secret})}
                      >
                        {door.secret ? 'Revelar' : 'Esconder'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {restricted && (
            <label className="tt-check">
              <input
                type="checkbox"
                checked={record.signals}
                disabled={busy}
                onChange={event => void act('set_tabletop_vision_live', {p_signals: event.target.checked})}
              />
              <Radar size={15} aria-hidden="true" /> Jogadores podem sinalizar pontos que enxergam
            </label>
          )}
          {scene.status === 'active' && (
            <div className="tt-vision-noise">
              <label className="tt-vision-field">
                <span>
                  <Ear size={15} aria-hidden="true" /> Ruído
                </span>
                <input
                  maxLength={160}
                  value={noiseText}
                  placeholder="Algo arranha a madeira"
                  onChange={event => onNoiseText(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn-outline"
                aria-pressed={picking}
                disabled={!noiseText.trim()}
                onClick={onPickNoise}
              >
                <Crosshair size={15} aria-hidden="true" /> {picking ? 'Clique no mapa' : 'Escolher origem'}
              </button>
              <p className="hint">Cada jogador recebe o texto e uma direção aproximada. A origem não é enviada.</p>
            </div>
          )}
        </>
      )}
    </section>
  )
}
