import {MAX_IMAGE_BYTES,validateImageFile} from './portrait-storage.js'

export async function prepareTabletopMap(file) {
 validateImageFile(file,new Uint8Array(await file.slice(0,12).arrayBuffer()))
 const bitmap=await createImageBitmap(file)
 try {
  if(bitmap.width<100||bitmap.height<100||bitmap.width>8192||bitmap.height>8192||bitmap.width*bitmap.height>16000000)
   throw new Error('O mapa precisa ter entre 100 e 8192 pixels por lado e até 16 megapixels.')
  if(file.size>MAX_IMAGE_BYTES)throw new Error('O mapa deve ter até 5 MiB.')
  return {blob:file,width:bitmap.width,height:bitmap.height}
 } finally {bitmap.close()}
}
