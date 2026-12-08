import {uploadPrivateAsset} from './image-upload.js'
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export function validateImageFile(file, bytes, maxBytes = MAX_IMAGE_BYTES) {
  if (!file.size || file.size > maxBytes) throw new Error('A imagem excede o limite de tamanho permitido.')
  const png =
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71 &&
    bytes[4] === 13 &&
    bytes[5] === 10 &&
    bytes[6] === 26 &&
    bytes[7] === 10
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const webp =
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  if (!(
    (file.type === 'image/png' && png) ||
    (file.type === 'image/jpeg' && jpeg) ||
    (file.type === 'image/webp' && webp)
  ))
    throw new Error('Selecione um PNG, JPEG ou WebP válido.')
}
export async function uploadPortrait(client, target, prepared) {
  const blob = prepared?.blob ?? prepared
  validateImageFile(blob, new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
  const {data: asset, error} = await client
    .from('media_assets')
    .insert({...target, slot: 'portrait', mime_type: blob.type, byte_size: blob.size, visibility: 'target'})
    .select('*')
    .single()
  if (error) throw error
  let uploaded
  try {
    uploaded = await uploadPrivateAsset(client, asset, prepared)
  } catch {
    // Keep the reservation: the request might have succeeded before a network failure.
    throw new Error(
      'Upload não confirmado. A reserva foi mantida para recuperação; recarregue os retratos antes de tentar novamente.'
    )
  }
  return uploaded
}
export async function uploadCharacterToken(client, target, prepared) {
  const blob = prepared?.blob ?? prepared
  validateImageFile(blob, new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
  const {data: asset, error} = await client
    .from('media_assets')
    .insert({...target, slot: 'token', mime_type: blob.type, byte_size: blob.size, visibility: 'private'})
    .select('*')
    .single()
  if (error) throw error
  try {
    return await uploadPrivateAsset(client, asset, prepared)
  } catch {
    throw new Error(
      'Upload não confirmado. A reserva foi mantida para conferência; recarregue as imagens antes de tentar novamente.'
    )
  }
}
export async function removePortrait(client, asset) {
  const result = await client.storage.from('mesa-images').remove([asset.object_path])
  if (result.error) throw result.error
  const metadata = await client.from('media_assets').delete().eq('id', asset.id).select('id').maybeSingle()
  if (metadata.error) throw metadata.error
  if (!metadata.data) throw new Error('Arquivo removido, mas metadado não confirmado. Recarregue a lista.')
}
