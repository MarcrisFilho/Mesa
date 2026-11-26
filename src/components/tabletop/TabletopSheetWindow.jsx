import {lazy,Suspense,useRef} from 'react'
import {X} from 'lucide-react'
import {Modal,Spinner} from '../UI'

const FloatingCharacter=lazy(()=>import('../../pages/CharacterPage').then(module=>({default:module.CharacterExperience})))

export default function TabletopSheetWindow({characterId,campaignId,instance,onSaveInstance,onClose}){
 const windowRef=useRef(null)
 function close(){
  if(windowRef.current?.querySelector('.status-saving,.status-error,[data-unsaved-content="true"]')
   &&!window.confirm('Há alterações pendentes na ficha. Fechar mesmo assim?'))return
  onClose()
 }
 const label=instance?'Ficha da criatura':'Ficha do personagem'
 return <Modal className={`tt-sheet-modal${instance?' tt-encounter-sheet':''}`} ariaLabel={label} onClose={close}>
  <div className="tt-sheet-window" ref={windowRef}>
   <div className="tt-sheet-window-bar"><span>{label.toUpperCase()}</span>
    <button type="button" onClick={close} aria-label="Fechar ficha"><X size={20}/></button></div>
   <div className="tt-sheet-window-body"><Suspense fallback={<Spinner/>}>
    <FloatingCharacter characterId={characterId} embeddedCampaignId={campaignId} embedded onClose={close}
     encounterInstance={instance} onSaveInstance={onSaveInstance}/>
   </Suspense></div>
  </div>
 </Modal>
}
