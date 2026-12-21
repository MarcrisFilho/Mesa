import {AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Italic, Minus, Plus, Underline} from 'lucide-react'
import {INK, INK_LABEL, TEXT_SIZES, defaultSize, inkKey} from './looks.js'
import {useMuralContext} from './context.js'

const ALIGN = [
  ['left', AlignLeft, 'Alinhar à esquerda'],
  ['center', AlignCenter, 'Centralizar'],
  ['right', AlignRight, 'Alinhar à direita'],
  ['justify', AlignJustify, 'Justificar'],
]
const MARKS = [
  ['bold', Bold, 'Negrito'],
  ['italic', Italic, 'Itálico'],
  ['underline', Underline, 'Sublinhado'],
]
const step = (size, dir) =>
  dir > 0 ? (TEXT_SIZES.find(s => s > size) ?? size) : ([...TEXT_SIZES].reverse().find(s => s < size) ?? size)

// Formatação do texto inteiro do papel, como num editor de documentos (a fonte fica a padrão).
// Os botões não roubam o foco: dá para formatar enquanto escreve.
export function TextFormat({item, className = 'mural-format'}) {
  const {store} = useMuralContext()
  const data = item.data,
    size = data.size ?? defaultSize(item),
    key = inkKey(item),
    ink = data[key] ?? (item.kind === 'text' ? 'paper' : null)
  const save = patch => void store.commit([store.set_('item', item.id, {data: patch})])
  const button = (label, Icon, onClick, pressed) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onMouseDown={event => event.preventDefault()}
      onClick={onClick}
    >
      <Icon aria-hidden="true" />
    </button>
  )
  return (
    <div className={className} role="group" aria-label="Formatar texto" onMouseDown={e => e.preventDefault()}>
      <span className="mural-format-group">
        {ALIGN.map(([align, Icon, label]) =>
          button(label, Icon, () => save({align: align === 'left' ? null : align}), (data.align ?? 'left') === align)
        )}
      </span>
      <span className="mural-format-group">
        {button('Diminuir o texto', Minus, () => save({size: step(size, -1)}))}
        <output aria-label="Tamanho do texto">{size}</output>
        {button('Aumentar o texto', Plus, () => save({size: step(size, 1)}))}
      </span>
      <span className="mural-format-group">
        {MARKS.map(([mark, Icon, label]) =>
          button(label, Icon, () => save({[mark]: data[mark] ? null : true}), Boolean(data[mark]))
        )}
      </span>
      <span className="mural-format-group mural-format-inks">
        {item.kind !== 'text' && (
          <button
            type="button"
            className="is-auto"
            aria-label="Cor padrão"
            title="Cor padrão"
            aria-pressed={!ink}
            onMouseDown={event => event.preventDefault()}
            onClick={() => save({[key]: null})}
          />
        )}
        {Object.entries(INK).map(([name, color]) => (
          <button
            key={name}
            type="button"
            className="is-ink"
            aria-label={'Cor: ' + INK_LABEL[name]}
            title={INK_LABEL[name]}
            aria-pressed={ink === name}
            style={{'--ink': color}}
            onMouseDown={event => event.preventDefault()}
            onClick={() => save({[key]: name})}
          />
        ))}
      </span>
    </div>
  )
}
