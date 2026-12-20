// Cenas da página inicial: telas reais do MESA com dados inventados.
// node scripts/redesign-lab/scenes.mjs   (grava public/assets/pasta/cena-*-v1.webp)
import {writeFile} from 'node:fs/promises'
import {CASE as MURAL_CASE, artwork, openLab as openMural} from '../mural-lab/lab.mjs'
import {story} from '../mural-lab/story.mjs'
import {CASE, PEOPLE, SCENE, openLab, uid} from './lab.mjs'

const target = name => new URL(`../../public/assets/pasta/cena-${name}-v1.webp`, import.meta.url)
// PNG para WebP no próprio Chrome: sem biblioteca de imagem no projeto.
async function encode(browser, png, name, width, height, quality = 0.8) {
  const page = await browser.newPage()
  const data = await page.evaluate(
    async ([source, width, height, quality]) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + source
      await image.decode()
      const canvas = document.createElement('canvas')
      Object.assign(canvas, {width, height})
      const context = canvas.getContext('2d')
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, width, height)
      return canvas.toDataURL('image/webp', quality).split(',')[1]
    },
    [png.toString('base64'), width, height, quality]
  )
  await page.close()
  await writeFile(target(name), Buffer.from(data, 'base64'))
  console.log(name, Math.round((data.length * 3) / 4 / 1024), 'kB')
}

const plan = () => {
  const boards = Array.from({length: 22}, (_, n) => `M60 ${70 + n * 36}H1540`).join('')
  const shelf = (x, y, w, h) =>
    `<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="4" fill="#3d4540" stroke="#151816" stroke-width="4"/>${Array.from({length: Math.floor(w / 46)}, (_, n) => `<rect x="${8 + n * 46}" y="8" width="36" height="${h - 16}" fill="#54605a" stroke="#1d211f" stroke-width="2"/><path d="M${18 + n * 46} ${h / 2}h16" stroke="#b6a78b" stroke-width="4"/>`).join('')}</g>`
  const desk = (x, y) =>
    `<g transform="translate(${x} ${y})"><rect width="190" height="92" rx="6" fill="#6b4a2c" stroke="#22170d" stroke-width="5"/><rect x="18" y="18" width="52" height="64" fill="#ded3ba" transform="rotate(-7 44 50)"/><rect x="92" y="26" width="46" height="36" fill="#c9b78f" transform="rotate(5 115 44)"/><circle cx="164" cy="28" r="12" fill="#d8b05c"/><rect x="66" y="100" width="58" height="40" rx="10" fill="#3b2418" stroke="#170e08" stroke-width="4"/></g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><defs><radialGradient id="a" cx=".3" cy=".4" r=".4"><stop offset="0" stop-color="#ffd48a" stop-opacity=".4"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><radialGradient id="b" cx=".8" cy=".62" r=".34"><stop offset="0" stop-color="#ffd48a" stop-opacity=".26"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><radialGradient id="v" r=".76"><stop offset=".5" stop-opacity="0"/><stop offset="1" stop-opacity=".62"/></radialGradient></defs>
<rect width="1600" height="900" fill="#0f0e0c"/><rect x="60" y="60" width="1480" height="780" fill="#57452f"/><path d="${boards}" stroke="#33281a" stroke-width="2.5"/>
<rect x="1010" y="60" width="530" height="780" fill="#4b5350"/><path d="${Array.from({length: 9}, (_, n) => `M${1010 + n * 62} 60V840`).join('')}${Array.from({length: 13}, (_, n) => `M1010 ${60 + n * 62}H1540`).join('')}" stroke="#39403d" stroke-width="3"/>
<rect x="300" y="300" width="420" height="270" fill="#5c2a25" stroke="#94704b" stroke-width="7"/><rect x="326" y="326" width="368" height="218" fill="none" stroke="#94704b" stroke-width="2"/>
${shelf(96, 78, 420, 52)}${shelf(560, 78, 380, 52)}${shelf(96, 770, 520, 52)}${shelf(1060, 78, 440, 52)}${shelf(1440, 250, 60, 300)}
${desk(415, 385)}${desk(1130, 420)}<g fill="#5f452a" stroke="#24180d" stroke-width="4"><rect x="1080" y="700" width="96" height="84"/><path d="M1080 700l96 84M1176 700l-96 84"/><rect x="1190" y="724" width="70" height="62"/><path d="M1190 724l70 62M1260 724l-70 62"/></g>
<g fill="none" stroke="#14110e" stroke-width="18"><rect x="60" y="60" width="1480" height="780"/><path d="M1010 60V330M1010 450V840M700 840V690M60 640H330M450 640H700"/></g>
<g fill="none" stroke="#e5dfd0" stroke-opacity=".55" stroke-width="3" stroke-dasharray="9 9"><path d="M1010 330A120 120 0 0 1 1130 450M330 640A120 120 0 0 0 450 760"/></g>
<rect width="1600" height="900" fill="url(#a)"/><rect width="1600" height="900" fill="url(#b)"/><rect width="1600" height="900" fill="url(#v)"/></svg>`
}

const only = process.argv[2] ?? ''
const gpu = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11']
let faces
if (only !== 'app') {
  const L = await openMural({rebuild: true})
  await story(L)
  faces = await artwork(
    L.browser,
    [3, 4].map(seed => ['retrato', seed, 1200, 1500])
  )
  const page = await L.enter('helena', {
    path: `/campanhas/${MURAL_CASE}/mural`,
    deviceScaleFactor: 2,
    viewport: {width: 1100, height: 825},
  })
  await page.waitForTimeout(1800)
  await page
    .getByRole('button', {name: 'Fechar painel'})
    .click({timeout: 3000})
    .catch(() => {})
  await page.keyboard.press('0')
  await page.waitForTimeout(1600)
  await encode(L.browser, await page.screenshot(), 'mural', 1100, 825)
  await L.stop()
}

const lab = await openLab({args: gpu})
try {
  faces ??= await artwork(
    lab.browser,
    [3, 4].map(seed => ['retrato', seed, 1200, 1500])
  )
  const painter = await lab.browser.newPage()
  const map = await painter.evaluate(async svg => {
    const image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), {width: 1600, height: 900})
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', 0.9).split(',')[1]
  }, plan())
  // Retratos em círculo para os tokens e a capa reduzida da cena.
  const round = (art, ring) =>
    painter.evaluate(
      async ([art, ring]) => {
        const image = new Image()
        image.src = 'data:image/webp;base64,' + art
        await image.decode()
        const canvas = Object.assign(document.createElement('canvas'), {width: 320, height: 320})
        const c = canvas.getContext('2d')
        c.beginPath()
        c.arc(160, 160, 150, 0, 7)
        c.save()
        c.clip()
        c.drawImage(image, 0, image.height * 0.08, image.width, image.width, 0, 0, 320, 320)
        c.restore()
        c.lineWidth = 14
        c.strokeStyle = ring
        c.stroke()
        return canvas.toDataURL('image/webp', 0.9).split(',')[1]
      },
      [art, ring]
    )
  const small = await painter.evaluate(async art => {
    const image = new Image()
    image.src = 'data:image/webp;base64,' + art
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), {width: 256, height: 144})
    canvas.getContext('2d').drawImage(image, 0, 0, 256, 144)
    return canvas.toDataURL('image/webp', 0.8).split(',')[1]
  }, map)
  const tokens = [
    [uid(40), await round(faces.get('retrato-4-1200-1500').full, '#e5dfd0')],
    [uid(41), await round(faces.get('retrato-3-1200-1500').full, '#b6a78b')],
  ]
  await painter.close()
  const store = (slot, art) =>
    lab.asUser(PEOPLE.mestre.id, async tx => {
      const bytes = Buffer.from(art, 'base64')
      const row = (
        await tx.query(
          "insert into public.media_assets(campaign_id,slot,mime_type,byte_size,visibility) values($1,$2,'image/webp',$3,'private') returning id,object_path",
          [CASE, slot, bytes.length]
        )
      ).rows[0]
      await tx.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [row.object_path])
      lab.files.set(row.object_path, bytes)
      return row.id
    })
  const {rows} = await lab.admin(db => db.query('select id,slot,object_path,character_id from public.media_assets'))
  for (const row of rows) {
    const art = row.slot === 'image' ? map : row.slot === 'portrait' ? faces.get('retrato-4-1200-1500').full : null
    if (art) lab.files.set(row.object_path, Buffer.from(art, 'base64'))
    if (row.slot === 'portrait')
      await lab.admin(db =>
        db.query('update public.media_assets set thumbnail_data=$1 where id=$2', [
          faces.get('retrato-4-1200-1500').thumb,
          row.id,
        ])
      )
  }
  // Semente direta no banco em memória, como em lab.mjs: os gatilhos voltam logo depois.
  const direct = run =>
    lab.admin(async db => {
      await db.exec(
        'alter table public.tabletop_tokens disable trigger user; alter table public.campaign_characters disable trigger user'
      )
      await run(db)
      await db.exec(
        'alter table public.tabletop_tokens enable trigger user; alter table public.campaign_characters enable trigger user'
      )
    })
  for (const [token, art] of tokens) {
    const asset = await store('image', art)
    await direct(db => db.query('update public.tabletop_tokens set image_asset_id=$1 where id=$2', [asset, token]))
  }
  await direct(async db => {
    await db.query("update public.tabletop_tokens set display_name='Helena',x=.3,y=.66 where id=$1", [uid(40)])
    await db.query('update public.tabletop_tokens set x=.52,y=.5 where id=$1', [uid(41)])
  })
  const cover = await store('scene_cover', map)
  await lab.admin(db => db.query('update public.media_assets set thumbnail_data=$1 where id=$2', [small, cover]))
  await lab.admin(db => db.query('update public.tabletop_scenes set cover_asset_id=$1 where id=$2', [cover, SCENE]))
  await direct(db => db.query("update public.campaign_characters set name='Helena Duarte' where id=$1", [uid(20)]))
  await direct(db => db.query('delete from public.tabletop_tokens where id=$1', [uid(42)]))
  await lab.admin(async db => {
    await db.exec('alter table public.characters disable trigger user')
    const {
      rows: [row],
    } = await db.query('select sheet_data from public.characters where id=$1', [uid(200)])
    const sheet = row.sheet_data
    sheet.identity = {
      ...sheet.identity,
      class: {id: 'especialista', version: 'manual-1', label: 'Especialista'},
      origin: {id: 'jornalista', version: 'manual-1', label: 'Jornalista'},
      path: {id: 'infiltrador', version: 'manual-1', label: 'Infiltrador'},
      nex: 25,
    }
    const trained = {
      investigacao: 10,
      percepcao: 10,
      intuicao: 5,
      furtividade: 5,
      tecnologia: 5,
      atualidades: 5,
      reflexos: 5,
      vontade: 5,
      crime: 5,
    }
    for (const skill of sheet.skills)
      if (trained[skill.id])
        Object.assign(skill, {training: trained[skill.id] === 10 ? 'veteran' : 'trained', bonus: trained[skill.id]})
    sheet.resources = {pv: {current: 21, max: 28}, pe: {current: 12, max: 17}, sanidade: {current: 24, max: 32}}
    await db.query('update public.characters set name=$1, sheet_data=$2 where id=$3', [
      'Helena Duarte',
      sheet,
      uid(200),
    ])
    await db.query("update public.tabletop_team_status set name='Helena Duarte' where link_id=$1", [uid(20)])
    await db.exec('alter table public.characters enable trigger user')
    await db.query("update public.tabletop_scenes set name='Arquivo, térreo' where id=$1", [SCENE])
  })
  const sheet = await lab.enter('ana', `/personagens/${uid(200)}`, {
    viewport: {width: 1280, height: 960},
    deviceScaleFactor: 2,
  })
  await sheet.waitForTimeout(2800)
  await encode(lab.browser, await sheet.screenshot(), 'ficha', 1100, 825)
  const table = await lab.enter('mestre', `/campanhas/${CASE}/tabletop`, {
    viewport: {width: 1440, height: 810},
    deviceScaleFactor: 2,
  })
  await table.waitForTimeout(3200)
  await encode(lab.browser, await table.screenshot(), 'tabletop', 1440, 810)
  console.log(lab.errors.length ? [...new Set(lab.errors)].join('\n') : 'console limpo')
} finally {
  await lab.stop()
}
