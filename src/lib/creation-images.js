import {MAX_IMAGE_BYTES,preparePortrait,validateImageFile} from './portrait-storage.js'
export async function loadCreationImages(client,id){const {data,error}=await client.from('media_assets').select('*').eq('creation_id',id).eq('slot','image').order('created_at',{ascending:false});if(error)throw error;return data??[]}
export async function uploadCreationImage(client,id,file,{prepared=false}={}){const blob=prepared?file:await preparePortrait(file);if(!blob.size||blob.size>MAX_IMAGE_BYTES)throw new Error('Imagem acima de 5 MiB.')
 if(prepared)validateImageFile(blob,new Uint8Array(await blob.slice(0,12).arrayBuffer()))
 const {data:asset,error}=await client.from('media_assets').insert({creation_id:id,slot:'image',mime_type:blob.type,byte_size:blob.size,visibility:'target'}).select('*').single();if(error)throw error
 const result=await client.storage.from('mesa-images').upload(asset.object_path,blob,{contentType:blob.type,upsert:false});if(result.error)throw new Error('Envio não confirmado. Recarregue as imagens antes de tentar novamente. A reserva foi preservada para conferência.')
 return asset
}
export async function signedCreationImage(client,asset){const {data,error}=await client.storage.from('mesa-images').createSignedUrl(asset.object_path,60);if(error)throw error;return data.signedUrl}
export async function removeCreationImage(client,asset){const result=await client.storage.from('mesa-images').remove([asset.object_path]);if(result.error)throw result.error
 const {data,error}=await client.from('media_assets').delete().eq('id',asset.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('Arquivo removido; confirme a lista de imagens antes de repetir.')}
