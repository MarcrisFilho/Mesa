import {Suspense, lazy} from 'react'
import {MonitorPlay} from 'lucide-react'
import {Spinner} from '../UI'
import MasterWindow from '../tabletop/MasterWindow.jsx'
import './presentation-launch.css'

const PresentationControl = lazy(() => import('./PresentationControl.jsx'))

/** Botão da mesa do mestre. Diz, sem abrir nada, se a cena que ele está mexendo é a que está na TV. */
export function PresentationButton({presentation, sceneId, open, onClick, buttonRef}) {
  if (!presentation.enabled) return null
  const {control} = presentation,
    active = Boolean(control?.active),
    here = active && !control.blackout && Boolean(sceneId) && control.scene_id === sceneId
  const [text, hint] = !active
    ? ['TV', 'Mostrar o mapa aos jogadores numa TV']
    : control.blackout
      ? ['TV preta', 'A tela dos jogadores está preta']
      : here
        ? control.live
          ? ['Esta cena está na TV', 'O que você mexer aqui aparece na TV na hora']
          : [control.pending ? 'TV: há mudanças' : 'TV congelada', 'A TV só muda quando você publicar']
        : ['TV no ar', 'A TV mostra outra cena. Mexer nesta não muda nada nela']
  return (
    <button
      type="button"
      ref={buttonRef}
      className={'tt-master-launch pc-launch' + (here && control.live ? ' is-on-air' : '')}
      aria-controls="tt-presentation-window"
      aria-expanded={open}
      aria-label={'Tela dos jogadores: ' + text}
      onClick={onClick}
    >
      <MonitorPlay size={16} aria-hidden="true" />
      <span>
        {text}
        <small>{hint}</small>
      </span>
      {active && !(here && control.live) && <span className="tt-rail-dot tt-master-launch-dot" aria-hidden="true" />}
    </button>
  )
}

export default function PresentationWindow({
  presentation,
  client,
  campaignId,
  userId,
  open,
  onClose,
  opener,
  openScene,
  stamp,
  lanterns,
  raised,
  onRaise,
  className = '',
}) {
  if (!presentation.enabled) return null
  return (
    <MasterWindow
      viewer={userId}
      opener={opener}
      open={open}
      onClose={onClose}
      windowId="tt-presentation-window"
      title="Tela dos jogadores"
      titleOf="da Tela dos jogadores"
      storageName="presentation-window"
      sections={[]}
      className={'pc-window ' + className}
      raised={raised}
      onRaise={onRaise}
    >
      {open && (
        <Suspense fallback={<Spinner />}>
          <PresentationControl {...{client, campaignId, userId, presentation, openScene, stamp, lanterns}} />
        </Suspense>
      )}
    </MasterWindow>
  )
}
