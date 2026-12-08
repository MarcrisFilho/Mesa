export async function thumbnailBase64(blob) {
  if (!blob || blob.type !== 'image/webp' || blob.size < 1 || blob.size > 64 * 1024) return null
  const magic = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  if (String.fromCharCode(...magic.slice(0, 4)) !== 'RIFF' || String.fromCharCode(...magic.slice(8, 12)) !== 'WEBP')
    return null
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  return btoa(binary)
}

export async function uploadPrivateAsset(client, asset, prepared) {
  const blob = prepared?.blob ?? prepared
  const uploaded = await client.storage
    .from('mesa-images')
    .upload(asset.object_path, blob, {contentType: blob.type, upsert: false})
  if (uploaded.error) throw uploaded.error
  if (!prepared?.thumbnail) return asset
  try {
    const thumbnail_data = await thumbnailBase64(prepared.thumbnail)
    if (!thumbnail_data) return asset
    const {data, error} = await client
      .from('media_assets')
      .update({thumbnail_data})
      .eq('id', asset.id)
      .select('id')
      .single()
    return !error && data?.id === asset.id ? {...asset, thumbnail_data} : asset
  } catch {
    return asset
  }
}
