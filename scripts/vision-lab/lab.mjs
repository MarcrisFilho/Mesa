// Bancada da visão: cena de teste do Bode Rouco (página 22 do plano) num banco local em memória.
// Reaproveita o servidor da bancada do mural. Só fala com 127.0.0.1; a campanha real não é tocada.
import {mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {build} from 'vite'
import {startLab} from '../mural-lab/server.mjs'
import {emptySheet} from '../../src/domain/character-sheet.js'

import {createGameActionHandler} from '../../supabase/functions/game-action/handler.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const PORT = Number(process.env.VISION_LAB_PORT || 5198)
export const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
export const CASE = uid(100),
  SCENE = uid(30),
  SCENE_B = uid(31),
  TOKEN = {ana: uid(40), bruno: uid(41), envelope: uid(42)}
export const W = 1600,
  H = 900
export const PEOPLE = {
  mestre: {id: uid(1), email: 'mestre@lab.test', name: 'Mestre', role: 'master'},
  mestre2: {id: uid(1), email: 'mestre@lab.test', name: 'Mestre', role: 'master'},
  ana: {id: uid(2), email: 'ana@lab.test', name: 'Ana', role: 'player'},
  bruno: {id: uid(3), email: 'bruno@lab.test', name: 'Bruno', role: 'player'},
  caio: {id: uid(4), email: 'caio@lab.test', name: 'Caio', role: 'player'},
}
export const WALLS = [
  {id: 'w1', a: [0, 236], b: [1106, 236], kind: 'wall', secret: false},
  {id: 'porta', a: [1106, 236], b: [1149, 236], kind: 'door', secret: false},
  {id: 'w2', a: [1149, 236], b: [1600, 236], kind: 'wall', secret: false},
]

async function buildApp(flag, ambience) {
  const out = join(tmpdir(), 'mesa-vision-lab')
  await mkdir(join(out, 'env'), {recursive: true})
  const set = values =>
    Object.fromEntries(Object.entries(values).map(([key, value]) => ['import.meta.env.' + key, JSON.stringify(value)]))
  await build({
    root,
    logLevel: 'error',
    envDir: join(out, 'env'),
    define: set({
      VITE_SUPABASE_URL: 'http://127.0.0.1:' + PORT,
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_bancada_local',
      VITE_TABLETOP_VISAO: flag,
      VITE_CALENDARIO_CAMPANHA: 'true',
      VITE_AMBIENTE_CENA: ambience,
      VITE_MODO_PRESENCIAL: 'true',
      VITE_PASTAS_CRIATURAS: 'true',
      VITE_MURAL_INVESTIGACAO: 'true',
    }),
    build: {outDir: join(out, 'dist-' + (flag || 'sem') + (ambience ? '' : '-sem-ambiente')), emptyOutDir: true},
  })
  return join(out, 'dist-' + (flag || 'sem') + (ambience ? '' : '-sem-ambiente'))
}

export async function openLab({flag = 'true', ambience = 'true', headless = true} = {}) {
  const lab = await startLab({port: PORT, dist: await buildApp(flag, ambience)})
  await lab.admin(async db => {
    const people = Object.entries(PEOPLE).filter(([key]) => key !== 'mestre2')
    for (const [key, p] of people) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [p.id, p.email])
      await db.query(
        `insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password)
         values($1,$2,$3,$4,true,false) on conflict(user_id) do update set display_name=excluded.display_name,role=excluded.role,active=true,must_change_password=false`,
        [p.id, key, p.name, p.role]
      )
    }
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Bode Rouco (teste)')", [
      CASE,
      PEOPLE.mestre.id,
    ])
    for (const [, p] of people)
      if (p.role === 'player')
        await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [CASE, p.id])
    for (const [n, key] of [
      [20, 'ana'],
      [21, 'bruno'],
    ]) {
      const {id, name} = PEOPLE[key]
      const sheet = emptySheet()
      sheet.identity.nex = 5
      sheet.resources = {pv: {current: 12, max: 12}, pe: {current: 5, max: 5}, sanidade: {current: 10, max: 10}}
      await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
        uid(n + 50),
        id,
        name,
        sheet,
      ])
      await db.query(
        "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,link_state,kind,name,sheet_data) values($1,$2,$3,$4,'live','player_character',$5,'{}')",
        [uid(n), CASE, id, uid(n + 50), name]
      )
    }
    await db.query(
      `insert into public.tabletop_scenes(id,campaign_id,name,status,visibility,width,height) values
       ($1,$3,'Bode Rouco','active','campaign',$4,$5),($2,$3,'Rua','prepared','master',$4,$5)`,
      [SCENE, SCENE_B, CASE, W, H]
    )
    await db.query(
      `insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,name_visible,x,y) values
       ($1,$4,$5,'Ana',true,$7,$8),($2,$4,$6,'Bruno',true,$9,$10),($3,$4,null,'Envelope',true,$11,$12)`,
      [
        TOKEN.ana,
        TOKEN.bruno,
        TOKEN.envelope,
        SCENE,
        uid(20),
        uid(21),
        1080 / W,
        580 / H,
        689 / W,
        685 / H,
        1148 / W,
        116 / H,
      ]
    )
    await db.exec('delete from public.lab_changes')
  })
  const rpc = (who, name, args) =>
    lab.asUser(PEOPLE[who].id, async tx => {
      const keys = Object.keys(args)
      const list = keys.map((key, n) => key + '=>$' + (n + 1)).join(',')
      const values = keys.map(key =>
        args[key] && typeof args[key] === 'object' ? JSON.stringify(args[key]) : args[key]
      )
      return (await tx.query(`select public.${name}(${list}) r`, values)).rows[0].r
    })

  // Mapa desenhado aqui mesmo: salão, balcão e a sala do envelope.
  const browser = await chromium.launch({channel: 'chrome', headless})
  const artist = await browser.newPage()
  const picture = await artist.evaluate(
    ([w, h]) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const c = canvas.getContext('2d')
      c.fillStyle = '#8a6a45'
      c.fillRect(0, 0, w, h)
      for (let y = 0; y < h; y += 30) {
        c.fillStyle = y % 60 ? '#7d5f3d' : '#94724b'
        c.fillRect(0, y, w, 28)
      }
      c.fillStyle = '#5c6b62'
      c.fillRect(0, 0, w, 232)
      c.fillStyle = '#2a2018'
      c.fillRect(0, 229, 1106, 14)
      c.fillRect(1149, 229, w, 14)
      c.fillStyle = '#4a2f1b'
      c.fillRect(120, 420, 420, 90)
      for (const [x, y] of [
        [760, 420],
        [1330, 480],
        [900, 760],
        [300, 720],
        [1280, 760],
      ]) {
        c.beginPath()
        c.arc(x, y, 52, 0, 7)
        c.fill()
      }
      return canvas.toDataURL('image/webp', 0.9).split(',')[1]
    },
    [W, H]
  )
  await artist.close()
  const bytes = Buffer.from(picture, 'base64')
  await lab.asUser(PEOPLE.mestre.id, async tx => {
    const {id, object_path: path} = (
      await tx.query(
        `insert into public.media_assets(campaign_id,slot,mime_type,byte_size,visibility) values($1,'image','image/webp',$2,'private') returning id,object_path`,
        [CASE, bytes.length]
      )
    ).rows[0]
    await tx.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [path])
    lab.files.set(path, bytes)
    await tx.query('update public.tabletop_scenes set map_asset_id=$1 where id in ($2,$3)', [id, SCENE, SCENE_B])
  })

  // A Edge Function da vida roda aqui mesmo, com o código do repositório e o banco da bancada.
  // O servidor da bancada só avisa os inscritos quando um usuário grava; isto entrega o que o admin mudou.
  const flush = () => lab.asUser(PEOPLE.mestre.id, tx => tx.query('select 1'))
  const plain = value => (value && typeof value === 'object' ? JSON.stringify(value) : value)
  const gameActionFor = user =>
    createGameActionHandler({
      admin: {
        auth: {getUser: async () => ({data: {user: {id: user}}, error: null})},
        rpc: async (name, args) => {
          const list = Object.keys(args).map((key, n) => key + '=>$' + (n + 1))
          try {
            const {rows} = await lab.admin(db =>
              db.query(`select to_json(public.${name}(${list.join(',')})) r`, Object.values(args).map(plain))
            )
            return {data: rows[0].r, error: null}
          } catch (error) {
            return {data: null, error}
          }
        },
      },
    })
  const errors = []
  async function enter(key, options = {}) {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}, ...options})
    await context.addInitScript(
      ([session]) => {
        localStorage.getItem('sb-127-auth-token') ?? localStorage.setItem('sb-127-auth-token', session)
        localStorage.setItem('mesa:tt-tour-v1', '1')
      },
      [JSON.stringify(lab.session(PEOPLE[key]))]
    )
    await context.route('**/functions/v1/game-action', async route => {
      const reply = await gameActionFor(PEOPLE[key].id)(
        new Request('http://lab.test/', {
          method: 'POST',
          headers: {authorization: 'Bearer bancada'},
          body: route.request().postData(),
        })
      )
      await flush()
      await route.fulfill({status: reply.status, contentType: 'application/json', body: await reply.text()})
    })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(key + ': ' + error.message))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(key + ': ' + message.text() + ' ' + message.location().url)
    })
    await page.goto(`${lab.url}/campanhas/${CASE}/tabletop`)
    await page.waitForSelector('.tt-world', {timeout: 30_000})
    return page
  }
  return {
    ...lab,
    browser,
    errors,
    enter,
    flush,
    rpc,
    async stop() {
      await browser.close()
      await lab.close()
    },
  }
}
