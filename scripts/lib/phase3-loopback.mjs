import {createHash} from 'node:crypto'
import {createServer} from 'node:http'

const websocketGuid = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function textFrame(payload) {
  const body = Buffer.from(JSON.stringify(payload))
  if (body.length > 0xffff) throw new Error('Mensagem de fixture maior que 65.535 B.')
  const header = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.alloc(4)
  if (body.length >= 126) {
    header[0] = 0x81
    header[1] = 126
    header.writeUInt16BE(body.length, 2)
  }
  return {frame: Buffer.concat([header, body]), jsonBytes: body.length}
}

export async function withPhase3Loopback(run) {
  const clients = new Map(),
    sockets = new Map()
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://127.0.0.1')
      const client = clients.get(req.headers['x-mesa-fixture'])
      if (!client) {
        res.writeHead(404).end()
        return
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = chunks.length === 0 ? null : JSON.parse(Buffer.concat(chunks))
      const data = await client.respond(req.method, path, body, req.headers)
      const bytes = JSON.stringify(data)
      res.writeHead(200, {'content-type': 'application/json', 'content-length': Buffer.byteLength(bytes)})
      res.end(bytes)
    } catch (cause) {
      res.writeHead(500, {'content-type': 'application/json'}).end(JSON.stringify({message: cause.message}))
    }
  })
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'],
      fixtureId = req.url.split('/').at(-1)
    if (!key || !clients.has(fixtureId)) {
      socket.destroy()
      return
    }
    const accept = createHash('sha1')
      .update(key + websocketGuid)
      .digest('base64')
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Connection: Upgrade',
        'Upgrade: websocket',
        'Sec-WebSocket-Accept: ' + accept,
        '',
        '',
      ].join('\r\n')
    )
    sockets.set(fixtureId, socket)
    socket.on('error', () => {})
    socket.on('close', () => {
      if (sockets.get(fixtureId) === socket) sockets.delete(fixtureId)
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  let next = 0
  try {
    return await run({
      origin,
      async connect({respond, receive}) {
        const key = String(++next)
        clients.set(key, {respond})
        let pending
        const ws = new WebSocket(origin.replace('http:', 'ws:') + '/fixture/' + key)
        const fail = () => pending?.reject(new Error('Conexão local foi encerrada antes da entrega.'))
        ws.addEventListener('close', fail)
        ws.addEventListener('message', event => {
          try {
            receive(JSON.parse(event.data))
            pending?.resolve()
          } catch (error) {
            pending?.reject(error)
          }
        })
        await new Promise((resolve, reject) => {
          ws.addEventListener('open', resolve, {once: true})
          ws.addEventListener('error', reject, {once: true})
        })
        return {
          key,
          async send(value) {
            const {frame, jsonBytes} = textFrame(value)
            await new Promise((resolve, reject) => {
              pending = {resolve, reject}
              sockets.get(key).write(frame, error => {
                if (error) reject(error)
              })
            })
            pending = undefined
            return {wsBytes: frame.length, jsonBytes}
          },
          close() {
            sockets.get(key)?.destroy()
            clients.delete(key)
          },
        }
      },
    })
  } finally {
    for (const socket of sockets.values()) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  }
}

export function virtualTimeouts() {
  let now = 0,
    next = 0
  const pending = new Map()
  return {
    setTimeout(fn, delay) {
      pending.set(++next, {due: now + delay, fn})
      return next
    },
    clearTimeout(id) {
      pending.delete(id)
    },
    advance(delay) {
      const end = now + delay
      while (pending.size) {
        const [id, job] = [...pending].sort((a, b) => a[1].due - b[1].due)[0]
        if (job.due > end) break
        now = job.due
        pending.delete(id)
        job.fn()
      }
      now = end
    },
  }
}
