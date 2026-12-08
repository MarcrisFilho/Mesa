import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const modules = new Map(
  ['image-processing.js', 'image-profiles.js', 'portrait-storage.js', 'image-upload.js'].map(name => [
    `/${name}`,
    new URL(`../../src/lib/${name}`, import.meta.url),
  ])
)
const work = `async ({type,profile,thumbnailMissing})=>{
 const {inspectStoredImage}=await import('./image-processing.js')
 const source=new Blob([await (await fetch('./input')).arrayBuffer()],{type})
 const result=await inspectStoredImage(source,profile,{thumbnailMissing})
 for(const name of ['replacement','thumbnail'])if(result[name]){
  const output=await fetch('./'+name,{method:'POST',body:result[name]})
  if(!output.ok)throw Error('Falha ao devolver candidato local.')
  result[name]=true
 }
 return result
}`

function browserPath(explicit) {
  if (explicit) return explicit
  const installed = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(existsSync)
  if (!installed) throw Error('Indique um Chromium instalado com --browser ou MESA_CHROMIUM.')
  return installed
}

export async function withImageBrowser(executable, operation) {
  const profile = await mkdtemp(join(tmpdir(), 'mesa-maint-chrome-'))
  const route = '/' + randomUUID()
  let input, outputs, chrome, socket
  const server = createServer(async (req, res) => {
    try {
      const path = req.url.startsWith(route + '/') ? req.url.slice(route.length) : ''
      res.setHeader('Cache-Control', 'no-store')
      if (req.method === 'GET' && path === '/') {
        res.setHeader('Content-Type', 'text/html')
        res.end('<!doctype html><title>MESA • manutenção local</title>')
        return
      }
      if (req.method === 'GET' && modules.has(path)) {
        res.setHeader('Content-Type', 'text/javascript')
        res.end(await readFile(modules.get(path)))
        return
      }
      if (req.method === 'GET' && path === '/input' && input) {
        res.end(input)
        return
      }
      if (req.method === 'POST' && ['/replacement', '/thumbnail'].includes(path) && outputs) {
        const chunks = []
        let bytes = 0
        for await (const chunk of req) {
          bytes += chunk.byteLength
          if (bytes > 5 * 1024 * 1024) throw Error('Saída local acima de 5 MiB.')
          chunks.push(chunk)
        }
        outputs[path.slice(1)] = Buffer.concat(chunks)
        res.writeHead(204)
        res.end()
        return
      }
      res.writeHead(404)
      res.end()
    } catch {
      res.writeHead(400)
      res.end()
    }
  })
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const origin = `http://127.0.0.1:${server.address().port}`,
      url = origin + route + '/'
    chrome = spawn(
      browserPath(executable ?? process.env.MESA_CHROMIUM),
      [
        '--headless',
        '--no-first-run',
        '--disable-background-networking',
        '--no-default-browser-check',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        url,
      ],
      {windowsHide: true}
    )
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Chromium não iniciou no prazo.')), 15_000)
      const fail = () => {
        clearTimeout(timer)
        reject(Error('Chromium não pôde ser iniciado.'))
      }
      chrome.once('error', fail)
      chrome.once('exit', fail)
      chrome.stderr.on('data', chunk => {
        const match = String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)
        if (match) {
          clearTimeout(timer)
          resolve(match[1])
        }
      })
    })
    const targets = await (
      await fetch(`http://127.0.0.1:${port}/json/list`, {signal: AbortSignal.timeout(5000)})
    ).json()
    const target = targets.find(item => item.type === 'page')
    if (!target) throw Error('Não foi possível abrir uma aba local do Chromium.')
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('A conexão do Chromium excedeu o prazo.')), 5000)
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timer)
          resolve()
        },
        {once: true}
      )
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timer)
          reject(Error('Conexão local do Chromium indisponível.'))
        },
        {once: true}
      )
    })
    let id = 0
    const pending = new Map()
    socket.addEventListener('message', event => {
      const reply = JSON.parse(event.data)
      pending.get(reply.id)?.(reply)
    })
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const next = ++id,
          timer = setTimeout(() => {
            pending.delete(next)
            reject(Error('Processamento da imagem excedeu o prazo.'))
          }, 90_000)
        pending.set(next, reply => {
          clearTimeout(timer)
          pending.delete(next)
          if (reply.error) reject(Error('Chromium rejeitou a operação.'))
          else resolve(reply.result)
        })
        socket.send(JSON.stringify({id: next, method, params}))
      })
    await send('Page.navigate', {url})
    for (let attempt = 0; attempt < 50; attempt++) {
      const {result} = await send('Runtime.evaluate', {
        expression: `location.origin===${JSON.stringify(origin)}&&document.readyState==='complete'`,
        returnByValue: true,
      })
      if (result.value) break
      if (attempt === 49) throw Error('A página local de manutenção não abriu.')
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return await operation(async (bytes, options) => {
      input = bytes
      outputs = {}
      try {
        const result = await send('Runtime.evaluate', {
          expression: `(${work})(${JSON.stringify(options)})`,
          awaitPromise: true,
          returnByValue: true,
        })
        if (result.exceptionDetails) throw Error('Arquivo inválido ou falha na comparação de pixels.')
        return {...result.result.value, ...outputs}
      } finally {
        input = null
        outputs = null
      }
    })
  } finally {
    socket?.close()
    server.closeAllConnections()
    server.close()
    if (chrome?.pid && chrome.exitCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 1500)
        chrome.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
        chrome.kill()
      })
    }
    await rm(profile, {recursive: true, force: true, maxRetries: 3, retryDelay: 100}).catch(() => {})
  }
}
