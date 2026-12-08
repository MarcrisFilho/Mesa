import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {creationDraft, finishCreation} from '../src/domain/character-creation.js'

const migration = await readFile(
  new URL('../supabase/migrations/20261204120000_survivor_initial_training.sql', import.meta.url),
  'utf8'
)
function draft(classId) {
  const value = creationDraft('Jogador'),
    sheet = value.sheet_data
  value.name = 'Agente'
  sheet.attributes.agility.base = 3
  sheet.attributes.vigor.base = 3
  sheet.identity.class = {id: classId, label: classId, version: 'manual-1'}
  sheet.identity.origin = {id: 'origem_local', label: 'Origem local', version: 'manual-1'}
  Object.assign(sheet.modules.origin_v1, {
    description: 'Origem.',
    ability: 'Habilidade.',
    skill_1: 'acrobacia',
    skill_2: 'artes',
  })
  if (classId === 'sobrevivente') {
    sheet.modules.survivor_specialization_v1 = {id: 'durao'}
    sheet.modules.initial_training_v1.free_skills = '["sobrevivencia","tatica"]'
  } else
    Object.assign(sheet.modules.initial_training_v1, {
      combat_style: 'luta',
      combat_resistance: 'fortitude',
      free_skills: '["sobrevivencia","tatica"]',
    })
  return finishCreation(value).sheet_data
}

test('migration local valida Sobrevivente e mantém criação de Combatente', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create schema auth; create schema private;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create table public.characters(id bigint generated always as identity primary key,sheet_data jsonb not null);
   create table public.campaign_characters(id bigint generated always as identity primary key,sheet_data jsonb not null);
   create function private.validate_initial_training_insert() returns trigger language plpgsql as $$begin return new; end$$;
   create trigger validate_initial_training_insert before insert on public.characters for each row execute function private.validate_initial_training_insert();`)
    await db.exec(migration)
    await db.exec(migration)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", ['00000000-0000-4000-8000-000000000001'])
    const survivor = draft('sobrevivente')
    survivor.identity.nex = 5 // A versão isolada deste teste antecede o Treinamento Especial.
    await db.query('insert into public.characters(sheet_data) values($1)', [survivor])
    await db.query('insert into public.campaign_characters(sheet_data) values($1)', [survivor])
    await db.query('insert into public.characters(sheet_data) values($1)', [draft('combatente')])
    const forged = structuredClone(survivor)
    delete forged.modules.survivor_specialization_v1
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /Invalid survivor specialization/
    )
    forged.modules.survivor_specialization_v1 = {id: 'invalida'}
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /Invalid survivor specialization/
    )
    forged.modules.survivor_specialization_v1.id = 'durao'
    forged.combat.proficiencies = []
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /Missing survivor proficiency/
    )
    forged.combat.proficiencies = ['Armas simples']
    forged.modules.initial_training_v1.free_skills = '["sobrevivencia","sobrevivencia"]'
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /Invalid free training/
    )
    forged.modules.initial_training_v1.free_skills = '["sobrevivencia","tatica"]'
    forged.skills.find(skill => skill.id === 'tatica').training = 'untrained'
    await assert.rejects(
      db.query('insert into public.characters(sheet_data) values($1)', [forged]),
      /training does not match/
    )
    const invalidUpdate = structuredClone(survivor)
    invalidUpdate.combat.proficiencies = []
    await assert.rejects(
      db.query('update public.characters set sheet_data=$1 where id=1', [invalidUpdate]),
      /Missing survivor proficiency/
    )
    await assert.rejects(
      db.query('update public.campaign_characters set sheet_data=$1 where id=1', [invalidUpdate]),
      /Missing survivor proficiency/
    )
    await db.query('insert into public.characters(sheet_data) values($1)', [{legacy: true}])
  } finally {
    await db.close()
  }
})
