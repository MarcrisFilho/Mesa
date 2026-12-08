import {MAX_IMAGE_BYTES, validateImageFile} from './portrait-storage.js'
import {decodeImage, exportImage} from './image-processing.js'
import {uploadPrivateAsset} from './image-upload.js'
export async function loadCreationImages(client, id) {
  const {data, error} = await client
    .from('media_assets')
    .select('id,object_path,byte_size,created_at,slot')
    .eq('creation_id', id)
    .eq('slot', 'image')
    .order('created_at', {ascending: false})
  if (error) throw error
  return data ?? []
}
export async function uploadCreationImage(client, id, file, {prepared = false} = {}) {
  let image = file
  if (!prepared) {
    const bitmap = await decodeImage(file)
    try {
      image = await exportImage(bitmap, 'creation', undefined, {}, file)
    } finally {
      bitmap.close()
    }
  }
  const blob = image.blob ?? image
  if (!blob.size || blob.size > MAX_IMAGE_BYTES) throw new Error('Imagem acima de 5 MiB.')
  validateImageFile(blob, new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
  const {data: asset, error} = await client
    .from('media_assets')
    .insert({creation_id: id, slot: 'image', mime_type: blob.type, byte_size: blob.size, visibility: 'target'})
    .select('*')
    .single()
  if (error) throw error
  try {
    return await uploadPrivateAsset(client, asset, image)
  } catch {
    throw new Error(
      'Envio não confirmado. Recarregue as imagens antes de tentar novamente. A reserva foi preservada para conferência.'
    )
  }
}
export async function removeCreationImage(client, asset) {
  const result = await client.storage.from('mesa-images').remove([asset.object_path])
  if (result.error) throw result.error
  const {data, error} = await client.from('media_assets').delete().eq('id', asset.id).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Arquivo removido; confirme a lista de imagens antes de repetir.')
}
