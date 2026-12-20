import {useEffect, useState} from 'react'
import {X} from 'lucide-react'
import {Modal} from '../../components/UI.jsx'
import {registerSvg, svgBlob, ticketSvg} from '../case/art.js'
import {ARRIVALS, MATCH_TIME} from '../case/documents.js'

function useDrawing(draw) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(svgBlob(draw()))
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [draw])
  return url
}

// Papel do caso ampliado, com a transcrição ao lado.
export default function DocumentDialog({kind, onClose}) {
  const ticket = kind === 'ticket'
  const url = useDrawing(ticket ? ticketSvg : registerSvg)
  return (
    <Modal onClose={onClose} ariaLabel={ticket ? 'Bilhete amassado' : 'Registro de chegadas'} className="demo-dialog">
      <div className={'demo-document is-' + kind}>
        {url && <img src={url} alt={ticket ? 'Bilhete de trem amassado e rasgado' : 'Folha do registro de chegadas'} />}
        <div>
          <p className="demo-kicker">Transcrição</p>
          <h2>{ticket ? 'Bilhete amassado' : 'Registro de chegadas'}</h2>
          {ticket ? (
            <dl>
              <dt>Companhia</dt>
              <dd>Ferrovia Norte</dd>
              <dt>Trem</dt>
              <dd>06</dd>
              <dt>Embarque</dt>
              <dd>
                <b>{MATCH_TIME}</b>
              </dd>
              <dt>Destino</dt>
              <dd>Ilegível. A tinta borrou e a ponta foi arrancada.</dd>
            </dl>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col">Hora</th>
                  <th scope="col">Trem</th>
                  <th scope="col">Parada</th>
                </tr>
              </thead>
              <tbody>
                {ARRIVALS.map(row => (
                  <tr key={row.time}>
                    <td>{row.time}</td>
                    <td>{row.train}</td>
                    <td>Plataforma {row.platform}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <button type="button" className="btn btn-accent" onClick={onClose}>
            <X size={16} aria-hidden="true" /> Guardar papel
          </button>
        </div>
      </div>
    </Modal>
  )
}
