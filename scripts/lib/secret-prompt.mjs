
import { emitKeypressEvents } from 'node:readline'

export async function secretPrompt(label) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('TTY_REQUIRED')
  }

  let value = ''
  let visible = false

  const render = () => {
    const displayed = visible ? value : '•'.repeat([...value].length)
    process.stdout.write('\r\x1b[2K' + label + displayed)
  }

  emitKeypressEvents(process.stdin)
  process.stdin.setRawMode(true)
  process.stdin.resume()

  process.stdout.write(label + ' (TAB para mostrar/ocultar) ')

  try {
    return await new Promise((resolve, reject) => {
      const onKey = (text, key = {}) => {
        if (key.ctrl && key.name === 'c') {
          finish()
          reject(new Error('CANCELLED'))
          return
        }

        if (key.name === 'return' || key.name === 'enter') {
          finish()
          resolve(value)
          return
        }

        if (key.name === 'tab') {
          visible = !visible
        } else if (key.name === 'backspace') {
          value = [...value].slice(0, -1).join('')
        } else if (
          text && !key.ctrl && !key.meta &&
          !/[\x00-\x1f\x7f]/.test(text)
        ) {
          value += text
        }

        render()
      }

      const finish = () => {
        process.stdin.off('keypress', onKey)
      }

      process.stdin.on('keypress', onKey)
    })
  } finally {
    process.stdin.setRawMode(false)
    process.stdin.pause()
    process.stdout.write('\n')
  }
}
