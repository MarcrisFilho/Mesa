import test from 'node:test'
import assert from 'node:assert/strict'
import {decodeImage,drawImageFrame,exportImage,imageFrame,imagePlacement} from '../src/lib/image-processing.js'
import {imageProfile} from '../src/lib/image-profiles.js'
import {MAX_IMAGE_BYTES} from '../src/lib/portrait-storage.js'

const png=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0])
const webp=Uint8Array.from([82,73,70,70,0,0,0,0,87,69,66,80])

test('capas horizontais, verticais e quadradas mantêm proporção e recorte controlado',()=>{
 const horizontal=imageFrame(2900,1000,'cover')
 assert.deepEqual(horizontal,{width:1600,height:900,mode:'cover'})
 const vertical=imageFrame(800,1200,'cover')
 assert.equal(vertical.width,800);assert.equal(vertical.height,450)
 const crop=imagePlacement(800,1200,vertical)
 assert.equal(crop.width,800);assert.ok(crop.height>vertical.height);assert.ok(crop.y<0)
 const moved=imagePlacement(800,1200,vertical,{zoom:1.5,x:200,y:100})
 assert.equal(moved.x,0);assert.ok(moved.y>imagePlacement(800,1200,vertical,{zoom:1.5}).y)
 const square=imageFrame(500,500,'cover')
 assert.equal(square.width,500);assert.equal(square.height,281)
})

test('retratos, tokens, contain e free aplicam perfis sem distorção',()=>{
 assert.deepEqual(imageFrame(1800,2400,'portrait'),{width:900,height:1200,mode:'cover'})
 assert.deepEqual(imageFrame(1200,800,'portrait'),{width:600,height:800,mode:'cover'})
 assert.deepEqual(imageFrame(1024,1024,'token'),{width:512,height:512,mode:'cover'})
 const contain=imageFrame(600,300,'creation')
 assert.deepEqual(contain,{width:600,height:600,mode:'contain'})
 const placed=imagePlacement(600,300,contain)
 assert.equal(placed.width,600);assert.equal(placed.height,300);assert.equal(placed.y,150)
 const free=imageFrame(2400,1600,'map')
 assert.deepEqual(free,{width:2400,height:1600,mode:'free'})
 assert.equal(imagePlacement(2400,1600,free).x,0)
 assert.equal(imageFrame(9000,6000,'map').width<=8192,true)
 assert.deepEqual(imageFrame(50,50,'map'),{width:100,height:100,mode:'free'})
 assert.throws(()=>imageFrame(12000,100,'map'),/sem cortes/)
 assert.equal(imageProfile('unknown').mode,'free')
})

test('validação rejeita conteúdo falso, dimensão extrema e libera imagem maior que o limite final',async()=>{
 const old=globalThis.createImageBitmap
 let closed=0
 const file=new Blob([png,new Uint8Array(6*1024*1024)],{type:'image/png'})
 try{
  globalThis.createImageBitmap=async()=>({width:4000,height:3000,close(){closed++}})
  const bitmap=await decodeImage(file)
  assert.equal(bitmap.width,4000);bitmap.close()
  globalThis.createImageBitmap=async()=>({width:12000,height:3000,close(){closed++}})
  await assert.rejects(decodeImage(file),/24 megapixels/)
  await assert.rejects(decodeImage(new Blob([webp],{type:'image/png'})),/PNG, JPEG ou WebP válido/)
  globalThis.createImageBitmap=async()=>{throw new Error('decode failed')}
  await assert.rejects(decodeImage(new Blob([png],{type:'image/png'})),/corrompida/)
  assert.equal(closed,2)
 }finally{globalThis.createImageBitmap=old}
})

test('prévia e exportação usam o mesmo enquadramento; PNG preserva transparência e metadados',async()=>{
 const old=globalThis.document,draws=[],calls=[]
 const canvas=()=>({width:0,height:0,getContext:()=>({clearRect:()=>calls.push('clear'),save(){},scale(){},imageSmoothingEnabled:false,imageSmoothingQuality:'',drawImage:(...args)=>draws.push(args),restore(){}}),
  toBlob(callback,type){callback(new Blob([type==='image/png'?png:webp],{type}))}})
 globalThis.document={createElement:()=>canvas()}
 try{
  const bitmap={width:600,height:300}
  const frame=imageFrame(600,300,'creation')
  const preview=canvas();preview.width=150;preview.height=150
  drawImageFrame(preview,bitmap,frame)
  const result=await exportImage(bitmap,'creation','contain')
  assert.equal(result.blob.type,'image/png')
  assert.equal(result.width,600);assert.equal(result.height,600)
  assert.deepEqual(draws[0].slice(1),draws[1].slice(1))
  assert.equal(calls.includes('clear'),true)
 }finally{globalThis.document=old}
})

test('exportação reduz qualidade, respeita o limite final e falha sem confirmar arquivo inválido',async()=>{
 const old=globalThis.document
 const qualities=[]
 const canvas={width:0,height:0,getContext:()=>({clearRect(){},save(){},scale(){},drawImage(){},restore(){}}),
  toBlob(callback,type,quality){qualities.push(quality);callback(new Blob([webp,new Uint8Array(quality>=.9?MAX_IMAGE_BYTES:10)],{type}))}}
 globalThis.document={createElement:()=>canvas}
 try{
  const result=await exportImage({width:1800,height:700},'cover','cover')
  assert.equal(result.blob.type,'image/webp');assert.deepEqual(qualities.slice(0,2),[.9,.78])
  canvas.toBlob=callback=>callback(null)
  await assert.rejects(exportImage({width:1800,height:700},'cover','cover'),/5 MiB/)
 }finally{globalThis.document=old}
})

test('mapa já válido mantém bytes, resolução e proporção originais',async()=>{
 const source=new Blob([png,new Uint8Array(1024)],{type:'image/png'})
 const previous=globalThis.document
 let encoded=0
 globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({clearRect(){},save(){},scale(){},drawImage(){},restore(){}}),toBlob(){encoded++}})}
 try{
  const result=await exportImage({width:2400,height:1600},'map','free',{},source)
  assert.equal(result.blob,source)
  assert.deepEqual([result.width,result.height],[2400,1600])
  assert.equal(result.thumbnail,null)
  assert.equal(encoded,0)
 }finally{globalThis.document=previous}
})
