// Bancada da demonstração: compila o app com um endereço de Supabase que não existe e serve em
// 127.0.0.1. Tudo o que tentar sair desta origem fica registrado e é recusado.
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {build, preview} from 'vite'

export const OUT = join(tmpdir(), 'mesa-demo-lab')
const dist = join(OUT, 'dist')

export async function startSite({port = 5188, rebuild = true} = {}) {
  process.env.VITE_SUPABASE_URL = 'https://supabase.invalid'
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_bancada'
  if (rebuild || !existsSync(dist))
    await build({logLevel: 'error', build: {outDir: dist, emptyOutDir: true, reportCompressedSize: false}})
  const server = await preview({
    logLevel: 'error',
    build: {outDir: dist},
    preview: {host: '127.0.0.1', port, strictPort: true},
  })
  const origin = `http://127.0.0.1:${port}`
  return {origin, close: () => server.close()}
}

export async function startBrowser({headless = true} = {}) {
  return chromium.launch({channel: 'chrome', headless})
}

// Página com registro de rede, erros e mensagens do console.
export async function newVisitor(browser, origin, {width = 1440, height = 900, ...options} = {}) {
  const context = await browser.newContext({viewport: {width, height}, locale: 'pt-BR', ...options})
  context.setDefaultTimeout(8000)
  const log = {outside: [], errors: [], requests: []}
  await context.route('**/*', route => {
    const url = route.request().url()
    log.requests.push(url)
    if (url.startsWith(origin) || /^(data|blob):/.test(url)) return route.continue()
    log.outside.push(url)
    return route.abort()
  })
  context.on('page', page => {
    page.on('pageerror', error => log.errors.push(String(error.stack ?? error).slice(0, 600)))
    page.on('console', message => message.type() === 'error' && log.errors.push(message.text().slice(0, 600)))
    page.on('websocket', socket => log.outside.push(socket.url()))
  })
  return {context, page: await context.newPage(), log}
}
