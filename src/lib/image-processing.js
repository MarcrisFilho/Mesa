import {MAX_IMAGE_BYTES,validateImageFile} from './portrait-storage.js'
import {IMAGE_PIXEL_LIMIT,IMAGE_SOURCE_LIMIT,imageProfile} from './image-profiles.js'

export async function decodeImage(file){
 if(!file||file.size>IMAGE_SOURCE_LIMIT)throw new Error('Selecione uma imagem de até 32 MiB.')
 validateImageFile(file,new Uint8Array(await file.slice(0,12).arrayBuffer()),IMAGE_SOURCE_LIMIT)
 let bitmap
 try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}
 catch{throw new Error('A imagem está corrompida ou não pôde ser aberta neste navegador.')}
 if(!bitmap.width||!bitmap.height||bitmap.width>12000||bitmap.height>12000||bitmap.width*bitmap.height>IMAGE_PIXEL_LIMIT){
  bitmap.close()
  throw new Error('A imagem ultrapassa o limite seguro de 24 megapixels e 12 mil pixels por lado.')
 }
 return bitmap
}

export function imageFrame(width,height,profileName,mode=imageProfile(profileName).mode){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw new Error('Dimensões inválidas.')
 const profile=imageProfile(profileName)
 if(!['cover','contain','free'].includes(mode))throw new Error('Modo de enquadramento inválido.')
 if(mode==='free'){
  if(!profile.maxSide||!profile.maxPixels)throw new Error('Este perfil exige enquadramento fixo.')
  let scale=Math.min(1,profile.maxSide/Math.max(width,height),Math.sqrt(profile.maxPixels/(width*height)))
  if(profile.minSide)scale=Math.max(scale,profile.minSide/Math.min(width,height))
  const outWidth=Math.max(1,Math.floor(width*scale)),outHeight=Math.max(1,Math.floor(height*scale))
  if(outWidth>profile.maxSide||outHeight>profile.maxSide||outWidth*outHeight>profile.maxPixels)
   throw new Error('A proporção desta imagem não cabe nos limites do mapa sem cortes.')
  return {width:outWidth,height:outHeight,mode}
 }
 if(!profile.width||!profile.height)throw new Error('Este perfil usa a proporção original.')
 const scale=mode==='cover'
  ?Math.min(1,width/profile.width,height/profile.height)
  :Math.min(1,Math.max(width/profile.width,height/profile.height))
 return {width:Math.max(1,Math.round(profile.width*scale)),height:Math.max(1,Math.round(profile.height*scale)),mode}
}

export function imagePlacement(sourceWidth,sourceHeight,frame,view={zoom:1,x:0,y:0}){
 const base=frame.mode==='cover'
  ?Math.max(frame.width/sourceWidth,frame.height/sourceHeight)
  :Math.min(frame.width/sourceWidth,frame.height/sourceHeight)
 const zoom=Math.max(1,Math.min(4,Number(view.zoom)||1)),width=sourceWidth*base*zoom,height=sourceHeight*base*zoom
 let x=(frame.width-width)/2+(Number(view.x)||0),y=(frame.height-height)/2+(Number(view.y)||0)
 if(frame.mode==='cover'){
  x=Math.min(0,Math.max(frame.width-width,x))
  y=Math.min(0,Math.max(frame.height-height,y))
 }else{
  x=Math.min(frame.width,Math.max(-width,x))
  y=Math.min(frame.height,Math.max(-height,y))
 }
 return {x,y,width,height,zoom}
}

export function drawImageFrame(canvas,bitmap,frame,view={}){
 const ctx=canvas.getContext('2d')
 if(!ctx)throw new Error('O navegador não conseguiu abrir a área de edição.')
 const placement=imagePlacement(bitmap.width,bitmap.height,frame,view)
 ctx.clearRect(0,0,canvas.width,canvas.height)
 ctx.save()
 ctx.scale(canvas.width/frame.width,canvas.height/frame.height)
 ctx.imageSmoothingEnabled=true
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(bitmap,placement.x,placement.y,placement.width,placement.height)
 ctx.restore()
 return placement
}

const toBlob=(canvas,type,quality)=>new Promise(resolve=>canvas.toBlob(resolve,type,quality))
const thumbnailWidth={cover:460,sceneCover:460,portrait:240,token:320,creation:200,clue:320,other:320}
async function createThumbnail(canvas,profileName){
 const limit=thumbnailWidth[profileName]
 if(!limit)return null
 const thumb=document.createElement('canvas'),scale=Math.min(1,limit/Math.max(canvas.width,canvas.height))
 thumb.width=Math.max(1,Math.round(canvas.width*scale));thumb.height=Math.max(1,Math.round(canvas.height*scale))
 try{
  const context=thumb.getContext('2d');if(!context)return null
  context.imageSmoothingEnabled=true;context.imageSmoothingQuality='high'
  context.drawImage(canvas,0,0,thumb.width,thumb.height)
  for(const quality of [.78,.65,.5]){
   const blob=await toBlob(thumb,'image/webp',quality)
   if(blob?.type==='image/webp'&&blob.size>0&&blob.size<=64*1024)return blob
  }
  return null
 }finally{thumb.width=0;thumb.height=0}
}
export async function exportImage(bitmap,profileName,mode,view={},source=null){
 const profile=imageProfile(profileName),frame=imageFrame(bitmap.width,bitmap.height,profileName,mode)
 const canvas=document.createElement('canvas')
 canvas.width=frame.width;canvas.height=frame.height
 try{
  drawImageFrame(canvas,bitmap,frame,view)
  if(profileName==='map'&&source&&source.size<=MAX_IMAGE_BYTES&&frame.width===bitmap.width&&frame.height===bitmap.height)
   return {blob:source,width:frame.width,height:frame.height,thumbnail:null}
  const formats=profileName==='map'
   ?[['image/png'],['image/webp',.92],['image/webp',.85],['image/webp',.78]]
   :profile.transparency?[['image/png'],['image/webp',.9],['image/webp',.78],['image/webp',.65]]
   :[['image/webp',.9],['image/webp',.78],['image/webp',.65]]
  const candidates=[]
  for(const [type,quality] of formats){
   const blob=await toBlob(canvas,type,quality)
   if(!blob||blob.size<1||blob.size>MAX_IMAGE_BYTES)continue
   try{validateImageFile(blob,new Uint8Array(await blob.slice(0,12).arrayBuffer()));candidates.push(blob)}
   catch{/* formato não suportado pelo navegador; tentar outro */ }
   if(profileName==='map'&&candidates.length)break
   if(type==='image/webp'&&candidates.some(candidate=>candidate.type==='image/webp'))break
  }
  if(candidates.length){
   const png=candidates.find(blob=>blob.type==='image/png'),webp=candidates.find(blob=>blob.type==='image/webp')
   const blob=png&&(!webp||png.size<=webp.size*1.1)?png:webp??png
   return {blob,width:frame.width,height:frame.height,thumbnail:await createThumbnail(canvas,profileName).catch(()=>null)}
  }
  throw new Error('Não foi possível gerar a imagem dentro do limite de 5 MiB.')
 }finally{canvas.width=0;canvas.height=0}
}
