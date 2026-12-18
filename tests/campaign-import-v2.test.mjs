import test, {after, before} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {campaignEntryDetails, importablePlan, parseCampaignImport} from '../src/domain/campaign-import.js'
import {saveCampaignImport} from '../src/lib/campaign-import-repository.js'
import {validateDocument} from '../src/domain/contracts.js'
import {adaptSheet} from '../src/domain/character-sheet.js'
import {calculateResource, defense, skillTotal} from '../src/domain/rules/character-calculations.js'
import {combatAttacks, findCombatAttack} from '../src/domain/rules/combat-attacks.js'
import {ownedAbilityIds} from '../src/domain/rules/official-ability-effects.js'
import {equipmentProfile} from '../src/domain/rules/equipment-customization.js'
import {progressionChoices} from '../src/domain/rules/progression-choices.js'
import {previewNexProgression} from '../src/domain/rules/progression.js'
import {ritualRolls} from '../src/domain/creations.js'
import {creatureDocument, validateCreature} from '../src/domain/rules/creature-sheet.js'
import {ritualCatalogData, ritualVersions} from '../src/domain/rules/ritual-rolls.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {mesaCatalogs, mesaDatabase, testId} from './helpers/mesa-database.mjs'

const example = () => readFileSync(new URL('../public/docs/mesa-campanha-exemplo.json', import.meta.url), 'utf8')
const legacy = () => readFileSync(new URL('./fixtures/mesa-campanha-v1.json', import.meta.url), 'utf8')
const CAMPAIGN = testId(10)
let db, catalogs

before(async () => {
  db = await mesaDatabase()
  catalogs = await mesaCatalogs(db)
  for (const [n, role] of [
    [1, 'master'],
    [2, 'player'],
    [3, 'master'],
  ]) {
    await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
      testId(n),
      `import${n}@example.test`,
      {mesa_username: `import.${n}`},
    ])
    await db.query(
      'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
      [testId(n), `import.${n}`, role]
    )
  }
  await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$5,$6)', [
    CAMPAIGN,
    testId(1),
    'Mesa A',
    testId(11),
    testId(3),
    'Mesa B',
  ])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [CAMPAIGN, testId(2)])
})
after(() => db?.close())

const as = n =>
  db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${testId(n)}',false)`)
// Mesmo formato do cliente do Supabase, para testar o repositório de verdade.
const client = {
  async rpc(name, args) {
    try {
      const {rows} = await db.query(`select public.${name}($1,$2) result`, [
        args.p_campaign,
        JSON.stringify(args.p_payload),
      ])
      return {data: rows[0].result, error: null}
    } catch (error) {
      return {data: null, error}
    }
  },
}
const parse = (text, extra = {}) => parseCampaignImport(text, {catalogs, campaignId: CAMPAIGN, ...extra})
const file = (entries, homebrew) =>
  JSON.stringify({format: 'mesa-campanha', version: 2, ...(homebrew ? {homebrew} : {}), entries})
const one = (entry, homebrew) => parse(file([{kind: 'npc_sheet', name: 'Teste', ...entry}], homebrew)).entries[0]
const good = (entry, homebrew) => {
  const result = one(entry, homebrew)
  assert.deepEqual(result.errors, [])
  assert.ok(validateDocument('sheet', result.row.sheet_data))
  assert.equal(adaptSheet(result.row.sheet_data).error, undefined)
  return {sheet: result.row.sheet_data, instances: result.bundle.instances, ...result}
}
const total = ({sheet, instances}, key) => calculateResource(sheet, key, instances).effective
const stored = async name => {
  const row = (
    await db.query('select * from public.campaign_characters where campaign_id=$1 and name=$2', [CAMPAIGN, name])
  ).rows[0]
  if (!row) return null
  const instances = (
    await db.query(
      'select id,data,revision,source_creation_id from public.content_instances where campaign_character_id=$1',
      [row.id]
    )
  ).rows
  return {row, sheet: row.sheet_data, instances}
}
const allAttacks = (sheet, instances) => [...combatAttacks(sheet, instances), ...(sheet.combat.attacks ?? [])]
const count = async table => (await db.query(`select count(*)::int n from public.${table}`)).rows[0].n

test('O exemplo baixável importa inteiro, sem erros, e só avisa o que o MESA não tem', () => {
  const result = parse(example())
  assert.equal(result.error, '')
  for (const item of [...result.entries, ...result.definitions]) assert.deepEqual(item.errors, [], item.name)
  const warned = result.entries.filter(entry => entry.warnings.length).map(entry => entry.name)
  assert.deepEqual(warned, ['Dante Vilar', 'Guardião do Portão'])
  assert.deepEqual([...new Set(result.entries.map(entry => entry.kind))].sort(), ['creature', 'npc', 'npc_sheet'])
})

test('Dante Vilar: trilha, escolhas, inventário, melhorias, ataques e habilidades no lugar certo', () => {
  const entry = parse(example()).entries.find(item => item.name === 'Dante Vilar')
  const sheet = entry.row.sheet_data
  const instances = entry.bundle.instances
  assert.equal(sheet.identity.class.id, 'combatente')
  assert.equal(sheet.identity.path.label, 'Operações Especiais')
  assert.equal(sheet.identity.origin.id, 'official_militar')
  assert.equal(sheet.identity.rank, 'Agente especial')
  assert.equal(sheet.identity.nex, 25)
  assert.match(sheet.identity.notes, /Codinome: Espectro/)
  const owned = ownedAbilityIds(sheet, instances)
  assert.ok(owned.has('combatente_trilha_iniciativa_aprimorada'))
  assert.ok(owned.has('combatente_poder_reflexos_defensivos'))
  const chosen = progressionChoices(sheet)
  assert.deepEqual(chosen.get(10), ['Iniciativa Aprimorada'])
  assert.deepEqual(chosen.get(15), ['Reflexos Defensivos'])
  assert.deepEqual(chosen.get(20), ['+1 Agilidade'])
  // Atributos finais não recebem o aumento de novo.
  assert.equal(sheet.attributes.agility.base, 3)
  const byName = name => instances.find(row => row.data.snapshot.name === name)
  assert.deepEqual(
    ['Carabina', 'Faca de combate', 'Proteção leve', 'Balas longas'].map(name => Boolean(byName(name))),
    [true, true, true, true]
  )
  assert.equal(equipmentProfile(byName('Carabina'), sheet, instances).entries[0].entry.name, 'Mira Laser')
  assert.equal(byName('Carabina').data.modifications[0].name, 'Coronha Reforçada')
  const attacks = allAttacks(sheet, instances)
  for (const name of ['Carabina', 'Faca de combate', 'Sobrecarga do Braço Mecânico']) {
    assert.equal(attacks.filter(attack => attack.name === name).length, 1, name)
    const attack = findCombatAttack(sheet, instances, attacks.find(item => item.name === name).id)
    assert.ok(attack.damage.length, name)
  }
  const abilities = instances.filter(row => ['ability', 'power'].includes(row.data.snapshot.type))
  assert.deepEqual(
    abilities.map(row => row.data.snapshot.name),
    ['Sobrecarga do Braço Mecânico', 'Defesa com o Braço Mecânico']
  )
  assert.equal(abilities[0].data.snapshot.mechanics.costs.pe, 2)
  assert.doesNotMatch(sheet.identity.notes, /Braço Mecânico/)
  assert.doesNotMatch(JSON.stringify(entry.row), /transmite tudo/)
})

test('1. Combatente com toda a evolução segue as mesmas regras da tela', () => {
  const result = good({
    class: 'combatente',
    nex: 40,
    trail: 'Guerreiro',
    attributes: {forca: 3, vigor: 3, agility: 2},
    skills: {luta: 'veteran', fortitude: 'veteran', atletismo: 'trained'},
    evolution: [
      {nex: 15, power: 'Golpe Pesado'},
      {nex: 20, attribute: 'strength'},
      {nex: 30, power: 'combatente_poder_protecao_pesada'},
      {nex: 35, training: ['luta', 'fortitude', 'atletismo']},
    ],
  })
  const owned = ownedAbilityIds(result.sheet, result.instances)
  for (const id of ['tecnica_letal', 'revidar']) assert.ok(owned.has(`combatente_trilha_${id}`), id)
  assert.equal(result.bundle.events.length, 7)
  assert.deepEqual(result.bundle.events.at(-1).snapshot.after, 40)
  assert.equal(result.sheet.attributes.strength.base, 3)
  assert.equal(result.sheet.skills.find(skill => skill.id === 'luta').training, 'veteran')
  // A ficha importada continua evoluindo pelo fluxo normal.
  assert.equal(previewNexProgression(result.sheet, 45).sheet.identity.nex, 45)
})

test('2. Especialista com toda a evolução, versatilidade, afinidade e perícias', () => {
  const entry = parse(example()).entries.find(item => item.name === 'Helena Prado')
  assert.deepEqual(entry.warnings, [])
  const chosen = progressionChoices(entry.row.sheet_data)
  assert.equal(chosen.get(35).length, 8)
  assert.deepEqual(chosen.get(50), ['Pensamento Ágil', '+1 Agilidade', 'Afinidade: Conhecimento'])
  const selection = entry.bundle.events.find(event => event.after_nex === 50).snapshot.versatility_selection
  assert.equal(selection.class_power_id, 'especialista_poder_pensamento_agil')
})

test('3. Ocultista com poderes e rituais oficiais e homebrew na aba Rituais', () => {
  const entry = parse(example()).entries.find(item => item.name === 'Irmã Benedita')
  assert.deepEqual(entry.warnings, [])
  const rituals = entry.bundle.instances.filter(row => row.data.snapshot.type === 'ritual')
  assert.equal(rituals.length, 9)
  assert.equal(rituals.filter(row => row.ritual).length, 8)
  const custom = rituals.find(row => row.data.snapshot.name === 'Cinzas do Claustro')
  assert.ok(ritualRolls(custom.data.snapshot.effects).length)
  assert.equal(entry.row.sheet_data.conditions[0].label, 'Abalada')
})

test('4. Sobrevivente NEX 0 com especialização', () => {
  const {sheet} = good({class: 'sobrevivente', specialization: 'durao'})
  assert.equal(sheet.identity.nex, 0)
  assert.equal(sheet.modules.survivor_specialization_v1.id, 'durao')
  assert.match(one({class: 'sobrevivente'}).errors.join(), /specialization/)
  assert.match(one({class: 'sobrevivente', specialization: 'durao', nex: 5}).errors.join(), /NEX 0/)
})

test('5. Sem classe e com recursos próprios: os valores finais são respeitados', () => {
  const result = good({
    resources: {pv: {max: 60, current: 12, temporary: 5}, pe: 7, sanidade: 0},
    extra_resources: [{name: 'Chaves', max: 3, current: 2}],
    defense: 18,
    attributes: {agility: 2},
    inventory: [{official: 'protecao_leve', equipped: true}],
    resistances: {energia: -5},
  })
  assert.equal(total(result, 'pv'), 60)
  assert.equal(result.sheet.resources.pv.current, 12)
  assert.equal(result.sheet.resources.pv.temporary, 5)
  assert.equal(result.sheet.resources.extra_chaves.current, 2)
  assert.equal(defense(result.sheet, result.instances).total, 18)
  assert.equal(result.sheet.combat.resistances.energia, -5)
  assert.match(one({}).errors.join(), /informe o máximo/)
})

test('6. Equipamento modificado e amaldiçoado, sem bônus contado em dobro', () => {
  const result = good({
    class: 'combatente',
    resources: {pv: 40},
    inventory: [
      {official: 'espada', equipped: true, upgrades: ['Cruel', {name: 'Antielemento', target_element: 'sangue'}]},
      {official: 'vestimenta', equipped: true, choices: {pericia: 'vontade'}, upgrades: ['Vitalidade']},
    ],
  })
  const sword = result.instances[0]
  assert.equal(equipmentProfile(sword, result.sheet, result.instances).entries.length, 2)
  assert.equal(total(result, 'pv'), 40)
  assert.match(
    one({class: 'combatente', inventory: [{official: 'espada', upgrades: ['Antibombas']}]}).errors.join(),
    /melhoria/
  )
  // Fora da regra, mas do tipo certo: o mestre decide, então só avisa.
  const odd = one({class: 'combatente', inventory: [{official: 'espada', upgrades: ['Mira Laser']}]})
  assert.equal(odd.ok, true)
  assert.match(odd.warnings.join(), /Exige uma arma de fogo/)
})

test('7. Homebrew: definição do arquivo, da biblioteca, repetida e ambígua', () => {
  const ability = {id: 'olho', type: 'ability', name: 'Olho Cinzento', description: 'Vê no escuro.'}
  const first = parse(
    file([{kind: 'npc_sheet', name: 'A', class: 'combatente', abilities: [{homebrew: 'olho'}]}], [ability])
  )
  assert.deepEqual(first.entries[0].errors, [])
  const plan = importablePlan(first)
  assert.equal(plan.creations.length, 1)
  assert.equal(plan.characters[0].instances[0].creation_id, plan.creations[0].id)
  const models = [{id: testId(90), campaign_id: CAMPAIGN, document: plan.creations[0].document}]
  const again = parse(
    file([{kind: 'npc_sheet', name: 'A', class: 'combatente', abilities: [{homebrew: 'olho'}]}], [ability]),
    {models}
  )
  assert.equal(importablePlan(again).creations.length, 0)
  assert.equal(importablePlan(again).characters[0].instances[0].creation_id, testId(90))
  const changed = parse(file([], [{...ability, description: 'Outra.'}]), {models})
  assert.match(changed.definitions[0].warnings.join(), /não será alterada/)
  assert.equal(importablePlan(changed).creations.length, 1)
  const twins = [...models, {...models[0], id: testId(91)}]
  const ambiguous = parse(
    file([{kind: 'npc_sheet', name: 'A', class: 'combatente', abilities: [{homebrew: 'Olho Cinzento'}]}]),
    {
      models: twins,
    }
  )
  assert.match(ambiguous.entries[0].errors.join(), /Use o id/)
  const broken = parse(
    file(
      [{kind: 'npc_sheet', name: 'A', class: 'combatente', abilities: [{homebrew: 'olho'}]}],
      [{...ability, dano: 1}]
    )
  )
  assert.equal(broken.definitions[0].ok, false)
  assert.equal(broken.entries[0].ok, false)
})

test('8. NEX 99 com todas as escolhas', () => {
  const result = good({
    class: 'combatente',
    nex: 99,
    trail: 'Aniquilador',
    attributes: {strength: 5, agility: 4, vigor: 3, intellect: 2},
    skills: {luta: 'expert', pontaria: 'expert', fortitude: 'expert', reflexos: 'expert'},
    resources: {pv: 180, pe: 60, sanidade: 70},
    affinity: 'sangue',
    inventory: [{ref: 'machado', official: 'machado', equipped: true}],
    favorite_weapon: 'machado',
    evolution: [
      {nex: 15, power: 'Golpe Pesado'},
      {nex: 20, attribute: 'strength'},
      {nex: 30, power: 'Artista Marcial'},
      {nex: 35, training: ['luta', 'pontaria', 'fortitude', 'reflexos']},
      {nex: 45, power: 'Transcender', paranormal: 'Sangue de Ferro'},
      {nex: 50, attribute: 'strength', versatility: {trail: 'Guerreiro'}, affinity: 'Sangue'},
      {nex: 60, power: 'Tiro Certeiro'},
      {nex: 70, training: ['luta', 'pontaria', 'fortitude', 'reflexos']},
      {nex: 75, power: 'Ataque de Oportunidade'},
      {nex: 80, attribute: 'agility'},
      {nex: 90, power: 'Incansável'},
      {nex: 95, attribute: 'agility'},
    ],
  })
  assert.equal(result.bundle.events.length, 19)
  assert.equal(result.sheet.identity.affinity, 'sangue')
  assert.equal(total(result, 'pv'), 180)
  const owned = ownedAbilityIds(result.sheet, result.instances)
  for (const id of [
    'combatente_trilha_maquina_de_matar',
    'combatente_trilha_tecnica_letal',
    'paranormal_sangue_sangue_ferro',
  ])
    assert.ok(owned.has(id), id)
  assert.deepEqual(result.warnings, [])
})

test('9. Criatura completa, com os campos que só o editor tinha', () => {
  const entry = parse(example()).entries.find(item => item.kind === 'creature')
  const creature = creatureDocument(entry.row)
  assert.ok(validateCreature(creature))
  assert.deepEqual(creature.hp, {current: 90, max: 110})
  assert.match(creature.senses, /1 km/)
  assert.match(creature.elements, /vestígios/)
  assert.equal(creature.tests.Vontade.modifier, 1)
  assert.match(entry.bundle.secrets, /culto/)
  assert.ok(campaignEntryDetails(entry).some(line => line.label === 'Poderes'))
})

test('13 e 14. JSON inválido, campos desconhecidos e referências inexistentes têm erro claro', () => {
  assert.match(parse('{').error, /JSON válido/)
  assert.match(parse(JSON.stringify({format: 'mesa-campanha', version: 3, entries: []})).error, /1 ou 2/)
  assert.match(parseCampaignImport(file([])).error, /catálogos/i)
  const base = {class: 'combatente', nex: 15}
  for (const [patch, pattern] of [
    [{trail: 'Infiltrador'}, /trilha de Especialista/],
    [{trail: 'Nada'}, /não existe/],
    [{inventory: ['espada lazer']}, /não existe.*Parecidos.*Espada/],
    [{abilities: ['Voar']}, /não existe/],
    [{rituals: ['Nada Disso']}, /não existe/],
    [{evolution: [{nex: 15, power: 'Hacker'}]}, /poder de combatente/],
    [{evolution: [{nex: 12, power: 'Golpe Pesado'}]}, /marco da sequência/],
    [{evolution: [{nex: 30, power: 'Golpe Pesado'}]}, /passa do NEX/],
    [{evolution: [{nex: 15, attribute: 'agility'}]}, /não concede/],
    [{conditions: [{nome: 'x'}]}, /nome/],
    [{campo: 1}, /campo/],
  ]) {
    const entry = one({...base, ...patch})
    assert.equal(entry.ok, false, JSON.stringify(patch))
    assert.match(entry.errors.join('\n'), pattern, JSON.stringify(patch))
  }
})

test('Marco incompleto ou fora da regra só avisa, e o que veio é guardado', () => {
  const missing = good({class: 'combatente', nex: 20, trail: 'Guerreiro'})
  assert.match(missing.warnings.join('\n'), /NEX 15%.*poder/)
  assert.match(missing.warnings.join('\n'), /NEX 20%.*atributo/)
  const loose = good({class: 'combatente', nex: 15, evolution: [{nex: 15, power: 'Segurar o Gatilho'}]})
  assert.ok(ownedAbilityIds(loose.sheet, []).has('combatente_poder_segurar_o_gatilho'))
  assert.ok(loose.warnings.length)
})

test('15. Habilidades e ataques repetidos não duplicam', () => {
  const result = good({
    class: 'combatente',
    nex: 10,
    trail: 'Guerreiro',
    origin: 'Militar',
    inventory: [{official: 'faca', equipped: true}],
    attacks: [{name: 'Faca', damage: '1d4', attack_kind: 'melee'}],
    abilities: [
      'Técnica Letal',
      'Ataque Especial',
      {name: 'Rugido', description: 'x'},
      {name: 'Rugido', description: 'y'},
    ],
  })
  assert.equal(result.instances.length, 2)
  assert.equal(allAttacks(result.sheet, result.instances).filter(attack => attack.name === 'Faca').length, 1)
  assert.equal(result.warnings.filter(text => /duplicada|repetid|duas vezes/.test(text)).length, 4)
})

test('Ataque avulso com bônus rola com a perícia criada para ele', () => {
  const result = good({
    class: 'combatente',
    skills: {luta: 'trained'},
    attacks: [{name: 'Garra', damage: '1d8+1d6+3', attack_kind: 'melee', bonus: 5}],
  })
  const own = result.sheet.skills.find(skill => skill.name === 'Garra (ataque)')
  assert.equal(skillTotal(result.sheet, own).total, 10)
  assert.equal(result.sheet.combat.attacks[0].damage.length, 2)
})

test('11, 12, 16 e 18. Importação mista grava tudo, reabre igual e guarda segredo só para o mestre', async () => {
  await as(1)
  const plan = importablePlan(parse(example()))
  const summary = await saveCampaignImport(client, CAMPAIGN, plan)
  assert.deepEqual(summary, {sheets: 5, creatures: 1, narratives: 1, creations: 4, imagesIgnored: 0})

  const dante = await stored('Dante Vilar')
  assert.equal(adaptSheet(dante.sheet).error, undefined)
  assert.equal(dante.instances.length, 6)
  // Sem dono, a regra de acesso deixa só o mestre ler o segredo.
  assert.equal(dante.row.owner_id, null)
  const attack = combatAttacks(dante.sheet, dante.instances).find(item => item.name === 'Carabina')
  assert.ok(findCombatAttack(dante.sheet, dante.instances, attack.id).damage.length)
  const events = await db.query(
    'select before_nex,after_nex from public.progression_events where campaign_character_id=$1 order by created_at',
    [dante.row.id]
  )
  assert.deepEqual(
    events.rows.map(row => row.after_nex),
    [10, 15, 20, 25]
  )

  const nun = await stored('Irmã Benedita')
  const claims = await db.query('select * from public.official_ritual_claims where campaign_character_id=$1', [
    nun.row.id,
  ])
  assert.equal(claims.rows.length, 8)
  assert.equal(nun.instances.filter(row => row.data.snapshot.type === 'ritual').length, 9)
  assert.ok(nun.instances.find(row => row.data.snapshot.name === 'Fé Inabalável').source_creation_id)
  const local = plan.characters
    .find(row => row.name === 'Irmã Benedita')
    .instances.find(row => row.ritual?.id === 'decadencia')
  const remote = nun.instances.find(row => row.data.snapshot.name === 'Decadência')
  assert.deepEqual(
    {...remote.data.snapshot.mechanics, extensions: 0},
    {...local.data.snapshot.mechanics, extensions: 0}
  )

  const secrets = await db.query('select notes from public.entity_secrets where campaign_character_id=$1', [
    dante.row.id,
  ])
  assert.match(secrets.rows[0].notes, /culto/)
  await as(2)
  for (const table of [
    'entity_secrets',
    'content_instances',
    'campaign_characters',
    'narrative_npcs',
    'narrative_npc_notes',
    'creations',
  ])
    assert.equal(await count(table), 0, table)

  await as(1)
  const old = await saveCampaignImport(client, CAMPAIGN, importablePlan(parse(legacy())))
  assert.deepEqual([old.sheets, old.creatures, old.narratives], [2, 2, 1])
})

test('No combate do tabletop, iniciativa, ataques e rituais das fichas importadas rolam no servidor', async () => {
  await db.exec('reset role')
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: testId(1)}}})},
    // Mesmo contrato do supabase-js, com as funções SQL reais.
    async rpc(name, args) {
      const keys = Object.keys(args)
      const values = keys.map(key =>
        args[key] && typeof args[key] === 'object' ? JSON.stringify(args[key]) : args[key]
      )
      const list = keys.map((key, index) => `${key}=>$${index + 1}`).join(',')
      try {
        return {
          data: (await db.query(`select to_jsonb(public.${name}(${list})) data`, values)).rows[0].data,
          error: null,
        }
      } catch (error) {
        return {data: null, error}
      }
    },
    from(table) {
      let filter
      const query = {
        select: () => query,
        eq: (key, value) => {
          filter = [key, value]
          return query
        },
        async maybeSingle() {
          const {rows} = await db.query(`select * from public.${table} where ${filter[0]}=$1`, [filter[1]])
          return {data: rows[0] ?? null, error: null}
        },
      }
      return query
    },
  }
  const handler = createDiceHandler({
    admin,
    die: sides => Math.ceil(sides / 2),
    loadContext: args => admin.rpc('load_dice_context_v1', args),
  })
  const post = async body => {
    const response = await handler(
      new Request('https://mesa.test', {
        method: 'POST',
        headers: {authorization: 'Bearer fixture'},
        body: JSON.stringify(body),
      })
    )
    const data = await response.json()
    assert.equal(response.status, 200, `${JSON.stringify(body)} ${JSON.stringify(data)}`)
    return data
  }
  const roll = (row, body) =>
    post({
      command_id: crypto.randomUUID(),
      campaign_character_id: row.id,
      campaign_id: CAMPAIGN,
      visibility: 'master',
      ...(row.kind === 'creature' ? {expected_revision: Number(row.revision)} : {}),
      ...body,
    })

  const loaded = []
  for (const name of ['Dante Vilar', 'Helena Prado', 'Irmã Benedita', 'Caio Menezes', 'Guardião do Portão'])
    loaded.push(await stored(name))
  const creature = (
    await db.query("select * from public.campaign_characters where kind='creature' and name=$1 order by created_at", [
      'Carniçal de Sangue',
    ])
  ).rows[0]

  const encounter = testId(500)
  const team = (n, rows) => ({
    id: testId(n),
    name: `Equipe ${n}`,
    color: '#cba177',
    participants: rows.map((row, index) => ({
      id: testId(n * 10 + index),
      campaign_character_id: row.id,
      visibility: 'master',
      instance_number: row.kind === 'creature' ? 1 : null,
    })),
  })
  await as(1)
  const teams = [
    team(
      501,
      loaded.map(item => item.row)
    ),
    team(502, [creature]),
  ]
  await db.query('select public.save_encounter_v2($1,$2,$3,$4,$5::jsonb)', [
    CAMPAIGN,
    encounter,
    null,
    'Importados',
    JSON.stringify(teams),
  ])
  const prepared = (await db.query('select public.read_encounter_v2($1,$2) data', [CAMPAIGN, encounter])).rows[0].data
  await db.exec('reset role')
  await post({type: 'encounter_start', encounter_id: encounter, expected_revision: prepared.encounter.revision})

  for (const {row, sheet, instances} of loaded) {
    const attacks = allAttacks(sheet, instances)
    assert.ok(attacks.length, row.name)
    for (const attack of attacks) {
      const kind = attack.kind ?? sheet.modules.attack_context_v1[attack.id]
      const skill_id = sheet.modules.attack_skill_v1?.[attack.id] ?? (kind === 'melee' ? 'luta' : 'pontaria')
      await roll(row, {type: 'attack', attack_id: attack.id, skill_id, include_damage: true})
    }
    await roll(row, {type: 'skill', skill_id: 'percepcao'})
  }
  const claws = creature.sheet_data.modules.creature_v1.attacks[0].id
  await roll(creature, {type: 'attack', attack_id: claws})
  const nun = loaded[2]
  for (const name of ['Decadência', 'Cinzas do Claustro']) {
    const instance = nun.instances.find(row => row.data.snapshot.name === name)
    const version = ritualVersions(ritualCatalogData(instance.data.snapshot), instance.data.snapshot)[0]
    assert.ok(version.dice.length, name)
    await roll(nun.row, {
      type: 'ritual',
      ritual_instance_id: instance.id,
      ritual_version: version.id,
      ritual_formula: version.dice[0].label,
    })
  }
})

test('Referência a ritual dentro da ficha acompanha o id criado pelo banco', async () => {
  await as(1)
  const text = file([
    {
      kind: 'npc_sheet',
      name: 'Predileto',
      class: 'ocultista',
      nex: 15,
      trail: 'Graduado',
      evolution: [
        {nex: 5, rituals: ['Decadência', 'Cicatrização', 'Luz']},
        {nex: 10, rituals: ['Embaralhar', 'Perturbação']},
        {nex: 15, power: 'Ritual Predileto', ritual: 'Luz', rituals: ['Eletrocussão']},
      ],
    },
  ])
  const result = parse(text)
  assert.deepEqual(result.entries[0].errors, [])
  await saveCampaignImport(client, CAMPAIGN, importablePlan(result))
  const {sheet, instances} = await stored('Predileto')
  const light = instances.find(row => row.data.snapshot.name === 'Luz')
  assert.ok(JSON.stringify(sheet.modules).includes(light.id))
})

test('10 e 17. NPC sem ficha com imagem alheia entra sem ela; falha no banco desfaz tudo', async () => {
  await as(1)
  const narrative = parse(file([{kind: 'npc', name: 'Zelador', description: 'a', portrait_asset_id: testId(77)}]))
  assert.equal((await saveCampaignImport(client, CAMPAIGN, importablePlan(narrative))).imagesIgnored, 1)

  const tables = ['creations', 'campaign_characters', 'content_instances', 'progression_events', 'narrative_npcs']
  const before = await Promise.all(tables.map(count))
  const plan = importablePlan(parse(example()))
  for (const broken of [
    {...plan, narratives: [{name: ''}]},
    {...plan, characters: plan.characters.map((row, index) => (index === 4 ? {...row, name: ''} : row))},
    {...plan, characters: [{...plan.characters[0], kind: 'player_character'}]},
  ])
    await assert.rejects(saveCampaignImport(client, CAMPAIGN, broken))
  const forged = structuredClone(plan)
  const knife = forged.characters[0].instances.find(row => row.data.snapshot.name === 'Faca de combate')
  knife.data.snapshot.mechanics.extensions.catalog_json = '{"id":"faca","dano":"90d90"}'
  await assert.rejects(saveCampaignImport(client, CAMPAIGN, forged), /diferente do catálogo/)
  assert.deepEqual(await Promise.all(tables.map(count)), before)

  for (const n of [2, 3]) {
    await as(n)
    await assert.rejects(saveCampaignImport(client, CAMPAIGN, plan), /Só o mestre/)
  }
  await db.exec('reset role; set role anon')
  await assert.rejects(saveCampaignImport(client, CAMPAIGN, plan), /permission denied/)
  await db.exec('reset role')
  assert.deepEqual(await Promise.all(tables.map(count)), before)
})
