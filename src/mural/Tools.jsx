import {useCallback, useLayoutEffect, useRef} from 'react'
import {INK, INK_LABEL, SYMBOLS} from './looks.js'
import {useMural, useMuralContext} from './context.js'
import {Carried, useCarry} from './Carry.jsx'
import './tools.css'

// Cada ferramenta é desenhada como o objeto que ela põe no mural.
const art = {
  select: <path d="M11 6v25l6.4-6 4.2 9.4 4.4-2-4.2-9.2 8.7-.7z" fill="#e5dfd0" stroke="#0f0e0d" strokeWidth="1.4" />,
  area: (
    <>
      <path d="M12 13h12v9H12z" fill="#b6a78b" transform="rotate(-6 18 17)" />
      <path d="M21 19h11v9H21z" fill="#e5dfd0" transform="rotate(5 26 23)" />
      <path d="M6 7h28v26H6z" fill="none" stroke="#e5dfd0" strokeWidth="1.7" strokeDasharray="3.4 2.8" />
    </>
  ),
  file: (
    <g transform="rotate(-5 20 20)">
      <path d="M7 5h26v30H7z" fill="#e5dfd0" />
      <path d="M10 8h20v19H10z" fill="#33424a" />
      <path d="m10 27 7-9 4.5 5 3-3.200L30 27z" fill="#8fa97a" />
      <circle cx="25" cy="13" r="2.4" fill="#d6a548" />
    </g>
  ),
  note: (
    <g transform="rotate(3 20 20)">
      <path d="M7 7h26v20l-6 6H7z" fill="#c2b28f" />
      <path d="M33 27h-6v6z" fill="#8d7c59" />
      <path d="M12 15h16M12 20h15M12 25h9" stroke="#4a3d27" strokeWidth="1.6" />
      <circle cx="20" cy="7.5" r="3" fill="#b8352f" />
    </g>
  ),
  question: (
    <g transform="rotate(-3 20 20)">
      <path d="M7 7h26v26H7z" fill="#e5dfd0" />
      <path
        d="M15.5 16c0-6 9.5-5.6 9.5-.2 0 3.8-4.7 3.8-4.7 7.6"
        fill="none"
        stroke="#b8352f"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="20.3" cy="28" r="1.9" fill="#b8352f" />
    </g>
  ),
  hypothesis: (
    <g>
      <path d="M5 10h30v21H5z" fill="#e5dfd0" />
      <path d="M5 10h30v5H5z" fill="#b8352f" />
      <path d="M10 20h20M10 25h13" stroke="#4a3d27" strokeWidth="1.6" />
    </g>
  ),
  text: (
    <path
      d="M9 9h22v6h-2.500c-.4-2.2-1-3-3.2-3H22v17c0 1.7.8 2 3 2.200V33H15v-1.800c2.2-.2 3-.5 3-2.200V12h-3.300c-2.2 0-2.8.8-3.2 3H9z"
      fill="#e5dfd0"
    />
  ),
  timeline: (
    <>
      <path d="M4 20h32" stroke="#b6a78b" strokeWidth="2" />
      <path d="M6 8h9v8H6zM25 8h9v8h-9zM15.5 24h9v8h-9z" fill="#e5dfd0" />
      <circle cx="10.5" cy="20" r="2.4" fill="#b8352f" />
      <circle cx="20" cy="20" r="2.4" fill="#b8352f" />
      <circle cx="29.5" cy="20" r="2.4" fill="#b8352f" />
    </>
  ),
  notebook: (
    <g transform="rotate(-4 20 20)">
      <path d="M11 7h21v28H11z" fill="#e5dfd0" />
      <path d="M8 5h22v28H8z" fill="#7a4a2b" />
      <path d="M8 5h4v28H8z" fill="#57321b" />
      <path d="M15 11h12v7H15z" fill="#e5dfd0" />
      <path d="M17 14.500h8" stroke="#4a3d27" strokeWidth="1.4" />
      <path d="M27.5 5v28" stroke="#1c1a18" strokeWidth="1.6" />
    </g>
  ),
  thread: (
    <>
      <path d="M8 11c3 22 20 20 24 2" fill="none" stroke="#c8453e" strokeWidth="2.4" />
      <circle cx="8" cy="10" r="4" fill="#e5dfd0" />
      <circle cx="32" cy="12" r="4" fill="#e5dfd0" />
      <circle cx="7" cy="9" r="1.3" fill="#fff" />
      <circle cx="31" cy="11" r="1.3" fill="#fff" />
    </>
  ),
  chalk: (
    <>
      <path d="M5 32c5-6 8 3 13-2s7 2 11-1" fill="none" stroke="#e5dfd0" strokeWidth="2.2" strokeLinecap="round" />
      <path d="m14 22 14-16 6 5-14 16z" fill="#c8453e" />
      <path d="m14 22 6 5-7.5 2z" fill="#f0eadb" />
    </>
  ),
  write: (
    <>
      <path d="M5 30h30" stroke="#e5dfd0" strokeWidth="1.6" opacity=".45" />
      <path
        d="M7 26 12 11l5 15M9 21h6M21 26V12h4.500c3 0 4.500 1.700 4.500 3.600S28.500 19 26 19h-5m4.500 0c3 0 5 1.600 5 3.600S28.700 26 25.500 26H21"
        fill="none"
        stroke="#e5dfd0"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  ping: (
    <>
      <circle cx="20" cy="20" r="14" fill="none" stroke="#b6a78b" strokeWidth="1.5" opacity=".6" />
      <circle cx="20" cy="20" r="8.5" fill="none" stroke="#e5dfd0" strokeWidth="1.8" />
      <circle cx="20" cy="20" r="3.6" fill="#c8453e" />
    </>
  ),
  comment: (
    <>
      <path d="M14 14h20v14h-4v5l-5-5H14z" fill="#8d7c59" />
      <path d="M5 7h22v15H14l-5 5v-5H5z" fill="#e5dfd0" />
      <path d="M9.5 12.500h13M9.5 16.500h9" stroke="#4a3d27" strokeWidth="1.5" />
    </>
  ),
  marker: (
    <>
      <path d="M4 27h32v7H4z" fill="#d6a548" opacity=".75" />
      <path d="m15 21 12-15 7 5.500L22 26z" fill="#e5dfd0" />
      <path d="m15 21 7 5-6 2.5-3-2.300z" fill="#d6a548" />
    </>
  ),
  arrow: (
    <path
      d="M7 32C10 20 17 13 30 11M21 6l10 5-7 9"
      fill="none"
      stroke="#e5dfd0"
      strokeWidth="2.8"
      strokeLinecap="round"
    />
  ),
  circle: (
    <path
      d="M30 13C24 4 7 8 7 21s21 16 26 3c2-6-1-12-7-15"
      fill="none"
      stroke="#e5dfd0"
      strokeWidth="2.8"
      strokeLinecap="round"
    />
  ),
  rect: <path d="M8 10 32 8l1 23-26 1z" fill="none" stroke="#e5dfd0" strokeWidth="2.8" strokeLinejoin="round" />,
  region: (
    <>
      <path d="M5 11h30v23H5z" fill="#b6a78b" opacity=".28" />
      <path d="M5 11h30v23H5z" fill="none" stroke="#b6a78b" strokeWidth="1.8" strokeDasharray="4 3" />
      <path d="M5 5h15v6H5z" fill="#b6a78b" />
    </>
  ),
  view: (
    <>
      <path d="M6 14V7h8M26 7h8v7M34 26v7h-8M14 33H6v-7" fill="none" stroke="#e5dfd0" strokeWidth="2.6" />
      <path d="M14 15h12v10H14z" fill="#b6a78b" />
    </>
  ),
}

// Grupos de ferramentas: a primeira já vale no primeiro clique, as outras aparecem ao lado.
const PAPERS = [
  ['note', 'Nota', 'Nova nota (N)'],
  ['question', 'Pergunta', 'Pergunta (Q)'],
  ['hypothesis', 'Hipótese', 'Hipótese (H)'],
  ['text', 'Texto', 'Texto livre (T)'],
  ['timeline', 'Tempo', 'Linha do tempo'],
]
const CHALKS = [
  ['stroke', 'Livre', 'Desenho livre (D)', 'chalk'],
  ['chalktext', 'Escrever', 'Escrever com giz pelo teclado (G)', 'write'],
  ['marker', 'Realce', 'Marca-texto (M)'],
  ['arrow', 'Seta', 'Seta'],
  ['circle', 'Círculo', 'Círculo'],
  ['rect', 'Quadro', 'Retângulo'],
]
const PLACES = [
  ['region', 'Região', 'Região temática (R)'],
  ['view', 'Vista', 'Guardar enquadramento'],
]
const names = list => list.map(([name]) => name)
const INKED = new Set([...names(CHALKS), 'symbol'])
const DRAWS = new Set([...INKED, ...names(PLACES)])
// O traço livre e o enquadramento dependem do gesto no mural: não há papel para carregar.
const GESTURES = new Set(['stroke', 'marker', 'view'])

const Tool = ({picture, name, label, ...props}) => (
  <button className="mural-tool" aria-label={label} title={label} {...props}>
    <svg viewBox="0 0 40 40" aria-hidden="true">
      {art[picture]}
    </svg>
    <span aria-hidden="true">{name}</span>
  </button>
)

export function ToolRail() {
  const {ui} = useMuralContext()
  const {rights, master} = useMural(s => ({rights: s.rights, master: s.role === 'master'}))
  const {tool} = ui
  const can = right => master || Boolean(rights[right])
  const pick = name => ui.setTool(tool.name === name ? 'select' : name)
  const papers = names(PAPERS).includes(tool.name),
    draws = DRAWS.has(tool.name)
  const rail = useRef(null),
    tray = useRef(null)
  const stage = useCallback(() => rail.current?.parentElement, [])
  const {grab, held, ghost} = useCarry(stage)
  // A bandeja abre na altura da ferramenta, sem sair da tela.
  useLayoutEffect(() => {
    const from = rail.current?.querySelector('[aria-expanded="true"]')
    if (!from || !tray.current) return
    const stage = rail.current.parentElement.getBoundingClientRect(),
      at = from.getBoundingClientRect(),
      height = tray.current.offsetHeight
    const top = Math.max(12, Math.min(at.top - stage.top - 8, stage.height - height - 12))
    tray.current.style.setProperty('--at', `${top}px`)
  })
  const ink = patch => ui.setTool(INKED.has(tool.name) ? tool.name : 'stroke', {symbol: tool.symbol, ...patch})
  const options = list =>
    list.map(([name, short, label, picture = name]) => (
      <Tool
        key={name}
        picture={picture}
        name={short}
        label={label}
        aria-pressed={tool.name === name}
        onClick={() => pick(name)}
        {...(!GESTURES.has(name) && grab(name))}
      />
    ))
  return (
    <>
      <nav ref={rail} className="mural-rail" aria-label="Ferramentas do mural">
        <div>
          <Tool
            picture="select"
            name="Mover"
            label="Selecionar e mover (V)"
            aria-pressed={tool.name === 'select'}
            onClick={() => ui.setTool('select')}
          />
          <Tool
            picture="area"
            name="Área"
            label="Selecionar uma área (S)"
            aria-pressed={tool.name === 'area'}
            onClick={() => pick('area')}
          />
        </div>
        {(can('upload') || can('create') || can('link') || can('draw')) && (
          <div>
            {can('upload') && (
              <Tool
                picture="file"
                name="Arquivo"
                label="Pôr imagem ou documento na mesa (I)"
                onClick={() => ui.pickFiles()}
                {...grab('file')}
              />
            )}
            {can('create') && (
              <>
                <Tool
                  picture="note"
                  name="Nota"
                  label="Nova nota (N)"
                  aria-pressed={papers}
                  aria-expanded={papers}
                  onClick={() => ui.setTool(papers ? 'select' : 'note')}
                  {...grab('note')}
                />
                <Tool
                  picture="notebook"
                  name="Caderno"
                  label="Caderno que abre ao clicar (B)"
                  aria-pressed={tool.name === 'notebook'}
                  onClick={() => pick('notebook')}
                  {...grab('notebook')}
                />
              </>
            )}
            {can('link') && (
              <Tool
                picture="thread"
                name="Barbante"
                label="Ligar com barbante (L)"
                aria-pressed={tool.name === 'thread'}
                onClick={() => pick('thread')}
                {...grab('thread')}
              />
            )}
            {(can('draw') || can('create')) && (
              <Tool
                picture="chalk"
                name="Giz"
                label="Desenho, formas e regiões"
                aria-pressed={draws}
                aria-expanded={draws}
                onClick={() => ui.setTool(draws ? 'select' : can('draw') ? 'stroke' : 'region')}
              />
            )}
          </div>
        )}
        <div>
          <Tool
            picture="ping"
            name="Apontar"
            label="Sinalizar um ponto (P)"
            aria-pressed={tool.name === 'ping'}
            onClick={() => pick('ping')}
            {...grab('ping')}
          />
          <Tool picture="comment" name="Conversas" label="Comentários (C)" onClick={() => ui.showDetails('comments')} />
        </div>
      </nav>
      {papers && (
        <div
          ref={tray}
          className={'mural-tray' + (held?.away ? ' is-away' : '')}
          role="group"
          aria-label="Tipos de nota"
        >
          <div className="mural-tray-tools">{options(PAPERS)}</div>
        </div>
      )}
      {draws && (
        <div
          ref={tray}
          className={'mural-tray' + (held?.away ? ' is-away' : '')}
          role="group"
          aria-label="Desenho e formas"
        >
          <div className="mural-tray-tools">
            {can('draw') && options(CHALKS)}
            {can('create') && options(PLACES)}
          </div>
          {can('draw') && (
            <>
              <div className="mural-stamps" role="group" aria-label="Carimbos">
                {Object.entries(SYMBOLS).map(([name, [Icon, label]]) => (
                  <button
                    key={name}
                    aria-label={'Símbolo: ' + label}
                    title={label}
                    aria-pressed={tool.symbol === name}
                    onClick={() => ui.setTool('symbol', {symbol: name})}
                    {...grab('symbol', {symbol: name, color: tool.color})}
                  >
                    <Icon aria-hidden="true" />
                  </button>
                ))}
              </div>
              {INKED.has(tool.name) && (
                <div className="mural-chalkbox">
                  <div className="mural-inks" role="group" aria-label="Cor do giz">
                    {Object.entries(INK).map(([name, color]) => (
                      <button
                        key={name}
                        aria-label={INK_LABEL[name]}
                        title={INK_LABEL[name]}
                        aria-pressed={(tool.color ?? 'red') === name}
                        style={{'--ink': color}}
                        onClick={() => ink({color: name})}
                      />
                    ))}
                  </div>
                  {tool.name !== 'chalktext' && (
                    <label>
                      Espessura
                      <input
                        type="range"
                        min="2"
                        max="14"
                        value={tool.width ?? 4}
                        onChange={event => ink({width: Number(event.target.value)})}
                      />
                    </label>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      <Carried held={held} ghost={ghost}>
        <svg viewBox="0 0 40 40">{art[held?.name]}</svg>
      </Carried>
    </>
  )
}
