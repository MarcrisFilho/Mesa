// Homologação do painel de combate no Chrome: iniciativa, turno, equipes grandes, jogador e celular.
//   node scripts/vision-lab/combat-run.mjs [pasta-de-saída]
import {mkdir} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {emptySheet} from '../../src/domain/character-sheet.js'
import {blankCreature} from '../../src/domain/rules/creature-sheet.js'
import {CASE, PEOPLE, openLab, uid} from './lab.mjs'

const out = resolve(process.argv[2] ?? 'combat-lab-out')
await mkdir(out, {recursive: true})
const L = await openLab()
let failed = 0
const ok = (value, text) => {
  if (!value) throw new Error(text)
}
const step = async (name, work) => {
  try {
    await work()
    console.log('✔ ' + name)
  } catch (error) {
    failed++
    console.log('✖ ' + name + ': ' + error.message.split('\n').slice(0, 3).join(' '))
  }
}
const shot = (page, name) => page.screenshot({path: join(out, name + '.png')})
const until = async (check, text) => {
  for (let n = 0; n < 200; n++) {
    if (await check()) return
    await new Promise(done => setTimeout(done, 40))
  }
  throw new Error('Tempo esgotado: ' + text)
}

const ENCOUNTER = uid(700)
// [ficha, nome, tipo, equipe, iniciativa, [pv, pe, san], condições]
const cast = [
  [20, 'Ana', 'player_character', 0, 21, null, []],
  [21, 'Bruno', 'player_character', 0, 14, null, []],
  [
    901,
    'Wilian Fonseca Lira',
    'npc',
    0,
    9,
    [
      [15, 16],
      [1, 12],
      [13, 25],
    ],
    ['Abalado', 'Lento'],
  ],
  [
    902,
    'Helena Duarte',
    'npc',
    0,
    14,
    [
      [0, 18],
      [4, 8],
      [6, 20],
    ],
    ['Morrendo'],
  ],
  [903, 'A Estaladora', 'creature', 1, 17, [[312, 500]], ['Sangrando']],
  ...Array.from({length: 7}, (_, n) => [
    910 + n,
    `Aranha do Lodo ${n + 1}`,
    'creature',
    1,
    12 - n,
    [[52 - n * 7, 52]],
    [],
  ]),
]
const artist = await L.browser.newPage()
const portrait = hue =>
  artist.evaluate(h => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const c = canvas.getContext('2d')
    c.scale(0.5, 0.5)
    c.fillStyle = `hsl(${h} 28% 22%)`
    c.fillRect(0, 0, 256, 256)
    c.fillStyle = `hsl(${h} 30% 62%)`
    c.beginPath()
    c.arc(128, 96, 50, 0, 7)
    c.ellipse(128, 250, 96, 92, 0, 0, 7)
    c.fill()
    return canvas.toDataURL('image/webp', 0.9).split(',')[1]
  }, hue)
const pictures = []
for (let n = 0; n < cast.length; n++) pictures.push(Buffer.from(await portrait(n * 47), 'base64'))
await artist.close()

await L.admin(async db => {
  for (const [n, name, kind, , , vitals, conditions] of cast) {
    if (kind === 'player_character') continue
    const sheet = kind === 'npc' ? emptySheet() : {modules: {creature_v1: {...blankCreature(), name}}}
    const [pv, pe, san] = vitals.map(([current, max]) => ({current, max}))
    if (kind === 'npc') {
      sheet.resources = {pv, pe, sanidade: san}
      sheet.conditions = conditions.map(label => ({id: label, version: 'manual-1', label}))
    } else sheet.modules.creature_v1.hp = pv
    await db.query(
      'insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,$3,$4,$5)',
      [uid(n), CASE, kind, name, sheet]
    )
  }
})
await L.asUser(PEOPLE.mestre.id, async tx => {
  for (const [index, [n, , kind]] of cast.entries()) {
    if (kind === 'player_character') continue
    const {id, object_path: path} = (
      await tx.query(
        `insert into public.media_assets(campaign_character_id,slot,mime_type,byte_size,visibility)
         values($1,'portrait','image/webp',$2,'private') returning id,object_path`,
        [uid(n), pictures[index].length]
      )
    ).rows[0]
    await tx.query('update public.media_assets set thumbnail_data=$2 where id=$1', [
      id,
      pictures[index].toString('base64'),
    ])
    await tx.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [path])
    L.files.set(path, pictures[index])
    await tx.query(
      `update public.campaign_characters set sheet_data=jsonb_set(sheet_data,
       case when kind='creature' then '{modules,creature_v1,portraitId}'::text[] else '{modules,mesa_editor_v1}'::text[] end,
       case when kind='creature' then to_jsonb($2::text) else jsonb_build_object('portrait_asset_id',$2::text) end) where id=$1`,
      [uid(n), id]
    )
  }
})
await L.rpc('mestre', 'save_encounter_v2', {
  p_campaign: CASE,
  p_encounter: ENCOUNTER,
  p_revision: null,
  p_title: 'Emboscada no porão',
  p_teams: ['Agentes da Ordem', 'Criaturas do Lodo'].map((name, team) => ({
    id: uid(710 + team),
    name,
    color: ['#c8a572', '#8e9fb1'][team],
    participants: cast
      .filter(row => row[3] === team)
      .map(([n, , kind]) => ({
        id: uid(n + 1000),
        campaign_character_id: uid(n),
        visibility: 'campaign',
        instance_number: kind === 'creature' ? 1 : null,
      })),
  })),
})
const ranked = [...cast].sort((a, b) => b[4] - a[4])
await L.admin(async db => {
  await db.exec('set session_replication_role=replica')
  await db.query("update public.campaign_encounters set status='active',started_at=now() where id=$1", [ENCOUNTER])
  for (const [n, , kind, , total, vitals, conditions] of cast)
    await db.query(
      `update public.encounter_participants set initiative_total=$2,initiative_source='manual',turn_order=$3,
       instance_pv_current=$4,instance_pv_max=$5,instance_conditions=$6 where id=$1`,
      [
        uid(n + 1000),
        total,
        ranked.findIndex(row => row[0] === n) + 1,
        kind === 'creature' ? vitals[0][0] : null,
        kind === 'creature' ? vitals[0][1] : null,
        JSON.stringify(conditions.map(label => ({id: label, label}))),
      ]
    )
  await db.query('delete from public.encounter_live_cards where encounter_id=$1', [ENCOUNTER])
  await db.query(
    `insert into public.encounter_live_cards(participant_id,encounter_id,campaign_id,card)
     select p.id,p.encounter_id,$2,private.encounter_card(p,false) from public.encounter_participants p
     where p.encounter_id=$1 and p.kind<>'player_character'`,
    [ENCOUNTER, CASE]
  )
  await db.exec('set session_replication_role=origin')
})

const openPanel = async page => {
  page.setDefaultTimeout(8000)
  await page
    .getByRole('button', {name: /Painel do Mestre/})
    .first()
    .click()
  await page.locator('.tt-master-window').getByText('Combate', {exact: true}).first().click()
  await page.getByRole('button', {name: 'Abrir painel do combate'}).first().click()
  await page.locator('.encounter-track-window').waitFor()
  const covered = await page.evaluate(() => {
    const box = document.querySelector('.encounter-track-window').getBoundingClientRect()
    return !document.elementFromPoint(box.x + 60, box.y + 20).closest('.encounter-track-window')
  })
  ok(!covered, 'o painel abriu atrás de outra janela')
}
const fits = page =>
  page.evaluate(() => {
    const box = document.querySelector('.encounter-track-window').getBoundingClientRect()
    return (
      box.left >= 0 &&
      box.right <= innerWidth &&
      box.bottom <= innerHeight &&
      [...document.querySelectorAll('.encounter-card, .encounter-teams')].every(e => e.scrollWidth <= e.clientWidth + 1)
    )
  })
const current = page => page.locator('.encounter-turns [aria-current]').innerText()

const master = await L.enter('mestre')
await step('Mestre vê a ordem inteira, a rodada e de quem é a vez', async () => {
  await openPanel(master)
  const names = await master.locator('.encounter-turns-name').allInnerTexts()
  ok(names.length === cast.length && /Ana/.test(names[0]) && /Estaladora/.test(names[1]), names.join(', '))
  ok(/Rodada 1, vez de Ana/.test(await master.locator('.encounter-window-title').innerText()), 'cabeçalho')
  ok((await master.locator('.encounter-card').count()) === cast.length, 'cartões')
  await master.waitForTimeout(600)
  await shot(master, '1-mestre')
  ok(await fits(master), 'algo saiu da janela')
})
await step('Próximo turno muda a tira e o cartão; no fim volta ao primeiro com rodada 2', async () => {
  const next = master.getByRole('button', {name: 'Próximo turno'}).last()
  for (let n = 1; n <= cast.length; n++) {
    const before = await current(master)
    await next.click()
    await until(async () => (await current(master)) !== before, 'turno ' + n)
    ok((await master.locator('.encounter-card[data-turn]').count()) === 1, 'cartão da vez')
    const seen = await master.evaluate(() => {
      const inside = (item, area) => {
        const a = document.querySelector(item).getBoundingClientRect(),
          b = document.querySelector(area).getBoundingClientRect()
        return a.top >= b.top - 2 && a.bottom <= b.bottom + 2
      }
      return (
        inside('.encounter-turns [aria-current]', '.encounter-turns > ol') &&
        inside('.encounter-card[data-turn]', '.encounter-teams')
      )
    })
    ok(seen, 'a vez ficou fora da vista no turno ' + n)
    if (n === 1) await shot(master, '2-vez-da-criatura')
  }
  ok(/Rodada 2, vez de Ana/.test(await master.locator('.encounter-window-title').innerText()), 'rodada 2')
})
await step('O lápis abre a correção já editando', async () => {
  await master.getByRole('button', {name: 'Corrigir iniciativas'}).click()
  await master.locator('.encounter-initiative-value').first().waitFor()
  await master.waitForTimeout(400)
  await shot(master, '3-corrigir')
  await master.getByLabel('Iniciativa de Bruno').fill('30')
  await master.getByRole('button', {name: 'Salvar ordem'}).click()
  await until(
    async () => /Bruno/.test((await master.locator('.encounter-turns-name').allInnerTexts())[0]),
    'nova ordem na coluna'
  )
})
await step('Jogador vê os cartões e nenhuma iniciativa', async () => {
  const ana = await L.enter('ana')
  ana.setDefaultTimeout(8000)
  await ana
    .getByRole('button', {name: /Combate/})
    .first()
    .click()
  await ana.getByRole('button', {name: 'Abrir painel do combate'}).first().click()
  await ana.locator('.encounter-card').first().waitFor()
  ok((await ana.locator('.encounter-turns').count()) === 0, 'iniciativa vazou')
  await ana.waitForTimeout(600)
  await shot(ana, '4-jogador')
  ok(await fits(ana), 'algo saiu da janela')
})
for (const [name, viewport] of [
  ['5-celular-em-pe', {width: 360, height: 740}],
  ['6-celular-deitado', {width: 800, height: 360}],
])
  await step(name, async () => {
    const phone = await L.enter('mestre2', {viewport, hasTouch: true, isMobile: true})
    try {
      await openPanel(phone)
      await phone.waitForTimeout(600)
      await shot(phone, name)
      ok(await fits(phone), 'algo saiu da janela')
    } catch (error) {
      await shot(phone, name + '-falha')
      throw error
    }
  })
await step('Consulta na Central do Mestre usa os mesmos cartões', async () => {
  await master.goto(`${L.url}/campanhas/${CASE}?aba=combate`)
  await master.locator('.encounter-library-select').first().click()
  await master.locator('.encounter-planner-paper .encounter-card').first().waitFor()
  await master.waitForTimeout(400)
  await master.locator('.encounter-teams').scrollIntoViewIfNeeded()
  await shot(master, '7-central')
  ok(await master.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'rolagem lateral')
})
const errors = L.errors.filter(text => !/WebSocket|ERR_/.test(text))
if (errors.length) console.log('Erros no console:\n' + [...new Set(errors)].join('\n').slice(0, 1500))
await L.stop()
process.exit(failed ? 1 : 0)
