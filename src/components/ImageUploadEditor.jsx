import {useEffect,useRef,useState} from 'react'
import {decodeImage,drawImageFrame,exportImage,imageFrame} from '../lib/image-processing'
import {imageProfile} from '../lib/image-profiles'
import './ImageUploadEditor.css'

const reset={zoom:1,x:0,y:0}

export default function ImageUploadEditor({profile='other',label='Selecionar imagem',disabled=false,onConfirm,onCancel}){
 const settings=imageProfile(profile)
 const [bitmap,setBitmap]=useState(null),[source,setSource]=useState(null),[mode,setMode]=useState(settings.mode),[view,setView]=useState(reset)
 const [busy,setBusy]=useState(false),[error,setError]=useState('')
 const dialog=useRef(null),preview=useRef(null),drag=useRef(null)
 const frame=bitmap?imageFrame(bitmap.width,bitmap.height,profile,mode):null

 useEffect(()=>()=>bitmap?.close(),[bitmap])
 useEffect(()=>{
  if(!bitmap||!dialog.current)return
  dialog.current.showModal()
  return()=>{if(dialog.current?.open)dialog.current.close()}
 },[bitmap])
 useEffect(()=>{
  if(!bitmap||!frame||!preview.current)return
  const scale=Math.min(900/frame.width,560/frame.height)
  preview.current.width=Math.max(1,Math.round(frame.width*scale))
  preview.current.height=Math.max(1,Math.round(frame.height*scale))
  try{drawImageFrame(preview.current,bitmap,frame,view)}catch(cause){setError(cause.message)}
 },[bitmap,frame?.width,frame?.height,mode,view.x,view.y,view.zoom])

 async function choose(file){
  if(!file)return
  setError('');setBusy(true)
  try{const decoded=await decodeImage(file);try{imageFrame(decoded.width,decoded.height,profile,settings.mode)}catch(cause){decoded.close();throw cause}setSource(file);setMode(settings.mode);setView(reset);setBitmap(decoded)}
  catch(cause){setError(cause.message)}
  finally{setBusy(false)}
 }
 function cancel(){setBitmap(null);setSource(null);setError('');onCancel?.()}
 async function confirm(){
  if(!bitmap||busy)return
  setBusy(true);setError('')
  let prepared
  try{prepared=await exportImage(bitmap,profile,mode,view,source)}
  catch(cause){setError(cause.message);setBusy(false);return}
  try{await onConfirm(prepared);setBitmap(null);setSource(null)}
  catch(cause){setError(cause.message);setBitmap(null);setSource(null)}
  finally{setBusy(false)}
 }
 function startDrag(event){
  if(!settings.adjustable||mode==='free'||busy)return
  event.currentTarget.setPointerCapture(event.pointerId)
  drag.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,view}
 }
 function dragImage(event){
  if(drag.current?.pointer!==event.pointerId||!frame)return
  const box=event.currentTarget.getBoundingClientRect()
  setView({...drag.current.view,x:drag.current.view.x+(event.clientX-drag.current.x)*frame.width/box.width,
   y:drag.current.view.y+(event.clientY-drag.current.y)*frame.height/box.height})
 }
 function endDrag(event){if(drag.current?.pointer===event.pointerId)drag.current=null}

 return <>
  <label className="btn btn-outline image-editor-trigger">{label}
   <input type="file" accept="image/png,image/jpeg,image/webp" className="visually-hidden" disabled={disabled||busy}
    onChange={event=>{void choose(event.target.files?.[0]);event.target.value=''}}/>
  </label>
  {error&&!bitmap&&<small className="image-editor-error" role="alert">{error}</small>}
  <dialog className="image-editor-dialog" ref={dialog} onCancel={event=>{event.preventDefault();cancel()}} aria-label={'Enquadrar '+settings.label}>
   {bitmap&&frame&&<div className="image-editor-content">
    <header><div><span className="eyebrow">IMAGEM</span><h2>Enquadrar {settings.label.toLocaleLowerCase()}</h2></div><button type="button" className="image-editor-close" aria-label="Cancelar edição" disabled={busy} onClick={cancel}>×</button></header>
    <div className="image-editor-preview" aria-label="Prévia do resultado exportado">
     <canvas ref={preview} onPointerDown={startDrag} onPointerMove={dragImage} onPointerUp={endDrag} onPointerCancel={endDrag}
      style={{touchAction:settings.adjustable?'none':'auto',cursor:settings.adjustable?'grab':'default'}}/>
    </div>
    {settings.adjustable?<div className="image-editor-controls">
     <label>Enquadramento<select value={mode} onChange={event=>{setMode(event.target.value);setView(reset)}}>
      <option value="cover">Preencher e recortar</option><option value="contain">Mostrar imagem inteira</option>
     </select></label>
     <label>Zoom <input type="range" min="1" max="4" step="0.05" value={view.zoom}
      onChange={event=>setView(value=>({...value,zoom:Number(event.target.value)}))}/></label>
     <p>Arraste a imagem para ajustar a posição. A área exibida corresponde ao arquivo final.</p>
    </div>:<p className="image-editor-note">A imagem inteira será preservada. O tamanho será ajustado automaticamente.</p>}
    {error&&<p className="notice notice-error" role="alert">{error}</p>}
    <footer><button type="button" className="btn btn-outline" disabled={busy} onClick={()=>setView(reset)}>Ajustar automaticamente</button>
     <button type="button" className="btn btn-outline" disabled={busy} onClick={()=>{setMode(settings.mode);setView(reset)}}>Restaurar</button>
     <button type="button" className="btn btn-outline" disabled={busy} onClick={cancel}>Cancelar</button>
     <button type="button" className="btn btn-accent" disabled={busy} onClick={()=>void confirm()}>{busy?'Preparando…':'Usar imagem'}</button>
    </footer>
   </div>}
  </dialog>
 </>
}
