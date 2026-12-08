import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveAttackSkill} from '../src/domain/rules/attack-skills.js'

const skills = [
  {id: 'luta', name: 'Luta'},
  {id: 'pontaria', name: 'Pontaria'},
  {id: 'medicina', name: 'Medicina'},
  {id: 'ocultismo', name: 'Ocultismo'},
]
const sheet = (kind, config = undefined) => ({
  skills,
  modules: {attack_context_v1: {golpe: kind}, ...(config === undefined ? {} : {attack_skill_v1: config})},
})
const atk = {id: 'golpe'}

test('corpo a corpo permite Luta', () => assert.equal(resolveAttackSkill(sheet('melee'), atk, 'luta').ok, true))
test('corpo a corpo rejeita Medicina', () =>
  assert.equal(resolveAttackSkill(sheet('melee'), atk, 'medicina').ok, false))
test('corpo a corpo rejeita Pontaria', () =>
  assert.equal(resolveAttackSkill(sheet('melee'), atk, 'pontaria').ok, false))
test('distância permite Pontaria', () => assert.equal(resolveAttackSkill(sheet('ranged'), atk, 'pontaria').ok, true))
test('distância rejeita Luta', () => assert.equal(resolveAttackSkill(sheet('ranged'), atk, 'luta').ok, false))
test('perícia personalizada válida é permitida', () =>
  assert.equal(resolveAttackSkill(sheet('melee', {golpe: 'ocultismo'}), atk, 'ocultismo').ok, true))
test('perícia padrão é rejeitada quando o ataque tem perícia especial', () =>
  assert.equal(resolveAttackSkill(sheet('melee', {golpe: 'ocultismo'}), atk, 'luta').ok, false))
test('perícia personalizada ausente na ficha é rejeitada', () =>
  assert.equal(resolveAttackSkill(sheet('melee', {golpe: 'nao_existe'}), atk, 'nao_existe').ok, false))
test('configuração nula explícita não volta silenciosamente à padrão', () =>
  assert.equal(resolveAttackSkill(sheet('melee', {golpe: null}), atk, 'luta').ok, false))
test('tipo de ataque desconhecido bloqueia automação', () =>
  assert.equal(resolveAttackSkill(sheet('magia'), atk, 'luta').ok, false))
test('tipo ausente bloqueia automação', () =>
  assert.equal(resolveAttackSkill({skills, modules: {}}, atk, 'luta').ok, false))
test('perícia não cadastrada bloqueia automação', () =>
  assert.equal(resolveAttackSkill({skills: [], modules: {attack_context_v1: {golpe: 'melee'}}}, atk, 'luta').ok, false))
test('perícias ambíguas bloqueiam a automação', () =>
  assert.equal(
    resolveAttackSkill(
      {skills: [...skills, {id: 'luta2', name: 'Luta'}], modules: {attack_context_v1: {golpe: 'melee'}}},
      atk,
      'luta'
    ).ok,
    false
  ))
test('identifica pelo nome da perícia se o ID for diferente', () =>
  assert.equal(
    resolveAttackSkill(
      {skills: [{id: 'skill_1', name: 'Luta'}], modules: {attack_context_v1: {golpe: 'melee'}}},
      atk,
      'skill_1'
    ).ok,
    true
  ))
test('não aceita configuração personalizada com tipo incorreto', () =>
  assert.equal(resolveAttackSkill(sheet('melee', []), atk, 'luta').ok, false))
test('não aceita ataque inexistente', () =>
  assert.equal(resolveAttackSkill(sheet('melee'), undefined, 'luta').ok, false))
