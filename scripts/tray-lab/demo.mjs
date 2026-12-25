// Demonstração filmada da bandeja, com relógio controlado: cada quadro é desenhado e só então fotografado.
// Uso: node scripts/tray-lab/demo.mjs --saida=arquivo.mp4 [--sem-build]   (precisa de ffmpeg)
import {spawn} from 'node:child_process'
import {openTrayLab, DANTE} from './lab.mjs'

const out = process.argv.find(value => value.startsWith('--saida='))?.slice(8) ?? 'bandeja.mp4'
const FPS = 24
const lab = await openTrayLab({rebuild: !process.argv.includes('--sem-build')})
const film = spawn(
  'ffmpeg',
  [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-c:v',
    'mjpeg',
    '-r',
    String(FPS),
    '-i',
    '-',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    out,
  ],
  {stdio: ['pipe', 'inherit', 'inherit']}
)
const page = await lab.enter('ana', null, {viewport: {width: 1280, height: 800}})
page.setDefaultTimeout(9000)
await page.addInitScript(() => {
  if (location.protocol.startsWith('http')) localStorage.setItem('mesa:bandeja-visual', '3d')
})
await page.goto(lab.url + '/personagens/' + DANTE)
await page.locator('.character-sheet-view').first().waitFor()
await page.waitForTimeout(900)
// Ponteiro e legenda só da filmagem.
await page.evaluate(() => {
  const layer = document.createElement('div')
  layer.innerHTML = `<div id="film-text" style="position:fixed;left:24px;bottom:24px;z-index:9999;pointer-events:none;padding:10px 16px;border-radius:8px;background:#0b0b0bee;border:1px solid #b6a78b88;color:#e5dfd0;font:600 17px 'IBM Plex Sans',sans-serif"></div>
    <svg id="film-hand" width="26" height="26" viewBox="0 0 24 24" style="position:fixed;left:0;top:0;z-index:9999;pointer-events:none"><path d="M4 2l15 11-7 1-4 7z" fill="#fff" stroke="#000" stroke-width="1.4"/></svg>`
  document.body.append(layer)
})
await page.clock.install()
await page.clock.pauseAt(new Date(Date.now() + 1000))
let hand = [640, 420]
async function shoot(seconds) {
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    await page.clock.runFor(1000 / FPS)
    const frame = await page.screenshot({type: 'jpeg', quality: 88})
    if (!film.stdin.write(frame)) await new Promise(done => film.stdin.once('drain', done))
  }
}
const say = text => page.evaluate(value => (document.getElementById('film-text').textContent = value), text)
const place = async at => {
  hand = at
  await page.mouse.move(...at)
  await page.evaluate(
    ([x, y]) => (document.getElementById('film-hand').style.transform = `translate(${x}px,${y}px)`),
    at
  )
}
async function go(to, seconds = 0.5) {
  const from = hand,
    frames = Math.max(1, Math.round(seconds * FPS))
  for (let i = 1; i <= frames; i++) {
    const t = i / frames,
      e = t * t * (3 - 2 * t)
    await place([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e])
    await shoot(1 / FPS)
  }
}
async function press(locator) {
  const box = await locator.boundingBox()
  await go([box.x + box.width / 2, box.y + box.height / 2])
  await locator.click()
  await shoot(0.3)
}
const button = name => page.getByRole('button', {name, exact: true})
const tray = page.locator('.dice-tray')
const settled = async () => {
  await page.locator('.dice-stage[data-ready]').waitFor()
  await shoot(0.7)
}
async function toss() {
  const box = await page.locator('.dice-stage').boundingBox()
  const c = [box.x + box.width / 2, box.y + box.height / 2]
  await go([c[0], c[1] - 24], 0.4)
  for (const [dx, dy] of [
    [0, -24],
    [0, 0],
    [-24, 14],
    [24, 14],
    [-34, 0],
    [34, 0],
    [0, 30],
  ]) {
    await place([c[0] + dx, c[1] + dy])
    await page.mouse.down()
    if ((await tray.getAttribute('data-phase')) === 'held') break
    await page.mouse.up()
  }
  await say('Segurar reúne os dados. Agitar gira o conjunto.')
  for (const [dx, dy] of [
    [-70, -30],
    [70, 20],
    [-60, 40],
    [60, -40],
  ])
    await go([c[0] + dx, c[1] + dy], 0.28)
  await go([c[0] + 60, c[1] + 50], 0.25)
  // As últimas amostras em tempo real dão a força da soltura.
  for (let i = 1; i <= 6; i++) await place([c[0] + 60 - i * 16, c[1] + 50 - i * 14])
  await page.mouse.up()
  await say('Soltou: só agora o servidor resolve a jogada.')
  for (let i = 0; i < 60 && !(await page.locator('.dice-result').count()); i++) await shoot(0.125)
  await shoot(2.2)
}
const before = async () => (await lab.rolls()).length

await say('Rolagem livre: cada clique coloca um dado.')
await shoot(0.6)
await press(page.getByRole('tab', {name: /Dados/}))
await settled()
for (let i = 0; i < 3; i++) await press(page.getByRole('button', {name: /^Adicionar um d20\./}))
await shoot(0.5)
lab.next(3, 9, 18)
await toss()
await press(button('Concluir'))
await press(button('Cancelar sem lançar'))
await press(page.getByRole('tab', {name: /Combate/}))
await say('Percepção: a ficha já põe os dados certos na bandeja.')
await press(page.getByRole('button', {name: /Percepção/}).first())
await settled()
const waiting = await before()
await say('Pausa: nada é rolado enquanto o jogador não lança.')
await shoot(3)
if ((await before()) !== waiting) throw Error('rolou durante a pausa')
lab.next(3, 9, 18)
await toss()
await press(button('Concluir'))
await say('Ataque: primeiro só o acerto.')
await press(page.getByRole('button', {name: 'Rolar ataque de Katana'}))
await settled()
await shoot(1.8)
lab.next(20, 4, 11)
await toss()
await shoot(1.2)
await say('Crítico! O dano é outro lançamento.')
await press(button('Rolar dano crítico'))
await settled()
lab.next(5, 6)
await toss()
await shoot(0.6)
film.stdin.end()
await new Promise(done => film.on('close', done))
await lab.stop()
