import {useEffect,useState} from 'react'
import {EyeOff,FileText,Hourglass,Layers3,Play,Swords,UserRound,Users,X} from 'lucide-react'
import {assetsById,peekAssetById} from '../../lib/private-image-cache'
import PrivateImage from '../PrivateImage'
import {isDown} from '../../domain/rules/character-token.js'
import './encounters.css'

export const encounterKinds={player_character:'Personagem de jogador',npc:'NPC com ficha',creature:'Criatura',temporary:'Participante avulso'}
export const teamColors=['#c8a572','#8e9fb1','#b2727b','#8ea785']
const statuses={prepared:['Preparado',Layers3],waiting:['Aguardando iniciativas',Hourglass],active:['Em andamento',Play],completed:['Encerrado',Swords]}

export function useEncounterImages(client,userId,ids){
 const key=[...new Set(ids.filter(id=>typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id)))].sort().join(',')
 const [images,setImages]=useState({})
 useEffect(()=>{
  if(!key)return
  let alive=true
  const requested=key.split(',')
  const cached=Object.fromEntries(requested.map(id=>[id,peekAssetById(userId,id)]).filter(([,asset])=>asset))
  setImages(cached)
  if(Object.keys(cached).length<requested.length)void assetsById(client,userId,requested).then(found=>{
   if(alive)setImages(found)
  }).catch(()=>{})
  return()=>{alive=false}
 },[client,userId,key])
 return key?images:{}
}

export function EncounterStatus({status}){
 const [label,Icon]=statuses[status]
 return <span className="encounter-status" data-status={status}><Icon size={13} aria-hidden="true"/>{label}</span>
}

export function EncounterPortrait({asset,kind,small=false}){
 const fallback=<UserRound size={small?16:25} aria-hidden="true"/>
 return <span className={'encounter-portrait'+(small?' encounter-portrait-small':'')}>
  {asset?<PrivateImage asset={asset} alt="" variant={kind==='token'?'token':'portrait'} loading="lazy" fallback={fallback}/>:fallback}
 </span>
}

export function TeamMark({team}){
 return <span className="encounter-team-mark" style={{'--team-color':team.color}}><i aria-hidden="true"/>{team.name}</span>
}

export function ConditionMarks({conditions=[]}){
 return conditions.length>0&&<ul className="encounter-conditions" aria-label="Condições ativas">{conditions.map(({id,label},index)=>
  <li key={`${id}:${index}`}>{label??id}</li>)}</ul>
}

const resources=[['pv','PV'],['pe','PE'],['san','SAN']]
function ParticipantCard({participant,images,onOpenSheet,master}){
 const {card}=participant
 const down=isDown({resources:{pv:{current:card.pv_current},sanidade:{current:card.san_current}},conditions:card.conditions})
 const wounded=card.pv_current!=null&&card.pv_max>0&&card.pv_current<=card.pv_max/2
 return <li className="encounter-card">
  <EncounterPortrait asset={images[card.portrait_asset_id]} kind={card.portrait_kind}/>
  <div className="encounter-card-info">
   <div className="encounter-card-title"><strong>{card.name}</strong>
    {master&&participant.visibility==='master'&&<EyeOff size={13} aria-label="Visível apenas ao mestre"/>}
    {onOpenSheet&&participant.campaign_character_id&&<button className="encounter-icon" type="button" title="Abrir ficha"
     aria-label={`Abrir ficha de ${card.name}`} onClick={()=>onOpenSheet(participant)}><FileText size={15}/></button>}
   </div>
   <span className="encounter-card-kind">{encounterKinds[participant.kind]}{down?' · Caído':wounded?' · Ferido':''}</span>
   <div className="encounter-vitals">{resources.map(([key,label])=>{
    const current=card[`${key}_current`],max=card[`${key}_max`]
    if(current==null&&max==null)return null
    return <div className="encounter-vital" data-resource={key} key={key}>
     <span>{label}</span><span className="encounter-vital-track" aria-hidden="true"><i style={{width:`${max>0?Math.min(100,Math.max(0,100*current/max)):0}%`}}/></span>
     <span>{current??'—'}/{max??'—'}</span>
    </div>
   })}</div>
   <ConditionMarks conditions={card.conditions}/>
  </div>
 </li>
}

export function EncounterTeams({teams,participants,images,onOpenSheet,master}){
 const groups=teams.length?teams:[{id:null,name:'Participantes',color:teamColors[0]}]
 if(!teams.length&&!participants.length)return <p className="encounter-empty">Nenhum participante visível.</p>
 return <div className="encounter-teams" data-count={groups.length}>{groups.map(team=>{
  const members=participants.filter(item=>item.team_id===team.id)
  return <details className="encounter-team" key={team.id??'legacy'} open style={{'--team-color':team.color}}>
   <summary><Users size={17} aria-hidden="true"/><strong>{team.name}</strong><span>{members.length}</span></summary>
   {members.length?<ul>{members.map(participant=><ParticipantCard key={participant.id} participant={participant}
    images={images} onOpenSheet={onOpenSheet} master={master}/>)}</ul>:<p className="encounter-empty">Equipe sem participantes.</p>}
  </details>
 })}</div>
}

export function EncounterWindow({title,description,status,icon:Icon=Swords,front,onFocus,onClose,className='',children}){
 const ref=element=>{if(element&&!element.open)element.show()}
 return <dialog ref={ref} className={`encounter-window ${className}${front?' is-front':''}`} aria-label={title}
  onFocus={onFocus} onPointerDown={onFocus} onCancel={event=>{event.preventDefault();onClose()}}
  onKeyDown={event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();event.stopPropagation();onClose()}}}>
  <header className="encounter-window-title"><Icon aria-hidden="true" size={24}/><div><h2>{title}</h2>{description&&<p>{description}</p>}</div>
   {status&&<EncounterStatus status={status}/>}<button type="button" className="encounter-icon" aria-label={`Fechar ${title}`} onClick={onClose}><X size={18}/></button>
  </header>{children}
 </dialog>
}
