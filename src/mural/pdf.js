import * as pdfjs from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = worker

// Cada página vira imagem e texto separados. O PDF original não sobe: assim nenhuma página
// escondida, anexo ou metadado chega perto dos jogadores.
export async function pdfPages(file, limit) {
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    enableXfa: false,
  })
  let pdf
  try {
    pdf = await task.promise
  } catch (error) {
    throw new Error(
      error?.name === 'PasswordException'
        ? `${file.name}: PDF com senha. Remova a senha e tente de novo.`
        : `${file.name}: não foi possível ler este PDF.`
    )
  }
  if (pdf.numPages > limit) {
    await task.destroy()
    throw new Error(`${file.name}: ${pdf.numPages} páginas. O limite por documento é ${limit}.`)
  }
  const pages = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const content = await page.getTextContent()
    const body = content.items
      .map(item => (item.str ?? '') + (item.hasEOL ? '\n' : ''))
      .join('')
      .trim()
      .slice(0, 60_000)
    pages.push({
      body,
      render: async () => {
        const base = page.getViewport({scale: 1}),
          viewport = page.getViewport({scale: Math.min(4, 1600 / Math.max(base.width, base.height))})
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({canvas, viewport, background: '#fff'}).promise
        page.cleanup()
        return canvas
      },
    })
  }
  return {pages, close: () => task.destroy()}
}
