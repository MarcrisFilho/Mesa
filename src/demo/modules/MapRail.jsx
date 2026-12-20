import {
  Eraser,
  Focus,
  Hand,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Radar,
  Ruler,
  Shapes,
  Trash2,
  Undo2,
} from 'lucide-react'
import {RailButton} from '../../components/tabletop/TabletopTools.jsx'
import {AREA_SHAPES, MARK_COLORS} from '../../lib/tabletop-marks.js'

const TOOLS = [
  [
    'measure',
    'Medir',
    'M',
    Ruler,
    'Mostra a distância em quadrados e metros (1 quadrado = 1,5 m).',
    'Arraste do ponto de partida até o destino.',
  ],
  ['ping', 'Ping', 'P', Radar, 'Faz um ponto piscar no mapa para todos da mesa.', 'Clique no lugar que quer mostrar.'],
  ['laser', 'Laser', 'L', MousePointer2, 'Apontador que some sozinho.', 'Segure o botão do mouse e mova.'],
  [
    'area',
    'Área de efeito',
    'A',
    Shapes,
    'Cone, círculo ou linha no mapa, para magias e explosões.',
    'Escolha a forma e arraste a partir da origem.',
  ],
  ['draw', 'Desenhar', 'D', Pencil, 'Riscos à mão livre, vistos por todos.', 'Arraste para riscar.'],
  ['erase', 'Borracha', 'E', Eraser, 'Apaga os seus desenhos e áreas.', 'Clique em cima do que quer apagar.'],
]

// Barra de ferramentas do mapa, com os mesmos botões e atalhos do Tabletop.
export default function MapRail({map, marks, master}) {
  const {tool, choose, zoomBy, fitMap, zoom, square, setSquare, color, setColor, shape, setShape} = map
  const colors = (
    <div className="tt-rail-colors" role="radiogroup" aria-label="Cor das marcações">
      {MARK_COLORS.map(([key, value, label]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={color === key}
          aria-label={label}
          title={label}
          style={{'--swatch': value}}
          onClick={() => setColor(key)}
        />
      ))}
    </div>
  )
  const actions = (
    <div className="tt-rail-panel-actions">
      <button type="button" onClick={marks.undoMark}>
        <Undo2 size={14} aria-hidden="true" /> Desfazer
      </button>
      <button type="button" onClick={() => marks.clearMarks('mine')}>
        <Trash2 size={14} aria-hidden="true" /> Limpar as minhas
      </button>
      {master && (
        <button type="button" className="is-strong" onClick={() => marks.clearMarks('all')}>
          <Trash2 size={14} aria-hidden="true" /> Limpar tudo da cena
        </button>
      )}
    </div>
  )
  return (
    <nav className="tt-rail tt-rail-left" aria-label="Ferramentas da mesa">
      <RailButton
        icon={Hand}
        label="Mover"
        shortcut="V"
        description="Arrasta o mapa e os tokens."
        how="Clique e arraste. A roda do mouse dá zoom."
        active={tool === 'select'}
        pressable
        onClick={() => choose('select')}
      />
      {TOOLS.map(([key, label, shortcut, icon, description, how]) => (
        <RailButton
          key={key}
          {...{icon, label, shortcut, description, how}}
          active={tool === key}
          pressable
          onClick={() => choose(key)}
        />
      ))}
      <span className="tt-rail-sep" aria-hidden="true" />
      <RailButton icon={Plus} label="Aumentar zoom" onClick={() => zoomBy(0.2)} />
      <span className="tt-rail-zoom">{Math.round(zoom * 100)}%</span>
      <RailButton icon={Minus} label="Reduzir zoom" onClick={() => zoomBy(-0.2)} />
      <RailButton
        icon={Focus}
        label="Ajustar à tela"
        shortcut="F"
        description="Mostra o mapa inteiro de novo."
        onClick={fitMap}
      />
      {tool === 'measure' && (
        <div className="tt-rail-square" role="group" aria-label="Tamanho do quadrado da régua">
          <span>Quadrado no mapa</span>
          <button type="button" aria-label="Diminuir quadrado" onClick={() => setSquare(Math.max(10, square - 5))}>
            −
          </button>
          <output>{square} px</output>
          <button type="button" aria-label="Aumentar quadrado" onClick={() => setSquare(Math.min(600, square + 5))}>
            +
          </button>
        </div>
      )}
      {tool === 'area' && (
        <div className="tt-rail-panel" role="group" aria-label="Opções da área de efeito">
          <span className="tt-rail-panel-title">Forma</span>
          <div className="tt-rail-shapes">
            {AREA_SHAPES.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={shape === key} onClick={() => setShape(key)}>
                {label}
              </button>
            ))}
          </div>
          <span className="tt-rail-panel-title">Cor</span>
          {colors}
          {actions}
        </div>
      )}
      {(tool === 'draw' || tool === 'erase') && (
        <div className="tt-rail-panel" role="group" aria-label="Opções do desenho">
          <span className="tt-rail-panel-title">{tool === 'erase' ? 'Borracha' : 'Cor do traço'}</span>
          {tool === 'draw' ? colors : <small className="tt-rail-panel-hint">Clique em um desenho ou área.</small>}
          {actions}
        </div>
      )}
      {tool === 'laser' && (
        <div className="tt-rail-panel" role="group" aria-label="Cor do laser">
          <span className="tt-rail-panel-title">Cor do laser</span>
          {colors}
        </div>
      )}
    </nav>
  )
}
