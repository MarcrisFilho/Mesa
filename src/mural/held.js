// O documento do acervo que está na mão do mestre. Fica aqui, e não no evento de arrastar,
// para nada de fora da página se passar por ele.
export const DOC_TYPE = 'application/x-mesa-documento'
let held = null

export const heldDocument = event => (event.dataTransfer.types.includes(DOC_TYPE) ? held : null)
export const holdDocument = doc => ({
  draggable: true,
  onDragStart: event => {
    held = doc
    event.dataTransfer.effectAllowed = 'all'
    event.dataTransfer.setData(DOC_TYPE, doc.id)
  },
  onDragEnd: () => {
    held = null
  },
})
