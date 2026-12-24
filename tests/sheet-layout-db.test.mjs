import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {emptySheet} from '../src/domain/character-sheet.js'
import {EMPTY_PREFERENCES, saveLayout, writePreferences} from '../src/domain/sheet-layout/document.js'
import {PRESETS} from '../src/domain/sheet-layout/presets.js'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'

const [ANA, BRUNO, MESTRE, OUTRO] = [1, 2, 3, 4].map(id)
const CASE = id(10),
  HERO = id(20),
  LINK = id(30),
  COPY = id(31)
const documentWith = name =>
  writePreferences(saveLayout(EMPTY_PREFERENCES, {context: 'full', layout: PRESETS[0], name, newId: 'l1'}).prefs)

test('layouts da ficha: cada conta vê só os seus, com revisão, limites e acesso à ficha', async t => {
  const db = await mesaDatabase()
  t.after(() => db.close())
  await db.exec(`insert into auth.users(id,email) values ('${ANA}','a@x.test'),('${BRUNO}','b@x.test'),
   ('${MESTRE}','m@x.test'),('${OUTRO}','o@x.test');
   insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values
   ('${ANA}','ana','Ana','player',true,false),('${BRUNO}','bruno','Bruno','player',true,false),
   ('${MESTRE}','mestre','Mestre','master',true,false),('${OUTRO}','outro','Outro','master',true,false);`)
  const hero = emptySheet()
  hero.identity.nex = 5
  const sheet = JSON.stringify(hero)
  await db.query('insert into public.campaigns(id,owner_id,name) values ($1,$2,$3)', [CASE, MESTRE, 'Caso'])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values ($1,$2),($1,$3)', [CASE, ANA, BRUNO])
  await db.query('insert into public.characters(id,owner_id,name,sheet_data) values ($1,$2,$3,$4)', [
    HERO,
    ANA,
    'Dante',
    sheet,
  ])
  await db.query(
    `insert into public.campaign_characters(id,campaign_id,source_character_id,owner_id,kind,name,sheet_data,link_state)
     values ($1,$2,$3,$4,'player_character','Dante','{}','live')`,
    [LINK, CASE, HERO, ANA]
  )
  await db.query(
    `insert into public.campaign_characters(id,campaign_id,owner_id,kind,name,sheet_data,link_state)
     values ($1,$2,$3,'player_character','Cópia',$4,'legacy')`,
    [COPY, CASE, BRUNO, sheet]
  )
  async function as(user, sql, args = [], role = 'authenticated') {
    await db.exec(`select set_config('request.jwt.claim.sub','${user ?? ''}',false);set role ${role}`)
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.exec('reset role')
    }
  }
  const save = (user, revision, document, {character = HERO, copy = null, role} = {}) =>
    as(
      user,
      'select public.save_sheet_layout_preferences($1,$2,$3,$4) r',
      [character, copy, revision, JSON.stringify(document)],
      role
    ).then(rows => rows[0].r)
  const denied = (promise, code) => assert.rejects(promise, error => (assert.equal(error.code, code), true))
  const own = user => as(user, 'select user_id,revision,document from public.sheet_layout_preferences')

  assert.equal((await save(ANA, 0, documentWith('Da Ana'))).revision, 1)
  assert.equal((await save(MESTRE, 0, documentWith('Do mestre'))).revision, 1, 'o mestre tem a própria visualização')
  assert.deepEqual(
    (await own(ANA)).map(row => row.document.layouts[0].name),
    ['Da Ana']
  )
  assert.deepEqual(
    (await own(MESTRE)).map(row => row.document.layouts[0].name),
    ['Do mestre']
  )
  assert.deepEqual(await own(BRUNO), [])

  // Revisão antiga e primeira gravação repetida não passam por cima.
  assert.equal((await save(ANA, 1, documentWith('Da Ana 2'))).revision, 2)
  await denied(save(ANA, 1, documentWith('Atrasado')), '40001')
  await denied(save(ANA, 0, documentWith('Atrasado')), '40001')
  assert.equal((await own(ANA))[0].document.layouts[0].name, 'Da Ana 2')

  // Quem não lê a ficha não grava nem descobre nada.
  for (const user of [BRUNO, OUTRO]) await denied(save(user, 0, documentWith('Intruso')), '42501')
  await denied(save(ANA, 0, documentWith('Intruso'), {character: null, copy: COPY}), '42501')
  await denied(save(ANA, 0, documentWith('x'), {copy: COPY}), '42501')
  await denied(save(null, 0, documentWith('x'), {role: 'anon'}), '42501')
  await denied(as(null, 'select * from public.sheet_layout_preferences', [], 'anon'), '42501')
  assert.equal((await save(BRUNO, 0, documentWith('Da cópia'), {character: null, copy: COPY})).revision, 1)

  // Pela tabela direta: não dá para escolher dono, revisão nem apagar; a linha alheia não aparece.
  const raw = JSON.stringify(documentWith('Direto'))
  await denied(
    as(ANA, 'insert into public.sheet_layout_preferences(user_id,character_id,document) values ($1,$2,$3)', [
      BRUNO,
      HERO,
      raw,
    ]),
    '42501'
  )
  await denied(as(ANA, 'update public.sheet_layout_preferences set revision=9'), '42501')
  await denied(as(ANA, 'update public.sheet_layout_preferences set user_id=$1', [BRUNO]), '42501')
  await denied(as(ANA, 'delete from public.sheet_layout_preferences'), '42501')
  assert.equal(
    (await as(MESTRE, 'update public.sheet_layout_preferences set document=$1 returning id', [raw])).length,
    1
  )
  assert.equal((await own(ANA))[0].revision, 2)

  // Só posições: nada de HTML, endereço, texto longo, chave estranha ou documento enorme.
  const base = documentWith('Ok')
  for (const bad of [
    null,
    [],
    {...base, retrato: 'x'},
    {...base, active: 'original'},
    {...base, layouts: {}},
    {...base, layouts: [{name: '<b>oi</b>'}]},
    {...base, layouts: [{name: 'https://exemplo.test/a.png'}]},
    {...base, layouts: [{name: 'x'.repeat(81)}]},
    {...base, layouts: Array(21).fill({name: 'a'})},
    {...base, layouts: Array.from({length: 20}, () => ({n: Array(3000).fill(1)}))},
  ])
    await denied(save(ANA, 2, bad), '22023')
  assert.equal((await save(ANA, 2, {...base, layouts: [{format: 9, id: 'futuro', name: 'Do futuro'}]})).revision, 3)

  // Perder o acesso à campanha esconde a preferência sem afetar a de quem continua.
  await db.query('delete from public.campaign_characters where id=$1', [LINK])
  assert.deepEqual(await own(MESTRE), [])
  await denied(save(MESTRE, 2, base), '42501')
  assert.equal((await own(ANA)).length, 1)

  // Conta desativada não lê nem grava; ficha excluída leva a preferência.
  await db.exec(`update public.managed_accounts set active=false where user_id='${ANA}'`)
  assert.deepEqual(await own(ANA), [])
  await denied(save(ANA, 3, base), '42501')
  await db.query('delete from public.characters where id=$1', [HERO])
  assert.equal((await db.query('select count(*)::int n from public.sheet_layout_preferences')).rows[0].n, 1)

  // Nada de Realtime, e a reversão tira tudo o que foi criado.
  assert.equal(
    (await db.query("select count(*)::int n from pg_publication_tables where tablename='sheet_layout_preferences'"))
      .rows[0].n,
    0
  )
  const file = 'supabase/rollbacks/20261228120000_sheet_layout_preferences.sql'
  await db.exec(await readFile(new URL('../' + file, import.meta.url), 'utf8'))
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname like '%sheet_layout%'")).rows[0].n, 0)
  assert.equal(
    (await db.query('select count(*)::int n from sheet_layout_backup.sheet_layout_preferences')).rows[0].n,
    1
  )
})
