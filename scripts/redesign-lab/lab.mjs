// Bancada do redesign: o app real contra um Postgres em memória, com contas e fichas inventadas.
// Reaproveita o servidor da bancada do mural. Só fala com 127.0.0.1 e não lê o .env do projeto.
import {mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {build} from 'vite'
import {startLab} from '../mural-lab/server.mjs'
import {starterCreation} from '../../src/domain/creations.js'
import {basicSkills, emptySheet} from '../../src/domain/character-sheet.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const PORT = Number(process.env.REDESIGN_LAB_PORT || 5197)
export const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
export const CASE = uid(100)
export const CASE_B = uid(101)
export const SCENE = uid(30)
export const SCENE_B = uid(31)
export const PEOPLE = {
  mestre: {id: uid(1), email: 'mestre@lab.test', name: 'Mestre', role: 'master'},
  ana: {id: uid(2), email: 'ana@lab.test', name: 'Ana', role: 'player'},
  bruno: {id: uid(3), email: 'bruno@lab.test', name: 'Bruno', role: 'player'},
  admin: {id: uid(4), email: 'admin@lab.test', name: 'Admin', role: 'admin'},
  novo: {id: uid(5), email: 'novo@lab.test', name: 'Novato', role: 'player'},
}
const CAST = [
  ['Dante Vilar', 'combatente', 25, 'Ex-policial que segue pistas que ninguém mais quer ver.'],
  ['Lia Campos', 'especialista', 15, 'Arquivista. Sabe onde cada documento foi escondido.'],
  ['Caio Nunes', 'ocultista', 10, ''],
  ['Sofia Prado', 'sobrevivente', 0, 'Saiu viva de um lugar que não existe no mapa.'],
]
export const ANA_CHARACTERS = Array.from({length: 22}, (_, n) => ({
  id: uid(200 + n),
  ...Object.fromEntries(
    (CAST[n] ?? [`Agente ${String(n + 1).padStart(2, '0')}`, CAST[n % 4][1], 5 * (1 + (n % 12)), '']).map((v, i) => [
      ['name', 'cls', 'nex', 'concept'][i],
      v,
    ])
  ),
}))

function sheetFor({cls, nex}) {
  const sheet = emptySheet()
  sheet.identity = {
    class: {id: cls, version: 'manual-1', label: cls[0].toUpperCase() + cls.slice(1)},
    ...(nex != null && {nex}),
  }
  sheet.skills = basicSkills()
  sheet.attributes = Object.fromEntries(
    ['agility', 'strength', 'intellect', 'presence', 'vigor'].map((k, i) => [k, {base: 1 + (i % 3), modifiers: []}])
  )
  sheet.modules.mesa_editor_v1 = {progression_mode: 'nex', resource_rules: 'community-base-2026-11'}
  sheet.resources = {
    pv: {current: 14, max: 22},
    pe: {current: 6, max: 9},
    sanidade: {current: 11, max: 16},
  }
  for (const k of ['pv', 'pe', 'sanidade']) sheet.modules[`resource_${k}`] = {mode: 'manual', adjustment: 0}
  return sheet
}

// A demonstração (src/demo) é desenvolvida à parte. Sem MESA_LAB_DEMO=1, a bancada usa uma tela vazia no lugar.
const demoInProgress = {
  name: 'demo-in-progress',
  enforce: 'pre',
  resolveId: id => (!process.env.MESA_LAB_DEMO && id.endsWith('/demo/DemoApp.jsx') ? '\0demo-ausente.js' : null),
  load: id => (id === '\0demo-ausente.js' ? "export default () => 'demonstração'" : null),
}

export async function buildApp(dir = 'dist', defines = {}) {
  const out = join(tmpdir(), 'mesa-redesign-lab')
  await mkdir(join(out, 'env'), {recursive: true})
  await build({
    root,
    logLevel: 'error',
    plugins: [demoInProgress],
    envDir: join(out, 'env'),
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://127.0.0.1:' + PORT),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('sb_publishable_bancada_local'),
      'import.meta.env.VITE_MURAL_INVESTIGACAO': JSON.stringify('true'),
      ...defines,
    },
    build: {outDir: join(out, dir), emptyOutDir: true},
  })
  return join(out, dir)
}

export async function openLab({rebuild = true, dir = 'dist', delay = 0, headless = true, args = [], defines} = {}) {
  const dist = rebuild ? await buildApp(dir, defines) : join(tmpdir(), 'mesa-redesign-lab', dir)
  const lab = await startLab({port: PORT, dist, delay})
  await lab.admin(async db => {
    for (const [key, p] of Object.entries(PEOPLE)) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [p.id, p.email])
      await db.query(
        `insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password)
         values($1,$2,$3,$4,true,false) on conflict(user_id) do update set display_name=excluded.display_name,role=excluded.role,active=true,must_change_password=false`,
        [p.id, key, p.name, p.role]
      )
    }
    for (const [id, name, text] of [
      [CASE, 'O Arquivo da Rua Nove', 'Um prédio tombado, sete inquilinos e nenhum registro de entrada.'],
      [CASE_B, 'Maré Baixa', ''],
    ])
      await db.query('insert into public.campaigns(id,owner_id,name,description) values($1,$2,$3,$4)', [
        id,
        PEOPLE.mestre.id,
        name,
        text,
      ])
    for (const who of ['ana', 'bruno'])
      await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [CASE, PEOPLE[who].id])
    let at = Date.parse('2026-10-01T12:00:00Z')
    // Semente direta: as fichas já nascem evoluídas, coisa que o app só permite passo a passo.
    await db.exec('alter table public.characters disable trigger user')
    const add = (c, owner) =>
      db.query(
        'insert into public.characters(id,owner_id,name,concept,sheet_data,created_at) values($1,$2,$3,$4,$5,$6)',
        [c.id, owner, c.name, c.concept, sheetFor(c), new Date((at -= 864e5)).toISOString()]
      )
    for (const c of ANA_CHARACTERS) await add(c, PEOPLE.ana.id)
    await add({id: uid(300), name: 'Bruno Sá', cls: 'combatente', nex: 10, concept: ''}, PEOPLE.bruno.id)
    await db.exec('alter table public.characters enable trigger user')
    for (const [id, source, owner, name] of [
      [uid(20), uid(200), PEOPLE.ana.id, 'Dante Vilar'],
      [uid(21), uid(300), PEOPLE.bruno.id, 'Bruno Sá'],
    ])
      await db.query(
        "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,link_state,kind,name,sheet_data) values($1,$2,$3,$4,'live','player_character',$5,'{}')",
        [id, CASE, owner, source, name]
      )
    const creature = {...sheetFor({cls: 'combatente', nex: 5}), identity: {}}
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature','Vulto do Porão',$3)",
      [uid(22), CASE, creature]
    )
    for (const [n, name, type, text] of [
      [60, 'Lanterna de Arquivo', 'item', 'Ilumina documentos apagados pela umidade.'],
      [61, 'Faro para Mentiras', 'ability', 'Uma vez por cena, rola novamente um teste de Intuição.'],
    ])
      await db.query("insert into public.creations(id,author_id,visibility,document) values($1,$2,'private',$3)", [
        uid(n),
        PEOPLE.ana.id,
        {...starterCreation(type), name, description: text},
      ])
    await db.query(
      `insert into public.tabletop_scenes(id,campaign_id,name,status,visibility,width,height) values
       ($1,$3,'Saguão','active','campaign',1600,900),($2,$3,'Porão','prepared','master',1600,900)`,
      [SCENE, SCENE_B, CASE]
    )
    await db.query(
      `insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,name_visible,x,y) values
       ($1,$4,$5,'Dante',true,.4,.6),($2,$4,$6,'Bruno',true,.5,.7),($3,$4,null,'Envelope',true,.7,.3)`,
      [uid(40), uid(41), uid(42), SCENE, uid(20), uid(21)]
    )
    await db.exec('delete from public.lab_changes')
  })

  const browser = await chromium.launch({channel: 'chrome', headless, args})
  await paint(browser, lab)
  const errors = []
  async function enter(key, path = '/app', {viewport = {width: 1440, height: 900}, ...options} = {}) {
    const context = await browser.newContext({viewport, reducedMotion: 'no-preference', ...options})
    if (key)
      await context.addInitScript(
        ([session]) => {
          localStorage.getItem('sb-127-auth-token') ?? localStorage.setItem('sb-127-auth-token', session)
          localStorage.setItem('mesa:tt-tour-v1', '1')
        },
        [JSON.stringify(lab.session(PEOPLE[key]))]
      )
    // A Edge Function de login não existe na bancada: qualquer senha "mesa" devolve a sessão local.
    await context.route('**/functions/v1/private-auth', route => {
      const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
      if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers})
      const {username, password} = route.request().postDataJSON()
      const person = PEOPLE[username]
      return person && password === 'mesa'
        ? route.fulfill({status: 200, headers, json: lab.session(person)})
        : route.fulfill({status: 401, headers, json: {error: 'invalid'}})
    })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(`${key}: ${error.message}`))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(`${key}: ${message.text()} ${message.location().url}`)
    })
    await page.goto(path.startsWith('about:') ? path : lab.url + path)
    return page
  }
  return {
    ...lab,
    browser,
    errors,
    enter,
    async stop() {
      await browser.close()
      await lab.close()
    },
  }
}

// Capa, retrato e mapa desenhados aqui mesmo.
async function paint(browser, lab) {
  const page = await browser.newPage()
  const draw = (w, h, seed) =>
    page.evaluate(
      ([w, h, seed]) => {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const c = canvas.getContext('2d')
        c.fillStyle = ['#51463a', '#39423d', '#4a3b34'][seed % 3]
        c.fillRect(0, 0, w, h)
        for (let y = 0; y < h; y += h / 18) {
          c.fillStyle = `rgb(0 0 0 / ${0.06 + 0.06 * ((y / h) * 2)})`
          c.fillRect(0, y, w, h / 36)
        }
        c.fillStyle = '#1b1713'
        c.fillRect(0, h * 0.26, w * 0.7, h * 0.016)
        c.fillRect(w * 0.74, h * 0.26, w, h * 0.016)
        c.fillStyle = '#6d5136'
        for (let i = 0; i < 6; i++) c.fillRect(w * (0.08 + 0.15 * i), h * (0.5 + 0.1 * (i % 3)), w * 0.07, h * 0.09)
        return canvas.toDataURL('image/webp', 0.85).split(',')[1]
      },
      [w, h, seed]
    )
  const full = {map: await draw(1600, 900, 0), cover: await draw(1280, 720, 1), face: await draw(480, 600, 2)}
  const thumb = {cover: await draw(256, 144, 1), face: await draw(205, 256, 2)}
  await page.close()
  const save = (user, target, id, slot, bytes, small) =>
    lab.asUser(user, async tx => {
      const row = (
        await tx.query(
          `insert into public.media_assets(${target},slot,mime_type,byte_size,visibility) values($1,$2,'image/webp',$3,$4) returning id,object_path`,
          [id, slot, bytes.length, slot === 'image' ? 'private' : 'target']
        )
      ).rows[0]
      await tx.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [row.object_path])
      lab.files.set(row.object_path, bytes)
      if (small) await tx.query('update public.media_assets set thumbnail_data=$1 where id=$2', [small, row.id])
      return row.id
    })
  const map = await save(PEOPLE.mestre.id, 'campaign_id', CASE, 'image', Buffer.from(full.map, 'base64'))
  await lab.admin(db => db.query('update public.tabletop_scenes set map_asset_id=$1 where campaign_id=$2', [map, CASE]))
  await save(PEOPLE.mestre.id, 'campaign_id', CASE, 'cover', Buffer.from(full.cover, 'base64'), thumb.cover)
  const face = await save(
    PEOPLE.ana.id,
    'character_id',
    uid(200),
    'portrait',
    Buffer.from(full.face, 'base64'),
    thumb.face
  )
  await lab.admin(db =>
    db.query(
      `update public.characters set sheet_data=jsonb_set(sheet_data,'{modules,mesa_editor_v1,portrait_asset_id}',to_jsonb($1::text)) where id=$2`,
      [face, uid(200)]
    )
  )
}
