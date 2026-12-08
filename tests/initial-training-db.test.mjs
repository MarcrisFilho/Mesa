import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {creationDraft, finishCreation} from '../src/domain/character-creation.js'

const sql = await readFile(
  new URL('../supabase/migrations/20261120120000_initial_training_and_occultist_powers.sql', import.meta.url),
  'utf8'
)
const prior = await readFile(
  new URL('../supabase/migrations/20261118120000_official_abilities.sql', import.meta.url),
  'utf8'
)

test('migração incremental é reaplicável e catálogo inclui oito poderes protegidos por ID', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
   create schema auth; create schema private;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function private.account_ready() returns boolean language sql stable as $$select true$$;
   create table public.characters(id bigint generated always as identity primary key,sheet_data jsonb not null);
   grant usage on schema public,private to authenticated,anon;`)
    await db.exec(prior)
    await db.exec(sql)
    await db.exec(sql)
    const rows = (
      await db.query(
        "select id,data from public.official_abilities where id in ('ocultista_poder_guiado_pelo_paranormal','ocultista_poder_identificacao_paranormal','ocultista_poder_improvisar_componentes','ocultista_poder_intuicao_paranormal','ocultista_poder_mestre_em_elemento','ocultista_poder_ritual_potente','ocultista_poder_ritual_predileto','ocultista_poder_tatuagem_ritualistica') order by id"
      )
    ).rows
    assert.equal(rows.length, 8)
    assert.equal(
      rows.find(row => row.id === 'ocultista_poder_mestre_em_elemento').data.requisitos,
      'Especialista em Elemento; NEX 45%'
    )
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", ['00000000-0000-4000-8000-000000000001'])
    const draft = creationDraft('Jogador'),
      sheet = draft.sheet_data
    draft.name = 'Agente'
    sheet.attributes.agility.base = 3
    sheet.attributes.vigor.base = 3
    sheet.identity.class = {id: 'combatente', version: 'manual-1', label: 'Combatente'}
    sheet.identity.origin = {id: 'custom-origin', version: 'mesa-origin-v1', label: 'Origem'}
    Object.assign(sheet.modules.origin_v1, {
      description: 'Origem.',
      ability: 'Poder.',
      skill_1: 'luta',
      skill_2: 'reflexos',
    })
    Object.assign(sheet.modules.initial_training_v1, {
      combat_style: 'luta',
      combat_resistance: 'reflexos',
      free_skills: JSON.stringify(['acrobacia', 'artes', 'atletismo', 'ciencias']),
    })
    const saved = finishCreation(draft).sheet_data
    await db.query('insert into public.characters(sheet_data) values($1)', [saved])
    const forged = structuredClone(saved)
    forged.skills.find(skill => skill.id === 'ciencias').training = 'untrained'
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /training does not match/i
    )
    forged.skills.find(skill => skill.id === 'ciencias').training = 'trained'
    delete forged.skills.find(skill => skill.id === 'ciencias').training
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /training does not match/i
    )
    forged.skills.find(skill => skill.id === 'ciencias').training = 'trained'
    forged.modules.initial_training_v1.free_skills = JSON.stringify(['acrobacia', 'artes', 'atletismo', 'atletismo'])
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /Invalid free training/i
    )
    forged.modules.creation_v1.profile = 'mesa-base-4-v1'
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /profile required/i
    )
    await db.query('insert into public.characters(sheet_data) values($1)', [{legacy: true}])
  } finally {
    await db.close()
  }
})
