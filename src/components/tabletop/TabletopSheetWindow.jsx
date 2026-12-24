import {lazy, Suspense} from 'react'
import {X} from 'lucide-react'
import {Modal, Spinner} from '../UI'

const FloatingCharacter = lazy(() =>
  import('../../pages/CharacterPage').then(module => ({default: module.CharacterExperience}))
)

export default function TabletopSheetWindow({characterId, campaignId, instance, onSaveInstance, onClose}) {
  const label = instance ? 'Ficha da criatura' : 'Ficha do personagem'
  return (
    <Modal className={`tt-sheet-modal${instance ? ' tt-encounter-sheet' : ''}`} ariaLabel={label} onClose={onClose}>
      <div className="tt-sheet-window">
        <div className="tt-sheet-window-bar">
          <span>{label.toUpperCase()}</span>
          <button type="button" onClick={onClose} aria-label="Fechar ficha">
            <X size={20} />
          </button>
          <div className="topbar-slot" data-topbar-slot />
        </div>
        <div className="tt-sheet-window-body">
          <Suspense fallback={<Spinner />}>
            <FloatingCharacter
              characterId={characterId}
              embeddedCampaignId={campaignId}
              embedded
              onClose={onClose}
              encounterInstance={instance}
              onSaveInstance={onSaveInstance}
            />
          </Suspense>
        </div>
      </div>
    </Modal>
  )
}
