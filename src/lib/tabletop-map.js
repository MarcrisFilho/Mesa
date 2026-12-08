import {validateImageFile} from './portrait-storage.js'

export async function prepareTabletopMap(input) {
  const file = input.blob ?? input
  validateImageFile(file, new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  // The editor has already decoded and validated these exported dimensions.
  const image = input.blob ? input : await createImageBitmap(file)
  try {
    const {width, height} = image
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 100 ||
      height < 100 ||
      width > 8192 ||
      height > 8192 ||
      width * height > 16000000
    )
      throw new Error('O mapa precisa ter entre 100 e 8192 pixels por lado e até 16 megapixels.')
    return {blob: file, width, height}
  } finally {
    if (!input.blob) image.close()
  }
}
