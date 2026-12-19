// Monta a bancada: compila o app apontando para 127.0.0.1, cria a campanha de mentira e abre
// um navegador de verdade para cada pessoa.
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {build} from 'vite'
import {startLab} from './server.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const PORT = Number(process.env.MURAL_LAB_PORT || 5199)
export const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
export const CASE = uid(100)
export const PEOPLE = {
  mestre: {id: uid(1), email: 'mestre@lab.test', name: 'Mestre', role: 'master'},
  helena: {id: uid(2), email: 'helena@lab.test', name: 'Helena', role: 'player'},
  bento: {id: uid(3), email: 'bento@lab.test', name: 'Bento', role: 'player'},
  iara: {id: uid(4), email: 'iara@lab.test', name: 'Iara', role: 'player'},
  tomas: {id: uid(5), email: 'tomas@lab.test', name: 'Tomás', role: 'player'},
}

// As variáveis vêm daqui; o .env.local do projeto (Supabase real) nem é lido.
export async function buildApp() {
  const out = join(tmpdir(), 'mesa-mural-lab')
  await mkdir(join(out, 'env'), {recursive: true})
  await build({
    root,
    logLevel: 'error',
    envDir: join(out, 'env'),
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://127.0.0.1:' + PORT),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('sb_publishable_bancada_local'),
      'import.meta.env.VITE_MURAL_INVESTIGACAO': JSON.stringify('true'),
      'import.meta.env.VITE_MURAL_LAB': JSON.stringify('true'),
    },
    build: {outDir: join(out, 'dist'), emptyOutDir: true},
  })
  return join(out, 'dist')
}

export async function openLab({rebuild = true, delay = 0, headless = true} = {}) {
  const dist = rebuild ? await buildApp() : join(tmpdir(), 'mesa-mural-lab', 'dist')
  const lab = await startLab({port: PORT, dist, delay})
  await lab.admin(async db => {
    for (const p of Object.values(PEOPLE)) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [p.id, p.email])
      await db.query(
        `insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password)
         values($1,$2,$3,$4,true,false) on conflict(user_id) do update set display_name=excluded.display_name,role=excluded.role,active=true,must_change_password=false`,
        [
          p.id,
          p.name
            .toLowerCase()
            .normalize('NFD')
            .replace(/[^a-z]/g, ''),
          p.name,
          p.role,
        ]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3)', [
      CASE,
      PEOPLE.mestre.id,
      'A Obsessão',
    ])
    for (const p of Object.values(PEOPLE))
      if (p.role === 'player')
        await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [CASE, p.id])
    await db.exec('delete from public.lab_changes')
  })
  const browser = await chromium.launch({
    channel: 'chrome',
    headless,
    args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'],
  })
  const errors = []
  async function enter(
    key,
    {path = `/campanhas/${CASE}/mural`, viewport = {width: 1440, height: 900}, ...options} = {}
  ) {
    const context = await browser.newContext({viewport, reducedMotion: 'no-preference', ...options})
    await context.addInitScript(
      ([name, value]) => localStorage.getItem(name) ?? localStorage.setItem(name, value),
      ['sb-127-auth-token', JSON.stringify(lab.session(PEOPLE[key]))]
    )
    const page = await context.newPage()
    watch(page, key)
    await page.goto(lab.url + path)
    if (path.endsWith('/mural')) await page.waitForSelector('.mural-surface', {timeout: 30_000})
    return page
  }
  function watch(page, key) {
    page.on('pageerror', error => errors.push(`${key}: ${error.message}`))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`${key}: ${message.text()} ${message.location().url}`)
    })
  }
  return {
    ...lab,
    lab,
    browser,
    errors,
    enter,
    watch,
    async stop() {
      await browser.close()
      await lab.close()
    },
  }
}

// Imagens desenhadas uma vez e guardadas na pasta temporária.
export async function artwork(browser, list) {
  const folder = join(tmpdir(), 'mesa-mural-lab', 'art')
  await mkdir(folder, {recursive: true})
  const source = (await readFile(new URL('./scenes.js', import.meta.url), 'utf8')).replace(
    'export function',
    'window.drawScene = function'
  )
  let page
  const out = new Map()
  for (const [kind, seed, w, h] of list) {
    const key = [kind, seed, w, h].join('-'),
      file = join(folder, key + '-256.json')
    let art = await readFile(file, 'utf8').then(JSON.parse, () => null)
    if (!art) {
      if (!page) {
        page = await browser.newPage()
        await page.goto(`http://127.0.0.1:${PORT}/`)
        await page.evaluate(source)
        await page.evaluate(() =>
          Promise.all(['40px "Special Elite"', '600 40px Caveat'].map(f => document.fonts.load(f)))
        )
        await page.addStyleTag({
          content: "@font-face{font-family:Caveat;font-weight:600;src:url('/assets/fonts/caveat-600-latin-v1.woff2')}",
        })
        await page.evaluate(() => document.fonts.load('600 40px Caveat'))
      }
      art = await page.evaluate(
        async ([kind, seed, w, h]) => {
          const canvas = window.drawScene(kind, seed, w, h)
          const encode = async (side, quality) => {
            const ratio = Math.min(1, side / Math.max(w, h)),
              small = document.createElement('canvas')
            small.width = w * ratio
            small.height = h * ratio
            small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height)
            const blob = await new Promise(done => small.toBlob(done, 'image/webp', quality))
            const bytes = new Uint8Array(await blob.arrayBuffer())
            let text = ''
            for (let n = 0; n < bytes.length; n += 8192) text += String.fromCharCode(...bytes.subarray(n, n + 8192))
            return btoa(text)
          }
          return {w, h, full: await encode(1600, 0.86), preview: await encode(800, 0.8), thumb: await encode(256, 0.6)}
        },
        [kind, seed, w, h]
      )
      await writeFile(file, JSON.stringify(art))
    }
    out.set(key, art)
  }
  await page?.close()
  return out
}

// Documento gravado como o app grava: catálogo, Storage, páginas e entrega, com a sessão do mestre.
export function author(lab) {
  const master = PEOPLE.mestre.id
  const call = (sql, args) => lab.asUser(master, tx => tx.query(sql, args).then(r => r.rows))
  const asset = async (data, thumb) => {
    const bytes = Buffer.from(data, 'base64')
    const [row] = await call(
      `insert into public.media_assets(campaign_id,slot,mime_type,byte_size,visibility) values($1,'image','image/webp',$2,'private') returning id,object_path`,
      [CASE, bytes.length]
    )
    await call("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [row.object_path])
    lab.files.set(row.object_path, bytes)
    if (thumb) await call('update public.media_assets set thumbnail_data=$1 where id=$2', [thumb, row.id])
    return row.id
  }
  return {
    call,
    async document({title, kind = 'document', folder = null, pages, ...rest}) {
      const [doc] = await call(
        'insert into public.case_documents(campaign_id,title,kind,folder_id,master_note,location,category,tags) values($1,$2,$3,$4,$5,$6,$7,$8) returning id',
        [CASE, title, kind, folder, rest.note ?? '', rest.location ?? '', rest.category ?? '', rest.tags ?? []]
      )
      const rows = []
      for (const page of pages)
        rows.push({
          body: page.body ?? '',
          side: page.side ?? 'front',
          label: page.label ?? '',
          ...(page.art && {
            w: page.art.w,
            h: page.art.h,
            asset: await asset(page.art.full),
            preview: await asset(page.art.preview, page.art.thumb),
          }),
        })
      const saved = await call('select * from public.case_save_pages($1,$2) order by position', [
        doc.id,
        JSON.stringify(rows),
      ])
      return {id: doc.id, pages: saved}
    },
    async deliver(doc, spec) {
      const id = crypto.randomUUID()
      const [{r}] = await call('select public.case_deliver($1,$2,$3) r', [
        doc.id,
        id,
        JSON.stringify({
          audience: 'all',
          pages: doc.pages.map(p => ({page: p.id, text: !p.asset_id || Boolean(p.body)})),
          ...spec,
        }),
      ])
      return {id, ...r}
    },
    apply: (ops, who = master) =>
      lab.asUser(who, tx =>
        tx
          .query('select public.case_apply($1,$2,$3) r', [CASE, crypto.randomUUID(), JSON.stringify(ops)])
          .then(r => r.rows[0].r)
      ),
  }
}
