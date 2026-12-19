import {useState} from 'react'
import {Waypoints} from 'lucide-react'
import {muralEnabled, muralPath, openMural} from '../lib/mural-window.js'
import {Modal} from './UI'
import './mural-button.css'

// Abre ou traz para a frente a janela do mural. Só importa o endereço: o módulo inteiro
// carrega dentro da outra janela.
export default function MuralButton({campaignId, className = 'tt-master-launch tt-mural-launch'}) {
  const [blocked, setBlocked] = useState(false)
  if (!muralEnabled) return null
  return (
    <>
      <button
        type="button"
        className={className}
        title="Abrir o mural de investigação em outra janela"
        onClick={() => setBlocked(openMural(campaignId) === 'blocked')}
      >
        <Waypoints size={16} aria-hidden="true" />
        <span>Mural de Investigação</span>
      </button>
      {blocked && (
        <Modal className="mural-blocked" ariaLabel="Janela bloqueada" onClose={() => setBlocked(false)}>
          <div className="mural-blocked-card">
            <h2>O navegador bloqueou a janela</h2>
            <p>
              Permita pop-ups deste site na barra de endereço para o mural abrir em janela própria. Ou abra agora em
              outra aba: funciona igual.
            </p>
            <div className="mural-blocked-actions">
              <button type="button" className="btn btn-outline" onClick={() => setBlocked(false)}>
                Agora não
              </button>
              <a
                className="btn btn-accent"
                href={muralPath(campaignId)}
                target={'mesa-mural-' + campaignId}
                rel="opener"
                onClick={() => setBlocked(false)}
              >
                Abrir em outra aba
              </a>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
