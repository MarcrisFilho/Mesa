// O pano e a fibra do papel nascem como SVG com ruído (poucos bytes, sem arquivo para baixar),
// mas o navegador recalcula esse ruído a cada repintura. Aqui viram bitmap uma única vez.
const baked = new Map()

function bake(source) {
  const image = new Image()
  image.src = source
  return image.decode().then(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d').drawImage(image, 0, 0)
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    return `url("${URL.createObjectURL(blob)}")`
  })
}

// Se algo falhar, o SVG original continua valendo: só fica mais pesado.
// Uso: ref={bakeTextures}.
export function bakeTextures(element) {
  if (element) void apply(element)
}
async function apply(element) {
  const style = getComputedStyle(element)
  await Promise.all(
    ['--cloth', '--fiber', '--dust'].map(async name => {
      if (!baked.has(name)) {
        const source = /^url\("(data:.*)"\)$/s.exec(style.getPropertyValue(name).trim())?.[1]
        if (!source) return
        baked.set(name, bake(source))
      }
      const value = await baked.get(name).catch(() => null)
      if (value) element.style.setProperty(name, value)
    })
  )
}
