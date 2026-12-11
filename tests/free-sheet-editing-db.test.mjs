import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// Ficha livre (20261214120000): regras do livro não travam mais o banco.
// Autorização, revisão e idempotência continuam valendo.
test('banco aceita ritual fora da regra, evolução acima do círculo e maldição com PE insuficiente', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const as = async n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
   create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
    const directory = new URL('../supabase/migrations/', import.meta.url)
    for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort())
      await db.exec(await readFile(new URL(name, directory), 'utf8'))
    for (const n of [1, 2]) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `free${n}@example.test`])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `free.${n}`, 'player']
      )
    }
    const fighter = emptySheet()
    fighter.identity.nex = 5
    fighter.identity.class = {id: 'combatente', version: '1', label: 'Combatente'}
    fighter.resources.pe = {current: 3, max: 10}
    const occultist = emptySheet()
    occultist.identity.nex = 5
    occultist.identity.class = {id: 'ocultista', version: '1', label: 'Ocultista'}
    await db.query(
      "insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Lutadora',$3),($4,$2,'Ocultista',$5)",
      [id(10), id(1), fighter, id(11), occultist]
    )

    // Aprender ritual: combatente, 4º círculo e Medo agora passam; repetir devolve o mesmo.
    await as(1)
    const claim = async (character, ritual, element) =>
      (await one('select public.claim_official_ritual($1,null,$2,$3) as id', [character, ritual, element])).id
    const high = await claim(id(10), 'controle_mental', 'Conhecimento')
    assert.ok(high)
    assert.equal(await claim(id(10), 'controle_mental', 'Conhecimento'), high)
    assert.ok(await claim(id(10), 'cineraria', 'Medo'))
    for (const ritual of ['luz', 'cicatrizacao', 'enfeiticar', 'decadencia'])
      assert.ok(await claim(id(10), ritual, null)) // passa do antigo limite de rituais do NEX
    await assert.rejects(claim(id(10), 'amaldicoar_arma', null), /elemento/i) // formato continua validado
    await as(2)
    await assert.rejects(claim(id(10), 'luz', 'Energia'), /indisponível|autorizado/i) // ficha de outro jogador
    await db.exec('reset role')

    // Evolução de NEX: ritual de 4º círculo no 10% é aceito.
    const before = await one('select revision,sheet_data from public.characters where id=$1', [id(11)])
    const progressed = structuredClone(before.sheet_data)
    progressed.identity.nex = 10
    const rituals = [{id: 'controle_mental', element: 'Conhecimento', kind: 'normal'}]
    await db.exec('set role service_role')
    const event = await one(
      'select (public.confirm_nex_progression_v2($1,$2,$3,$4,null,$5,5,10,$6,$7,$8,$9)).id as id',
      [
        id(1),
        id(50),
        'b'.repeat(64),
        id(11),
        before.revision,
        [10],
        progressed,
        {schema_version: 1, rituals},
        JSON.stringify(rituals),
      ]
    )
    assert.ok(event.id)
    assert.equal(
      (
        await one(
          "select count(*)::int n from public.content_instances where character_id=$1 and data #>> '{snapshot,origin,id}'='official-ritual:controle_mental'",
          [id(11)]
        )
      ).n,
      1
    )

    // Maldição com custo maior que o PE atual: o PE vai a 0 em vez de travar.
    const {revision} = await one('select revision from public.characters where id=$1', [id(10)])
    const spent = await one(
      'select public.record_equipment_resources($1,$2,$3,$4,null,$5,$6,$7,null,null,$8) as value',
      [id(1), id(60), 'c'.repeat(64), id(10), revision, 8, 10, 'Maldição cara']
    )
    assert.equal(Number(spent.value.pe.after_value), 0)
    assert.equal(
      (
        await one("select (sheet_data #>> '{resources,pe,current}')::int pe from public.characters where id=$1", [
          id(10),
        ])
      ).pe,
      0
    )
    await assert.rejects(
      one('select public.record_equipment_resources($1,$2,$3,$4,null,$5,$6,$7,null,null,$8)', [
        id(1),
        id(61),
        'd'.repeat(64),
        id(10),
        revision, // revisão velha continua travando
        1,
        10,
        'Revisão antiga',
      ]),
      /ficha alterada/
    )
  } finally {
    await db.close()
  }
})
