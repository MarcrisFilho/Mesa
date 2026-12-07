import {useEffect,useRef,useState} from 'react'
import {Dices,Map,Swords,Users,X} from 'lucide-react'
import './master-window.css'

const tabs=[['scenes','Cena',Map],['characters','Personagens',Users],['combat','Combate',Swords],['dice','Dados',Dices]]
const margin=8
function clamp(point,frame){
 const rect=frame.getBoundingClientRect()
 const topbar=frame.closest('.shell-tabletop')?.querySelector('.topbar')
 const top=Math.max(margin,(topbar?.getBoundingClientRect().bottom??0)+4)
 return {
  x:Math.max(margin,Math.min(point.x,window.innerWidth-rect.width-margin)),
  y:Math.max(top,Math.min(point.y,window.innerHeight-rect.height-margin)),
 }
}

export default function MasterWindow({open,scene,tab,onTab,onClose,children,opener,live}){
 const frame=useRef(null),bar=useRef(null),gesture=useRef(null)
 const [position,setPosition]=useState(null)
 useEffect(()=>{
  if(!open)return
  const resize=()=>setPosition(point=>point&&clamp(point,frame.current))
  const close=event=>{
   if(event.key==='Escape'&&frame.current.contains(document.activeElement)&&!event.defaultPrevented&&!document.querySelector('dialog[open]')){
    event.preventDefault()
    onClose()
   }
  }
  window.addEventListener('resize',resize)
  window.addEventListener('keydown',close)
  frame.current.focus({preventScroll:true})
  resize()
  return()=>{
   gesture.current=null
   window.removeEventListener('resize',resize)
   window.removeEventListener('keydown',close)
   opener.current?.focus({preventScroll:true})
  }
 },[open,onClose,opener])
 function start(event){
  if(!event.isPrimary||event.button!==0||event.target.closest('button'))return
  const rect=frame.current.getBoundingClientRect()
  gesture.current={id:event.pointerId,x:event.clientX-rect.left,y:event.clientY-rect.top}
  bar.current.setPointerCapture(event.pointerId)
 }
 function move(event){
  const active=gesture.current
  if(active?.id===event.pointerId)setPosition(clamp({x:event.clientX-active.x,y:event.clientY-active.y},frame.current))
 }
 function finish(event){if(gesture.current?.id===event.pointerId)gesture.current=null}
 if(!open)return null
 return <section id="tt-master-window" className="tt-master-window" role="dialog" aria-labelledby="tt-master-title"
  ref={frame} tabIndex={-1} style={position?{left:position.x,top:position.y,right:'auto'}:undefined}>
  <header className="tt-master-bar" ref={bar} onPointerDown={start} onPointerMove={move}
   onPointerUp={event=>{move(event);finish(event)}} onPointerCancel={finish} onLostPointerCapture={finish}>
   <div><h2 id="tt-master-title">Painel do Mestre</h2><span className="tt-master-scene"><Map size={13}/>{scene?.name??'Sem cena'}</span></div>
   <button type="button" className="tt-master-icon" aria-label="Fechar Painel do Mestre" title="Fechar" onClick={onClose}><X size={20}/></button>
  </header>
  <nav className="tt-master-nav" aria-label="Seções do Painel do Mestre">
   {tabs.map(([key,label,Icon])=><button type="button" key={key} aria-current={tab===key?'page':undefined} onClick={()=>onTab(key)}>
    <Icon size={16} aria-hidden="true"/>{label}{key==='combat'&&live&&<span className="tt-encounter-dot" aria-label="Combate ativo"/>}
   </button>)}
  </nav>
  <div className="tt-master-body" data-section={tab}>{children}</div>
 </section>
}
