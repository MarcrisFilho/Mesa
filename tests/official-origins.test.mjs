import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {creationDraft, creationErrors, finishCreation} from '../src/domain/character-creation.js'
import {adaptSheet} from '../src/domain/character-sheet.js'
import {applyOfficialOrigin, officialOriginId} from '../src/domain/rules/official-origin.js'
import {
  calculateResource,
  defense,
  materializeResources,
  skillTotal,
} from '../src/domain/rules/character-calculations.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {collectEffectSources, effectContext} from '../src/domain/effects/sources.js'
import {resolveEffects} from '../src/domain/effects/engine.js'

const migrations = [
  '001_initial.sql',
  '002_private_auth.sql',
  '003_fix_admin_creation.sql',
  '20261105120000_character_creation_foundation.sql',
  '20261106120000_dice_roll_history.sql',
  '20261107120000_game_resource_actions.sql',
  '20261108120000_character_progression.sql',
  '20261109120000_master_center.sql',
  '20261110120000_resource_integrity.sql',
  '20261111120000_tabletop.sql',
  '20261112120000_campaign_deletion.sql',
  '20261113120000_tabletop_scene_simplification.sql',
  '20261114120000_narrative_npcs.sql',
  '20261115120000_official_origins.sql',
]
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('26 origens oficiais: SQL local, catálogo protegido e seed sem duplicação', async () => {
  const db = new PGlite()
  try {
    await db.exec(
      'create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;' +
        "create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');" +
        "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;" +
        'grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;' +
        'create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);' +
        'create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));' +
        'alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;' +
        'grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;'
    )
    for (const name of migrations)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    const catalog = (await db.query('select * from public.official_origins order by name')).rows
    assert.equal(catalog.length, 26)
    assert.equal(new Set(catalog.map(row => row.id)).size, 26)
    assert.ok(catalog.every(row => row.description && row.power_name && row.power_description && row.mechanics))
    assert.equal(catalog.find(row => row.id === 'amnesico').trained_skills.length, 0)
    const executive = catalog.find(row => row.id === 'executivo')
    assert.deepEqual(executive.mechanics.conditions_any, [
      'teste de perícia durante teste estendido',
      'usar ação para revisar documentos físicos ou digitais',
    ])
    assert.equal(executive.mechanics.cost_pe, 2)
    assert.equal(executive.mechanics.bonus, 5)
    assert.match(executive.power_description, /, ou ao usar uma ação/)
    assert.equal(catalog.find(row => row.id === 'cultista_arrependido').mechanics.automation, 'initial_sanity')
    for (const row of catalog) {
      const sheet = creationDraft().sheet_data
      applyOfficialOrigin(sheet, row, row.id === 'amnesico' ? ['Crime', 'Furtividade'] : [])
      assert.equal(officialOriginId(sheet), row.id)
      assert.equal(sheet.modules.origin_v1.ability.startsWith(`${row.power_name}:`), true)
      assert.notEqual(sheet.modules.origin_v1.skill_1, sheet.modules.origin_v1.skill_2)
    }
    const seed = await readFile(
      new URL('../supabase/migrations/20261115120000_official_origins.sql', import.meta.url),
      'utf8'
    )
    await db.exec(seed.slice(seed.indexOf('insert into public.official_origins'), seed.lastIndexOf('commit;')))
    assert.equal((await db.query('select count(*)::int n from public.official_origins')).rows[0].n, 26)
    await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
      uid(1),
      'origin@example.test',
      {mesa_username: 'origin.user'},
    ])
    await db.query(
      'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
      [uid(1), 'origin.user', 'player']
    )
    await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${uid(1)}',false)`)
    assert.equal((await db.query('select count(*)::int n from public.official_origins')).rows[0].n, 26)
    await assert.rejects(
      db.query("update public.official_origins set name='Alterada' where id='policial'"),
      /permission denied/i
    )
    await assert.rejects(
      db.query(
        "insert into public.official_origins(id,name,description,trained_skills,power_name,power_description) values('fake','Fake','x',array['Crime','Luta'],'Fake','x')"
      ),
      /permission denied/i
    )
    await db.exec('reset role;set role anon')
    await assert.rejects(db.query('select * from public.official_origins'), /permission denied/i)
  } finally {
    await db.close()
  }
})

test('seleção oficial preserva homebrew e aplica treino e bônus permanentes sem duplicação', () => {
  const draft = creationDraft('Jogador'),
    sheet = draft.sheet_data
  sheet.identity.class = {id: 'combatente', version: 'manual-1', label: 'Combatente'}
  sheet.attributes.vigor.base = 2
  sheet.attributes.strength.base = 3
  sheet.attributes.agility.base = 2
  const row = (id, name, trained_skills, power_name = 'Poder') => ({
    id,
    name,
    description: 'Descrição confirmada.',
    trained_skills,
    power_name,
    power_description: 'Efeito confirmado.',
  })
  applyOfficialOrigin(sheet, row('desgarrado', 'Desgarrado', ['Fortitude', 'Sobrevivência']))
  assert.equal(officialOriginId(sheet), 'desgarrado')
  assert.equal(
    skillTotal(
      sheet,
      sheet.skills.find(s => s.id === 'fortitude')
    ).training,
    5
  )
  assert.equal(calculateResource(sheet, 'pv').originBonus, 1)
  sheet.identity.nex = 15
  assert.equal(calculateResource(sheet, 'pv').originBonus, 3)
  applyOfficialOrigin(sheet, row('vitima', 'Vítima', ['Reflexos', 'Vontade']))
  assert.equal(calculateResource(sheet, 'pv').originBonus, 0)
  assert.equal(calculateResource(sheet, 'sanidade').originBonus, 3)
  applyOfficialOrigin(sheet, row('universitario', 'Universitário', ['Atualidades', 'Investigação']))
  assert.equal(calculateResource(sheet, 'pe').originBonus, 2)
  sheet.identity.nex = 5
  applyOfficialOrigin(sheet, row('policial', 'Policial', ['Percepção', 'Pontaria']))
  assert.equal(defense(sheet).total, 14)
  assert.equal(defense(sheet).total, 14)
  applyOfficialOrigin(sheet, row('lutador', 'Lutador', ['Luta', 'Reflexos']))
  const sources = collectEffectSources(sheet)
  assert.equal(
    resolveEffects({
      base: 0,
      target: {kind: 'damage', key: 'melee'},
      rules: sheet.rules,
      sources,
      context: effectContext(sheet),
    }).value,
    2
  )
  assert.equal(
    resolveEffects({
      base: 0,
      target: {kind: 'damage', key: 'ranged'},
      rules: sheet.rules,
      sources,
      context: effectContext(sheet),
    }).value,
    0
  )
  Object.assign(sheet.modules.initial_training_v1, {
    combat_style: 'luta',
    combat_resistance: 'reflexos',
    free_skills: JSON.stringify(['acrobacia', 'artes', 'atletismo', 'ciencias']),
  })
  assert.equal(finishCreation({...draft, name: 'Agente'}).sheet_data.identity.origin.id, 'official_lutador')
  applyOfficialOrigin(sheet, row('academico', 'Acadêmico', ['Ciências', 'Investigação']))
  assert.equal(collectEffectSources(sheet).filter(source => source.type === 'origin').length, 0)
  assert.throws(() => applyOfficialOrigin(sheet, row('amnesico', 'Amnésico', [])), /Escolha duas perícias/)
  applyOfficialOrigin(sheet, row('amnesico', 'Amnésico', []), ['Crime', 'Furtividade'])
  assert.equal(sheet.modules.origin_v1.skill_1, 'crime')
  assert.equal(sheet.modules.origin_v1.skill_2, 'furtividade')
  Object.assign(sheet.modules.initial_training_v1, {
    combat_style: 'luta',
    combat_resistance: 'reflexos',
    free_skills: JSON.stringify(['acrobacia', 'artes']),
  })
  const amnesic = finishCreation({...draft, name: 'Amnésica'}).sheet_data
  const restored = adaptSheet(amnesic).sheet
  assert.equal(
    skillTotal(
      restored,
      restored.skills.find(skill => skill.id === 'crime')
    ).training,
    5
  )
  assert.equal(
    skillTotal(
      restored,
      restored.skills.find(skill => skill.id === 'furtividade')
    ).training,
    5
  )
  assert.throws(
    () => applyOfficialOrigin(sheet, row('amnesico', 'Amnésico', []), ['Crime', 'Crime']),
    /duas perícias diferentes/
  )
  assert.throws(
    () => applyOfficialOrigin(sheet, row('amnesico', 'Amnésico', []), ['Crime', 'Perícia inventada']),
    /ausente na ficha/
  )
  assert.equal(officialOriginId(sheet), 'amnesico')
  sheet.identity.origin = {id: 'custom-origin', version: 'mesa-origin-v1', label: 'Homebrew'}
  assert.equal(officialOriginId(sheet), null)
  assert.equal(calculateResource(sheet, 'pv').originBonus, 0)
})

test('Cultista Arrependido reduz só a Sanidade inicial, preserva crescimento e escolha', () => {
  const base = {combatente: [12, 3], especialista: [16, 4], ocultista: [20, 5]}
  for (const [classId, [initial, gain]] of Object.entries(base)) {
    const draft = creationDraft('Jogador'),
      sheet = draft.sheet_data
    sheet.identity.class = {id: classId, version: 'manual-1', label: classId}
    sheet.attributes.vigor.base = 2
    sheet.attributes.strength.base = 3
    sheet.attributes.agility.base = 2
    applyOfficialOrigin(sheet, {
      id: 'cultista_arrependido',
      name: 'Cultista Arrependido',
      description: 'Ex-cultista.',
      trained_skills: ['Ocultismo', 'Religião'],
      power_name: 'Traços do Outro Lado',
      power_description: 'Metade da Sanidade inicial e poder à escolha.',
    })
    assert.ok(creationErrors({...draft, name: 'Cultista'}).some(error => error.includes('poder paranormal')))
    sheet.modules.origin_v1.paranormal_power_choice = 'Poder escolhido pelo mestre'
    if (classId === 'combatente')
      Object.assign(sheet.modules.initial_training_v1, {
        combat_style: 'luta',
        combat_resistance: 'fortitude',
        free_skills: JSON.stringify(['acrobacia', 'artes']),
      })
    if (classId === 'especialista')
      Object.assign(sheet.modules.initial_training_v1, {
        free_skills: JSON.stringify([
          'acrobacia',
          'adestramento',
          'artes',
          'atletismo',
          'atualidades',
          'ciencias',
          'crime',
          'diplomacia',
        ]),
      })
    if (classId === 'ocultista')
      Object.assign(sheet.modules.initial_training_v1, {
        free_skills: JSON.stringify(['acrobacia', 'adestramento', 'artes', 'atletismo', 'atualidades']),
      })
    const created = finishCreation({...draft, name: 'Cultista'}).sheet_data
    assert.equal(created.resources.sanidade.max, initial / 2)
    assert.equal(created.resources.sanidade.current, initial / 2)
    assert.equal(materializeResources(created).resources.sanidade.max, initial / 2)
    const at10 = previewNexProgression(created, 10).sheet
    assert.equal(at10.resources.sanidade.max, initial / 2 + gain)
    assert.equal(at10.resources.sanidade.current, initial / 2 + gain)
    assert.equal(calculateResource(at10, 'sanidade').initial, initial / 2)
    assert.equal(materializeResources(at10).resources.sanidade.max, initial / 2 + gain)
    const at95 = previewNexProgression(at10, 95).sheet
    assert.equal(at95.resources.sanidade.max, initial / 2 + 18 * gain)
    assert.equal(at95.resources.sanidade.current, initial / 2 + 18 * gain)
    const at99 = previewNexProgression(at95, 99).sheet
    assert.equal(at99.resources.sanidade.max, at95.resources.sanidade.max)
    assert.equal(at99.modules.origin_v1.paranormal_power_choice, 'Poder escolhido pelo mestre')
  }
})
