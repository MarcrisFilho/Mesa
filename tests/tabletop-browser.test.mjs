import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build, normalizePath, preview} from 'vite'

const chromium = [
  process.env.MESA_CHROMIUM,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find(path => path && existsSync(path))
const wait = ms => new Promise(resolveWait => setTimeout(resolveWait, ms))

async function pageClient(port, url, width, height) {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
    method: 'PUT',
    signal: AbortSignal.timeout(5000),
  })
  const target = await response.json()
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolveOpen, reject) => {
    const timeout = setTimeout(() => reject(Error('Não conectou ao navegador de teste.')), 5000)
    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timeout)
        resolveOpen()
      },
      {once: true}
    )
    socket.addEventListener(
      'error',
      () => {
        clearTimeout(timeout)
        reject(Error('WebSocket local indisponível.'))
      },
      {once: true}
    )
  })
  let sequence = 0
  const pending = new Map(),
    errors = []
  socket.addEventListener('message', event => {
    const reply = JSON.parse(event.data)
    pending.get(reply.id)?.(reply)
    if (reply.method === 'Runtime.exceptionThrown')
      errors.push(reply.params.exceptionDetails.exception?.description ?? reply.params.exceptionDetails.text)
    if (reply.method === 'Log.entryAdded' && reply.params.entry.level === 'error') errors.push(reply.params.entry.text)
  })
  const send = (method, params = {}, timeoutMs = 8000) =>
    new Promise((resolveRequest, reject) => {
      const id = ++sequence,
        timeout = setTimeout(() => {
          pending.delete(id)
          reject(Error(`Chromium não respondeu a ${method}.`))
        }, timeoutMs)
      pending.set(id, reply => {
        clearTimeout(timeout)
        pending.delete(id)
        reply.error ? reject(Error(reply.error.message)) : resolveRequest(reply.result)
      })
      socket.send(JSON.stringify({id, method, params}))
    })
  async function evaluate(fn, args, awaitPromise = false) {
    const output = await send('Runtime.evaluate', {
      expression: `(${fn})(${args.map(value => JSON.stringify(value)).join(',')})`,
      returnByValue: true,
      awaitPromise,
    })
    if (output.exceptionDetails)
      throw Error(output.exceptionDetails.exception?.description ?? output.exceptionDetails.text)
    return output.result.value
  }
  const read = (fn, ...args) => evaluate(fn, args)
  async function until(label, fn, ...args) {
    const value = await evaluate(
      async (source, params) => {
        const predicate = Function('return (' + source + ')')()
        const timeout = Date.now() + 5000
        do {
          const result = predicate(...params)
          if (result) return result
          await new Promise(resolve => setTimeout(resolve, 65))
        } while (Date.now() < timeout)
        return null
      },
      [fn.toString(), args],
      true
    )
    if (value) return value
    const diagnostic = await read(() => ({
      url: location.href,
      ready: document.readyState,
      body: document.body?.innerText.slice(-850),
      calls: window.mesaFixture?.calls.slice(-10),
    }))
    throw Error(`${label} não ficou disponível. ${JSON.stringify(diagnostic)}\n${errors.slice(-6).join('\n')}`)
  }
  function buttonPoint(text, scope) {
    const element = [...document.querySelectorAll(`${scope} button`)].find(
      button => button.textContent.trim() === text || button.getAttribute('aria-label') === text
    )
    if (!element || element.disabled || !element.getClientRects().length) return null
    element.scrollIntoView({block: 'nearest', inline: 'nearest'})
    const rect = element.getBoundingClientRect()
    return [rect.x + rect.width / 2, rect.y + rect.height / 2]
  }
  const mouse = (type, point, button = 'none', buttons = 0) =>
    send('Input.dispatchMouseEvent', {type, x: point[0], y: point[1], button, buttons, clickCount: 1})
  const press = async point => {
    await send('Page.bringToFront')
    await mouse('mouseMoved', point)
    await mouse('mousePressed', point, 'left', 1)
    await mouse('mouseReleased', point, 'left')
  }
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false})
  await send('Page.enable')
  const navigation = await send('Page.navigate', {url})
  if (navigation.errorText) throw Error(`${url}: ${navigation.errorText}`)
  return {
    read,
    until,
    press,
    reload: () => send('Page.reload'),
    front: () => send('Page.bringToFront'),
    size: (width, height) =>
      send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false}),
    offline: offline =>
      send('Network.emulateNetworkConditions', {offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1}),
    close: async () => {
      socket.close()
      await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`, {signal: AbortSignal.timeout(3000)}).catch(
        () => {}
      )
    },
    async click(text, scope = 'body') {
      await press(await until(text, buttonPoint, text, scope))
    },
    async drag(from, to) {
      await send('Page.bringToFront')
      await mouse('mouseMoved', from)
      await mouse('mousePressed', from, 'left', 1)
      for (let i = 1; i <= 5; i++)
        await mouse(
          'mouseMoved',
          [from[0] + ((to[0] - from[0]) * i) / 5, from[1] + ((to[1] - from[1]) * i) / 5],
          'left',
          1
        )
      await mouse('mouseReleased', to, 'left')
    },
    async screenshot(name) {
      if (!process.env.MESA_VISUAL_EVIDENCE) return
      await mkdir(process.env.MESA_VISUAL_EVIDENCE, {recursive: true})
      await send('Page.bringToFront')
      const {data} = await send('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false}, 18000)
      await writeFile(
        join(process.env.MESA_VISUAL_EVIDENCE, `${width}x${height}-${name}.png`),
        Buffer.from(data, 'base64')
      )
    },
  }
}

test(
  'Tabletop e ficha em Chromium com duas perspectivas e dois viewports',
  {skip: !chromium, timeout: 95_000},
  async t => {
    const fixture = normalizePath(fileURLToPath(new URL('./visual/homologacao-supabase.js', import.meta.url)))
    const entry = fileURLToPath(new URL('./visual/homologacao-tabletop.html', import.meta.url))
    const profile = await mkdtemp(join(tmpdir(), 'mesa-tabletop-browser-'))
    const outDir = join(profile, 'dist')
    let browser, server
    t.after(async () => {
      if (browser && browser.exitCode === null) {
        browser.kill()
        await wait(350)
      }
      if (server) {
        server.httpServer.closeAllConnections()
        await new Promise(resolveClose => server.httpServer.close(resolveClose))
      }
      if (dirname(resolve(profile)) === resolve(tmpdir()))
        await rm(profile, {recursive: true, force: true, maxRetries: 3, retryDelay: 150}).catch(() => {})
    })
    const compareMap = process.env.MESA_V21_MAP_BASELINE === '1'
    const initialImage = compareMap
      ? execFileSync('git', ['show', '9023602:src/components/PrivateImage.jsx'], {encoding: 'utf8'})
      : null
    await build({
      logLevel: 'error',
      define: {
        'import.meta.env.VITE_PERSIST_PRIVATE_IMAGES': '"true"',
        'import.meta.env.VITE_PERSIST_PRIVATE_IMAGES_C2': '"true"',
      },
      build: {outDir, rollupOptions: {input: entry}},
      plugins: [
        {
          name: 'mesa-homologacao-supabase',
          enforce: 'pre',
          resolveId(specifier) {
            if (specifier === './homologacao-supabase.js' || /(?:^|\/)lib\/supabase(?:\.js)?$/.test(specifier))
              return fixture
          },
          load(file) {
            if (initialImage && file.endsWith('/src/components/PrivateImage.jsx')) return initialImage
          },
        },
      ],
    })
    server = await preview({
      configFile: false,
      build: {outDir},
      preview: {host: '127.0.0.1', port: 0, strictPort: true},
      logLevel: 'error',
    })
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`
    browser = spawn(
      chromium,
      [
        '--headless',
        '--no-first-run',
        '--disable-background-networking',
        '--remote-debugging-port=0',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        `--user-data-dir=${join(profile, 'chrome')}`,
        'about:blank',
      ],
      {windowsHide: true, stdio: ['ignore', 'ignore', 'pipe']}
    )
    const port = await new Promise((resolvePort, reject) => {
      const timeout = setTimeout(() => reject(Error('Chromium não iniciou.')), 12000)
      browser.once('error', error => {
        clearTimeout(timeout)
        reject(error)
      })
      browser.stderr.on('data', chunk => {
        const match = String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)
        if (match) {
          clearTimeout(timeout)
          resolvePort(match[1])
        }
      })
    })
    const name = 'Sobrevivente de teste'
    const hasToken = () => Boolean(document.querySelector('.tt-world .tt-token-hit'))
    const scene = name => document.querySelector('.tt-scene-title')?.textContent.trim() === name
    const rectangle = () => {
      const {x, y, width, height} = document.querySelector('.tt-world').getBoundingClientRect()
      return [x, y, width, height]
    }
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080],
    ])
      await t.test(`${width} × ${height}`, async t => {
        const base = `${origin}/tests/visual/homologacao-tabletop.html?case=${width}`
        const master = await pageClient(port, base + '&role=master', width, height)
        const player = await pageClient(port, base + '&role=player', width, height)
        t.after(async () => {
          await player.close()
          await master.close()
        })
        for (const page of [master, player]) {
          await page.until('token inicial', hasToken)
          assert.deepEqual(await page.read(() => [innerWidth, innerHeight]), [width, height])
        }
        const mapWidth = await master.read(() => document.querySelector('.tt-viewport').clientWidth)
        const channels = await master.read(() => window.mesaFixture.channels())
        const masterNav = '.tt-master-nav',
          detailNav = '.tt-master-detail-nav'
        const openPanel = () => master.click('Painel do Mestre', '.tt-header')
        const closePanel = () => master.click('Fechar Painel do Mestre', '.tt-master-bar')
        await master.front()
        await master.until('mapa de homologação renderizado', () =>
          Boolean(document.querySelector('.tt-map')?.complete)
        )
        await master.read(() => {
          const original = document.querySelector('.tt-map'),
            src = original.src,
            fixture = window.mesaFixture,
            stats = fixture.imageStats()
          const sequence = [],
            probe = {
              original,
              src,
              sequence,
              start: stats,
              startInfo: fixture.mediaCalls.length,
              startCalls: fixture.calls.length,
              channels: fixture.channels(),
            }
          const sample = type => {
            const map = document.querySelector('.tt-map')
            sequence.push({
              type,
              visibility: document.visibilityState,
              time: Math.round(performance.now()),
              present: Boolean(map),
              same: map === original,
              srcSame: map?.src === src,
            })
          }
          const observer = new MutationObserver(() => sample('dom'))
          observer.observe(document.querySelector('.tt-world'), {
            childList: true,
            attributes: true,
            attributeFilter: ['src'],
            subtree: true,
          })
          const onVisibility = () => sample('visibility')
          document.addEventListener('visibilitychange', onVisibility)
          probe.stop = () => {
            observer.disconnect()
            document.removeEventListener('visibilitychange', onVisibility)
          }
          window.mesaFocusProbe = probe
        })
        for (let i = 0; i < 20; i++) {
          await player.front()
          await master.until('aba em segundo plano', () => document.visibilityState === 'hidden')
          await master.front()
          await master.until(
            'retorno da aba',
            () => document.visibilityState === 'visible' && document.querySelector('.tt-map')?.complete
          )
        }
        if (!compareMap) {
          await master.offline(true)
          await master.until('Chromium offline', () => !navigator.onLine)
          await master.read(() => window.mesaFixture.renew())
          await master.offline(false)
          await master.until('Chromium online', () => navigator.onLine)
          await master.read(() => window.mesaFixture.rejoin())
        }
        const focus = await master.read(() => {
          const probe = window.mesaFocusProbe,
            fixture = window.mesaFixture,
            last = fixture.imageStats()
          probe.stop()
          return {
            frames: probe.sequence,
            changed: probe.sequence.filter(row => !row.present || !row.same || !row.srcSame).length,
            info: fixture.mediaCalls
              .slice(probe.startInfo)
              .filter(([kind, path]) => kind === 'info' && path === 'fixture/5').length,
            sign: fixture.mediaCalls
              .slice(probe.startInfo)
              .filter(([kind, path]) => kind === 'sign' && path === 'fixture/5').length,
            downloads: last.downloads - probe.start.downloads,
            memoryHits: last.hits - probe.start.hits,
            channels: fixture.channels() - probe.channels,
            api: fixture.calls.slice(probe.startCalls),
          }
        })
        assert.ok(focus.frames.filter(row => row.type === 'visibility' && row.visibility === 'hidden').length >= 20)
        if (process.env.MESA_VISUAL_EVIDENCE) {
          await mkdir(process.env.MESA_VISUAL_EVIDENCE, {recursive: true})
          await writeFile(
            join(process.env.MESA_VISUAL_EVIDENCE, `${width}x${height}-foco${compareMap ? '-antes' : ''}.json`),
            JSON.stringify(focus, null, 2)
          )
        }
        if (compareMap) {
          assert.ok(focus.changed > 0)
          t.diagnostic(JSON.stringify({flickers: focus.changed, downloads: focus.downloads, sign: focus.sign}))
          return
        }
        assert.equal(focus.changed, 0)
        assert.equal(focus.sign, 0)
        assert.equal(focus.downloads, 0)
        assert.equal(focus.channels, 0)
        await master.screenshot('01-tabletop-fechado')
        await wait(220)
        const sceneReads = await master.read(() => window.mesaFixture.projections.length)
        assert.equal(await player.read(() => Boolean(document.querySelector('.tt-master-launch'))), false)
        await openPanel()
        await master.until('janela flutuante', () => Boolean(document.querySelector('#tt-master-window')))
        await master.click('Restaurar tamanho e posição do Painel do Mestre', '.tt-master-bar')
        assert.equal(await master.read(() => document.querySelector('.tt-viewport').clientWidth), mapWidth)
        await master.until('retrato no painel', () => Boolean(document.querySelector('.tt-master-card img')?.complete))
        await master.screenshot('02-painel-aberto')
        await player.screenshot('21-jogador-ferramentas')
        assert.equal(await player.read(() => Boolean(document.querySelector('.tt-token-list'))), false)
        const barPoint = await master.read(() => {
          const rect = document.querySelector('.tt-master-bar').getBoundingClientRect()
          return [rect.x + 65, rect.y + 20]
        })
        await master.drag(barPoint, [1, 1])
        const edge = await master.until('janela limitada à tela', () => {
          const {x, y} = document.querySelector('.tt-master-window').getBoundingClientRect()
          return (
            x === 8 && y === document.querySelector('.topbar').getBoundingClientRect().bottom + 4 && [x + 65, y + 20]
          )
        })
        const handle = await master.read(() => {
          const rect = document.querySelector('.tt-master-resize').getBoundingClientRect()
          return [rect.right - 3, rect.bottom - 3]
        })
        const geometry = () => {
          const {x, y, width, height} = document.querySelector('.tt-master-window').getBoundingClientRect()
          return [x, y, width, height]
        }
        const defaultSize = await master.read(geometry)
        const beforeResize = await master.read(() => [
          window.mesaFixture.calls.length,
          window.mesaFixture.storageCalls.length,
          window.mesaFixture.channels(),
        ])
        await master.drag(handle, [handle[0] - 230, handle[1] - 240])
        const smaller = await master.until(
          'painel menor',
          ([, , w, h]) => {
            const r = document.querySelector('.tt-master-window').getBoundingClientRect()
            return r.width < w && r.height < h && [r.x, r.y, r.width, r.height]
          },
          defaultSize
        )
        await master.screenshot('22-painel-menor')
        const smallHandle = await master.read(() => {
          const rect = document.querySelector('.tt-master-resize').getBoundingClientRect()
          return [rect.right - 3, rect.bottom - 3]
        })
        await master.drag(smallHandle, [smallHandle[0] + 355, smallHandle[1] + 270])
        await master.until(
          'painel maior',
          ([, , w, h]) => {
            const r = document.querySelector('.tt-master-window').getBoundingClientRect()
            return r.width > w && r.height > h
          },
          smaller
        )
        await master.screenshot('23-painel-maior')
        assert.deepEqual(
          await master.read(() => [
            window.mesaFixture.calls.length,
            window.mesaFixture.storageCalls.length,
            window.mesaFixture.channels(),
          ]),
          beforeResize
        )
        const bigger = await master.read(geometry)
        await closePanel()
        await openPanel()
        assert.deepEqual(await master.read(geometry), bigger)
        await master.size(1090, 650)
        await master.until('janela limitada após mudar resolução', () => {
          const r = document.querySelector('.tt-master-window').getBoundingClientRect()
          return r.right <= innerWidth && r.bottom <= innerHeight
        })
        await master.size(width, height)
        await master.until(
          'dimensões restauradas após resolução',
          ([x, y, w, h]) => {
            const r = document.querySelector('.tt-master-window').getBoundingClientRect()
            return r.x === x && r.y === y && r.width === w && r.height === h
          },
          bigger
        )
        await master.click('Restaurar tamanho e posição do Painel do Mestre', '.tt-master-bar')
        await master.until(
          'janela restaurada',
          ([x, y]) => {
            const rect = document.querySelector('.tt-master-window').getBoundingClientRect()
            return Math.abs(rect.x - x + 65) < 2 && Math.abs(rect.y - y + 20) < 2
          },
          barPoint
        )
        // Alarga pela borda esquerda: o resto confere lista e detalhe lado a lado.
        const leftEdge = await master.read(() => {
          const rect = document.querySelector('.tt-master-edge-w').getBoundingClientRect()
          return [rect.x + 3, rect.y + rect.height / 2]
        })
        await master.drag(leftEdge, [leftEdge[0] - 400, leftEdge[1]])
        await closePanel()
        await master.until('painel fechado', () => !document.querySelector('#tt-master-window'))
        await openPanel()
        assert.equal(await master.read(() => window.mesaFixture.channels()), channels)
        assert.equal(await master.read(() => window.mesaFixture.projections.length), sceneReads)
        await master.click('Cenas', masterNav)
        await master.screenshot('10-gerenciamento-de-cenas')
        await master.click('Mapa', masterNav)
        await master.click('Ocultação de áreas', '.tt-master-scene-tools')
        const [x, y, w, h] = await master.until('editor de ocultação', () => {
          const node = document.querySelector('.tt-fog-editor')
          if (!node) return null
          const {x, y, width, height} = node.getBoundingClientRect()
          return width && height ? [x, y, width, height] : null
        })
        const point = (u, v) => [x + w * u, y + h * v]
        await master.drag(point(0.045, 0.27), point(0.17, 0.69))
        await master.until('ocultação gravada', () => window.mesaFixture.calls.includes('save_tabletop_fog_area'))
        await player.until('máscara do jogador', () => document.querySelectorAll('.tt-fog-mask>div').length === 1)
        assert.equal(await player.read(() => Boolean(document.querySelector('.tt-fog-editor'))), false)
        const readableSignals = await player.read(() => window.mesaFixture.wire.length)
        await master.read(() => window.mesaFixture.seedHidden())
        await master.until('entidades ocultas para o mestre', () =>
          Boolean(document.querySelector('.tt-token-hit[title="Criatura encoberta"]'))
        )
        assert.equal(
          await player.read(() => JSON.stringify(window.mesaFixture.projections).includes('encobert')),
          false
        )
        assert.equal(await player.read(() => window.mesaFixture.wire.length), readableSignals)
        await master.click('Editar', '.tt-fog-tools')
        await master.click('Revelar', '.tt-fog-tools')
        await player.until('área revelada', () => document.querySelectorAll('.tt-fog-mask>div').length === 0)
        await player.until(
          'NPC, criatura e objeto revelados',
          () => document.querySelectorAll('.tt-token-hit[title*="encobert"]').length === 3
        )
        await player.screenshot('24-area-revelada')
        await master.click('Ocultar', '.tt-fog-tools')
        await player.until('área ocultada novamente', () => document.querySelectorAll('.tt-fog-mask>div').length === 1)
        const [px, py, pw, ph] = await player.read(rectangle)
        const before = await player.read(
          () => window.mesaFixture.calls.filter(name => name === 'move_tabletop_token').length
        )
        await player.drag([px + 0.22 * pw, py + 0.45 * ph], [px + 0.12 * pw, py + 0.46 * ph])
        await player.until('token atrás da cobertura', () => !document.querySelector('.tt-world .tt-token-hit'))
        await master.until(
          'posição sincronizada',
          () => Number.parseFloat(document.querySelector('.tt-token')?.style.getPropertyValue('--tt-x')) < 14
        )
        assert.equal(
          await player.read(() => window.mesaFixture.calls.filter(name => name === 'move_tabletop_token').length),
          before + 1
        )
        assert.deepEqual(
          await master.read(() => {
            const transform = document.querySelector('.tt-token').style
            return ['--tt-size', '--tt-rotation', '--tt-flipped'].map(property => transform.getPropertyValue(property))
          }),
          ['1', '17deg', '-1']
        )
        await master.screenshot('mestre-ocultacao')
        await player.screenshot('jogador-ocultacao')
        await master.click('Revelar', '.tt-fog-tools')
        await player.until('token revelado', hasToken)
        await master.click('Ocultar', '.tt-fog-tools')
        await player.until('token ocultado', () => !document.querySelector('.tt-world .tt-token-hit'))
        await master.click('Cenas', masterNav)
        await master.click('Colocar em cena', '.tt-master-scenes')
        await player.until('Estação para o jogador', scene, 'Estação')
        assert.equal(await player.read(hasToken), false)
        await master.click('Colocar em cena', '.tt-master-scenes')
        await player.until('Armazém para o jogador', scene, 'Armazém')
        await player.until('máscara persistida', () => document.querySelectorAll('.tt-fog-mask>div').length === 1)
        assert.equal(await player.read(hasToken), false)
        const station = await master.until('atalho da Estação', () => {
          const node = document.querySelector('[title="Visualizar Estação"]')
          if (!node) return null
          // A capa pode estar fora da área rolável do painel: traz para a vista antes de clicar.
          node.scrollIntoView({block: 'nearest'})
          const {x, y, width, height} = node.getBoundingClientRect()
          return [x + width / 2, y + height / 2]
        })
        await master.press(station)
        await master.until('Estação para o mestre', scene, 'Estação')
        await master.until('personagem fora da cena', () => !document.querySelector('.tt-world .tt-token-hit'))

        await master.click('Personagens', masterNav)
        await master.click('Adicionar', '.tt-master-roster')
        await master.screenshot('04-adicionar-entidades')
        // Pega o cartão da lista e solta no meio do mapa; a janela sai da frente sozinha.
        const carry = async text => {
          const from = await master.until(
              'cartão ' + text,
              wanted => {
                const card = [...document.querySelectorAll('[data-carry]')].find(
                  node => node.querySelector('strong')?.textContent === wanted
                )
                if (!card) return null
                card.scrollIntoView({block: 'nearest'})
                const {x, y, width, height} = card.getBoundingClientRect()
                return [x + width / 2, y + height / 2]
              },
              text
            ),
            to = await master.read(() => {
              const {x, y, width, height} = document.querySelector('.tt-world').getBoundingClientRect()
              return [x + width * 0.04, y + height / 2]
            })
          await master.drag(from, to)
        }
        await carry(name)
        await master.until('jogador posicionado', hasToken)
        for (const entity of [
          'Helena Valença',
          'Lívia das Sombras',
          'Espectro da Estação',
          'Vulto 1',
          'Vulto 2',
          'Vulto 3',
          'Vulto 4',
          'Vulto 5',
          'Vulto 6',
          'Vulto 7',
          'Vulto 8',
        ]) {
          await carry(entity)
          await master.until(
            'saída da lista de adicionar de ' + entity,
            text => {
              const card = [...document.querySelectorAll('.tt-master-card')].find(
                node => node.querySelector('strong').textContent === text
              )
              // Criatura continua na lista, para entrar de novo.
              return !card || card.textContent.includes('1 na mesa')
            },
            entity
          )
        }
        await master.read(() => {
          document.querySelector('.tt-master-free summary').click()
          const input = document.querySelector('input[placeholder="Nome do token"]')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Sedã da perícia')
          input.dispatchEvent(new Event('input', {bubbles: true}))
        })
        await carry('Sedã da perícia')
        await master.until('campo do token independente limpo', () => !document.querySelector('.tt-master-free-token'))
        await master.click('Voltar às entidades', '.tt-master-roster')
        await master.until('token independente', () =>
          [...document.querySelectorAll('.tt-master-card strong')].some(node => node.textContent === 'Sedã da perícia')
        )
        await master.read(() => {
          document.querySelector('.tt-master-roster-scroll').scrollTop = 0
        })
        assert.ok(
          await master.read(() => {
            const list = document.querySelector('.tt-master-roster-scroll')
            return list.scrollHeight > list.clientHeight
          })
        )
        await master.screenshot('03-entidades-da-cena')
        await master.click('Remover Vulto 8 da cena', '.tt-master-roster')
        await master.click('Remover da cena', '.tt-master-removal')
        await master.until(
          'remoção apenas da cena',
          () => !document.querySelector('[aria-label="Remover Vulto 8 da cena"]')
        )
        await master.click('Helena Valença', '.tt-master-roster')
        await master.click('Tokens', detailNav)
        await master.until('aparências da ficha do NPC', () =>
          document.querySelector('.character-token-text-list')?.textContent.includes('Máscara de ferro')
        )
        await master.screenshot('25-tokens-npc')
        await master.click('Usar Máscara de ferro', '.character-token-text-list')
        await master.until('NPC em modo manual', () =>
          document.querySelector('.tt-master-active-token')?.textContent.includes('Modo manualMáscara de ferro')
        )
        await master.click('Espectro da Estação', '.tt-master-roster')
        await master.click('Tokens', detailNav)
        await master.until('aparências da criatura', () =>
          document.querySelector('.character-token-text-list')?.textContent.includes('Manifestação')
        )
        await master.screenshot('26-tokens-criatura')
        await master.click('Cenas', masterNav)
        await master.click('Colocar em cena', '.tt-master-scenes')
        await player.until('Estação compartilhada', scene, 'Estação')
        await master.click('Personagens', masterNav)
        await master.click('Localizar ' + name, '.tt-master-roster')
        await master.click(name, '.tt-master-roster')
        await master.until(
          'recursos disponíveis',
          () =>
            !document.querySelector('[aria-label="Diminuir 5 PV"]')?.disabled &&
            Boolean(document.querySelector('[aria-label="PV atual"]'))
        )
        await master.screenshot('05-controle-individual')
        await master.screenshot('06-geral-recursos')
        const pvStart = await master.read(() => window.mesaFixture.read().sheet.resources.pv.current)
        const resourceBaseline = await master.read(() => window.mesaFixture.projections.length)
        await master.click('Diminuir 1 PE', '.tt-master-resources')
        await master.until('PE gravado', () => window.mesaFixture.read().sheet.resources.pe.current === 2)
        await master.click('Diminuir 1 SAN', '.tt-master-resources')
        await master.until(
          'PE e SAN gravados',
          () => window.mesaFixture.calls.filter(call => call === 'game-action').length >= 2
        )
        await master.click('Combate', detailNav)
        await master.until('ataques da ficha', () => Boolean(document.querySelector('.tt-master-sheet .attack-row')))
        assert.ok(await master.read(() => document.querySelectorAll('.tt-master-sheet .attack-row').length >= 7))
        await master.click('Atacar', '.tt-master-sheet')
        await master.until('ataque enviado', () => window.mesaFixture.calls.includes('dice-roll'))
        await master.screenshot('08-combate-individual')
        await master.click('Lívia das Sombras', '.tt-master-roster')
        await master.click('Combate', detailNav)
        await master.click('Rituais', '.tt-master-combat-nav')
        await master.until(
          'três rituais da ocultista',
          () => document.querySelectorAll('.tt-master-sheet .ritual-card').length === 3
        )
        const ritualRoll = await master.until('rolagem de ritual disponível', () =>
          document.querySelector('.tt-master-sheet .ritual-dice-chip[aria-label]')?.getAttribute('aria-label')
        )
        await master.click(ritualRoll, '.tt-master-sheet')
        await master.until(
          'ritual enviado',
          () => window.mesaFixture.calls.filter(call => call === 'dice-roll').length === 2
        )
        await master.screenshot('08b-rituais-ocultista')
        await master.click(name, '.tt-master-roster')
        await master.until('controle individual retornou', () =>
          Boolean(document.querySelector('.tt-master-resources'))
        )
        await master.screenshot('11-antes-de-zero-pv')
        await master.read(() => {
          const input = document.querySelector('[aria-label="PV atual"]')
          input.focus()
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '0')
          input.dispatchEvent(new Event('input', {bubbles: true}))
          input.blur()
        })
        await master.until('PV em zero', () => window.mesaFixture.read().sheet.resources.pv.current === 0)
        const complete = () => {
          const art = document.querySelector('.tt-token-art.tt-down'),
            img = art?.querySelector('img')
          return img?.complete && img.naturalWidth > 0
        }
        await master.until('token caído carregado', complete)
        await player.until('token caído no jogador', complete)
        assert.deepEqual(
          await master.read(() => {
            const element = document.querySelector('.tt-token-art.tt-down'),
              style = getComputedStyle(element)
            return [style.filter, style.opacity]
          }),
          ['none', '1']
        )
        await master.screenshot('12-token-caido-colorido')
        await player.reload()
        await player.until('aparência de queda persistida após recarregar', complete)
        await master.click('Aumentar 5 PV', '.tt-master-resources')
        await master.until('PV recuperado', () => window.mesaFixture.read().sheet.resources.pv.current > 0)
        await master.until('imagem anterior restaurada', () => {
          const art = document.querySelector('.tt-token.selected .tt-token-art'),
            image = art?.querySelector('img')
          return !art?.classList.contains('tt-down') && image?.complete && image.naturalWidth > 0
        })
        assert.equal(
          await master.read(
            index => window.mesaFixture.projections.slice(index).filter(response => response.reset).length,
            resourceBaseline
          ),
          0
        )
        assert.ok(pvStart > 0)
        const baseline = await master.read(() => ({
          rpc: window.mesaFixture.calls.length,
          storage: window.mesaFixture.storageCalls.length,
        }))
        await master.click('Tokens', detailNav)
        const switchSelector = '[aria-label="Disponibilidade de Traje da galeria"]'
        await master.until('catálogo', selector => Boolean(document.querySelector(selector)), switchSelector)
        assert.equal(
          await player.read(() => document.querySelector('.tt-right-nav').textContent.includes('Painel do Mestre')),
          false
        )
        async function toggle(selector, wanted) {
          const control = await master.read(loc => {
            const node = document.querySelector(loc)
            node.scrollIntoView({block: 'nearest'})
            const {x, y, width, height} = node.getBoundingClientRect()
            return [x + width / 2, y + height / 2]
          }, selector)
          await master.press(control)
          await master.until(
            'interruptor atualizado',
            (loc, checked) => {
              const node = document.querySelector(loc)
              return node && node.checked === checked && !node.disabled
            },
            selector,
            wanted
          )
        }
        await toggle(switchSelector, false)
        await player.until(
          'galeria fora da campanha',
          () => !document.querySelector('.tt-my-variations-list')?.textContent.includes('Traje da galeria')
        )
        for (const title of [
          'Token base',
          'Token de combate',
          'Token caído',
          'Traje de campanha',
          'Transformação secreta',
        ])
          assert.equal(
            await master.read(
              label => Boolean(document.querySelector(`[role="switch"][aria-label="Disponibilidade de ${label}"]`)),
              title
            ),
            true
          )
        await toggle('[aria-label="Disponibilidade de Traje de campanha"]', false)
        await toggle('[aria-label="Disponibilidade de Transformação secreta"]', true)
        const impact = await master.read(
          start => ({
            calls: window.mesaFixture.calls.slice(start.rpc),
            storage: window.mesaFixture.storageCalls.length - start.storage,
            images: document.querySelectorAll('.character-token-text-list img').length,
            width: document.querySelector('.tt-viewport').clientWidth,
            scroll: document.documentElement.scrollWidth > innerWidth,
          }),
          baseline
        )
        assert.equal(impact.width, mapWidth)
        assert.equal(impact.scroll, false)
        assert.equal(impact.images, 0)
        assert.equal(impact.storage, 0)
        assert.equal(impact.calls.includes('character-token-image'), false)
        assert.ok(impact.calls.includes('set_character_legacy_token_availability'))
        assert.equal(impact.calls.filter(call => call === 'manage_character_token_variant').length, 2)
        await master.read(() => {
          document.querySelector('.tt-master-detail-scroll').scrollTop = 0
        })
        await master.screenshot('07-tokens-textuais')
        const instance = await master.read(() => {
          const db = window.mesaFixture.read(),
            row = db.tokens.find(token => token.scene_id === db.active && token.campaign_character_id)
          return [row.id, row.x, row.y, row.size, row.rotation, row.flipped]
        })
        await toggle('[aria-label="Disponibilidade de Transformação secreta"]', false)
        await player.until(
          'aparência secreta indisponível no catálogo do jogador',
          () => !document.querySelector('.tt-my-variations-list')?.textContent.includes('Transformação secreta')
        )
        await master.click('Usar Transformação secreta', '.character-token-text-list')
        await master.until(
          'variante ativa no mapa',
          () => document.querySelector('.tt-master-active-token strong')?.textContent === 'Transformação secreta'
        )
        assert.deepEqual(
          await master.read(() => {
            const db = window.mesaFixture.read(),
              row = db.tokens.find(token => token.scene_id === db.active && token.campaign_character_id)
            return [row.id, row.x, row.y, row.size, row.rotation, row.flipped]
          }),
          instance
        )
        await master.screenshot('27-aparencia-personalizada')
        await master.click('Usar Token caído', '.character-token-text-list')
        await master.until(
          'caído escolhido com PV positivo',
          () =>
            document.querySelector('.tt-master-active-token strong')?.textContent === 'Token caído' &&
            window.mesaFixture.read().sheet.resources.pv.current > 0
        )
        await master.click('Restaurar automático', '.tt-master-active-token')
        await master.until('modo automático restaurado', () =>
          document.querySelector('.tt-master-active-token')?.textContent.includes('Modo automático')
        )
        await closePanel()
        await openPanel()
        await master.until(
          'seleção preservada',
          () => document.querySelector('.tt-master-detail-nav [aria-current]')?.textContent === 'Tokens'
        )
        await master.click('Combate', masterNav)
        await master.read(() => window.mesaFixture.startEncounter())
        await master.until('encontro ativo', () => Boolean(document.querySelector('[aria-label="Combate ativo"]')))
        await master.click('Próximo turno', '.tt-master-body')
        await master.until('rodada avançada', () =>
          document.querySelector('.tt-master-turn')?.textContent.includes('Rodada 2')
        )
        await master.screenshot('09a-combate-ativo')
        await closePanel()
        assert.equal(await master.read(() => window.mesaFixture.read().encounter.status), 'active')
        await openPanel()
        await master.click('Planejar combates', '.tt-master-body')
        await master.click('Novo combate', '.tt-master-body')
        await master.screenshot('09-gerenciamento-de-combate')
        await master.click('Personagens', masterNav)

        await master.click('Abrir ficha', '.tt-master-detail')
        await master.until(
          'ficha incorporada',
          text => document.querySelector('dialog.tt-sheet-modal[open] h1')?.textContent === text,
          name
        )
        assert.equal(
          await master.read(() => document.querySelector('dialog .resource-pv .resource-title b')?.textContent),
          '5'
        )
        await master.screenshot('ficha')
        await master.click('Evolução', 'dialog.tt-sheet-modal')
        await master.click('Evoluir para NEX 5%', 'dialog.tt-sheet-modal')
        await master.until('modal de evolução', () => Boolean(document.querySelector('.nex-modal')))
        assert.ok(
          await master.read(() => {
            const modal = document.querySelector('.nex-modal'),
              rect = modal.getBoundingClientRect()
            return (
              Boolean(modal.closest('dialog[open]')) &&
              rect.top >= 0 &&
              rect.bottom <= innerHeight &&
              rect.left >= 0 &&
              rect.right <= innerWidth
            )
          })
        )
        async function selectClass(index) {
          const card = await master.read(i => {
            const node = document.querySelectorAll('.nex-modal .class-card')[i],
              r = node.getBoundingClientRect()
            return [r.x + r.width / 2, r.y + r.height / 2]
          }, index)
          await master.press(card)
        }
        await selectClass(1)
        await master.until('escolha de Perito', () =>
          [...document.querySelectorAll('.nex-modal legend')].some(node =>
            node.textContent.startsWith('Perícias de Perito')
          )
        )
        await selectClass(2)
        await master.until(
          'três escolhas de ritual',
          () => document.querySelectorAll('.nex-modal .nex-ritual').length === 3
        )
        await selectClass(0)
        await master.until(
          'escolha clicável dentro da ficha',
          () => document.querySelector('.nex-modal .class-card')?.getAttribute('aria-pressed') === 'true'
        )
        await master.read(() => {
          const fields = [...document.querySelectorAll('.nex-modal select')]
          for (const [index, value] of ['luta', 'fortitude'].entries()) {
            fields[index].value = value
            fields[index].dispatchEvent(new Event('change', {bubbles: true}))
          }
        })
        await master.until('confirmação habilitada', () =>
          [...document.querySelectorAll('.nex-modal button')].some(
            button => button.textContent === 'Confirmar evolução' && !button.disabled
          )
        )
        await master.screenshot('evolucao')
        await master.click('Cancelar', '.nex-modal')
        assert.equal(await master.read(() => window.mesaFixture.read().sheet.identity.nex), 0)
        await master.click('Evoluir para NEX 5%', 'dialog.tt-sheet-modal')
        await master.until('evolução reaberta', () => Boolean(document.querySelector('.nex-modal .class-card')))
        await selectClass(0)
        await master.until('segunda seleção de classe', () => Boolean(document.querySelector('.nex-modal select')))
        for (const [index, value] of ['luta', 'fortitude'].entries()) {
          await master.read(
            (i, choice) => {
              const field = document.querySelectorAll('.nex-modal select')[i]
              field.value = choice
              field.dispatchEvent(new Event('change', {bubbles: true}))
            },
            index,
            value
          )
        }
        await master.click('Confirmar evolução', '.nex-modal')
        await master.until(
          'NEX confirmado na ficha',
          () => document.querySelector('.identity-nex strong')?.textContent.trim() === '5%'
        )
        await master.click('Fechar ficha', 'dialog.tt-sheet-modal')
        assert.equal(await master.read(() => Boolean(document.querySelector('dialog.tt-sheet-modal[open]'))), false)
        await master.click('Cenas', masterNav)
        const mansion = await master.until('cena Mansão', () => {
          const button = document.querySelector('[title="Visualizar Mansão"]')
          if (!button) return null
          button.scrollIntoView({block: 'nearest'})
          const r = button.getBoundingClientRect()
          return [r.x + r.width / 2, r.y + r.height / 2]
        })
        await master.press(mansion)
        await master.until('Mansão em preparação', scene, 'Mansão')
        await master.click('Personagens', masterNav)
        await master.click('Adicionar', '.tt-master-roster')
        await carry(name)
        await master.until(
          'três instâncias independentes',
          () =>
            new Set(
              window.mesaFixture
                .read()
                .tokens.filter(row => row.display_name === 'Sobrevivente de teste')
                .map(row => row.scene_id)
            ).size === 3
        )
        await master.screenshot('28-terceira-cena')
        await master.click('Restaurar tamanho e posição do Painel do Mestre', '.tt-master-bar')
        await master.drag(barPoint, edge)
        await master.drag(handle, [handle[0] - 230, handle[1] - 240])
        const persisted = await master.until(
          'janela redimensionada para persistência',
          ([, , w, h]) => {
            const r = document.querySelector('.tt-master-window').getBoundingClientRect()
            return r.width < w && r.height < h && [r.x, r.y, r.width, r.height]
          },
          defaultSize
        )
        await master.reload()
        await master.until('Tabletop após atualizar a página', hasToken)
        await openPanel()
        assert.deepEqual(await master.read(geometry), persisted)
        assert.equal(
          await master.read(
            () =>
              new Set(
                window.mesaFixture
                  .read()
                  .tokens.filter(row => row.display_name === 'Sobrevivente de teste')
                  .map(row => row.scene_id)
              ).size
          ),
          3
        )
        t.diagnostic(
          JSON.stringify({
            width,
            height,
            views: ['master', 'player'],
            impact,
            moves: 1,
            evolution: 'combatente confirmado; escolhas de especialista e ocultista exibidas',
          })
        )
      })
  }
)
