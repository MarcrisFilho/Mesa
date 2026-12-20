import {useState} from 'react'
import {Radio, X} from 'lucide-react'
import {RADIO_LINE} from '../case/documents.js'
import {useDemo, useDemoEvents} from '../context.js'
import DemoSheet from './DemoSheet.jsx'

export default function SheetModule() {
  const {case: state, guide, perform} = useDemo()
  const [radio, setRadio] = useState(false)
  // Nos percursos o cartão do guia já traz a transcrição.
  useDemoEvents(event => {
    if (event.type === 'radio.heard' && guide.mode === 'free') setRadio(true)
  })
  if (!state.folder)
    return (
      <div className="demo-folder">
        <button type="button" data-demo="pasta" onClick={() => void perform('folder.open')}>
          <span className="demo-folder-cover" aria-hidden="true">
            <span className="demo-folder-label">
              <small>Caso 17</small>
              Lia Campos
              <small>Especialista / Investigação</small>
            </span>
          </span>
          <span className="demo-folder-name">Abrir a pasta de Lia</span>
        </button>
      </div>
    )
  return (
    <>
      <DemoSheet />
      {radio && (
        <div className="demo-toast" role="status">
          <Radio size={18} aria-hidden="true" />
          <p>
            <b>Rádio da estação:</b> {RADIO_LINE} Esta pista é roteirizada: aparece com qualquer número.
          </p>
          <button
            type="button"
            className="demo-icon-button"
            aria-label="Fechar aviso do rádio"
            onClick={() => setRadio(false)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  )
}
