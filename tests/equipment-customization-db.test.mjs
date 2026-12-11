import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {basicSkills, emptySheet} from '../src/domain/character-sheet.js'
import {officialItemSnapshot} from '../src/domain/rules/official-item.js'
import {createDiceHandler} from '../supabase/functions/dice-roll/handler.js'
import {applyEquipmentCommand} from '../supabase/functions/game-action/equipment.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const hash = 'a'.repeat(64)
async function migrate(db) {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
  create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',
  raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
  create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
  alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;
  grant select,insert,update,delete on storage.objects to authenticated,anon;create publication supabase_realtime;`)
  const directory = new URL('../supabase/migrations/', import.meta.url)
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(name, directory), 'utf8'))
}

test('PostgreSQL local protege referências, valida autorização e registra ações pagas atomicamente', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const rpc = async (name, args) => {
    const parameters = Object.keys(args)
      .map((key, index) => (Array.isArray(args) ? '' : key + ' => ') + '$' + (index + 1))
      .join(',')
    return (await one(`select to_jsonb(public.${name}(${parameters})) as value`, Object.values(args))).value
  }
  const claim = async n => {
    await db.exec('reset role;set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(n)])
  }
  try {
    await migrate(db)
    for (const [n, role] of [
      [1, 'player'],
      [2, 'player'],
      [3, 'master'],
    ]) {
      await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `equip${n}@example.test`])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `equip.${n}`, role]
      )
    }
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.identity.rank = 'Agente de elite'
    sheet.skills = basicSkills()
    sheet.attributes.agility = {base: 2, modifiers: []}
    sheet.resources.pv = {current: 10, max: 30}
    sheet.resources.pe = {current: 12, max: 12}
    sheet.resources.sanidade = {current: 10, max: 10}
    await db.query("insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Agente',$3)", [
      id(10),
      id(1),
      sheet,
    ])
    await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Mesa')", [id(20), id(3)])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2)', [id(20), id(1)])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,link_state,kind,name,sheet_data) values($1,$2,$3,$4,'live','player_character','Agente','{}')",
      [id(21), id(20), id(1), id(10)]
    )
    const item = async (idNumber, catalogId) => {
      const catalog = await one('select id,name,section,data from public.official_items where id=$1', [catalogId])
      const data = {
        schema_version: 1,
        snapshot: officialItemSnapshot(catalog, sheet.rules),
        state: {},
        equipped: true,
        quantity: 1,
        modifications: [],
        curses: [],
        adjustments: [],
        notes: '',
      }
      return one('insert into public.content_instances(id,character_id,data) values($1,$2,$3) returning *', [
        id(idNumber),
        id(10),
        data,
      ])
    }
    const pistol = await item(11, 'pistola'),
      armor = await item(12, 'protecao_leve'),
      second = await item(13, 'pistola'),
      accessory = await item(14, 'vestimenta')
    await claim(1)
    await assert.rejects(
      db.query(
        "update public.content_instances set data=jsonb_set(data,'{state,equipment_customization_v1}','\"{}\"') where id=$1",
        [pistol.id]
      ),
      /serviço de personalização/
    )
    await assert.rejects(rpc('equipment_edit_context', [id(1), id(10), null, null]), /permission denied/i)
    await assert.rejects(
      db.query(
        "update public.content_instances set data=jsonb_set(data,'{state,equipment_active_v1}','\"{}\"') where id=$1",
        [pistol.id]
      ),
      /serviço de personalização/
    )
    const forged = structuredClone(pistol.data)
    forged.snapshot.mechanics.extensions.catalog_json = JSON.stringify({
      ...JSON.parse(forged.snapshot.mechanics.extensions.catalog_json),
      categoria: '0',
    })
    await assert.rejects(
      db.query('insert into public.content_instances(character_id,data) values($1,$2)', [id(10), forged]),
      /Snapshot oficial/
    )
    await db.exec('reset role;set role service_role')
    const context = () => rpc('equipment_edit_context', [id(1), id(10), null, null])
    const state = () =>
      one("select revision,sheet_data->'resources' as resources from public.characters where id=$1", [id(10)])
    assert.equal(await rpc('equipment_edit_context', [id(2), id(10), null, null]), null)
    assert.equal((await rpc('equipment_edit_context', [id(3), id(10), null, id(20)])).master, true)
    assert.equal((await context()).master, false)
    assert.equal((await context()).instances.length, 4)
    const callAdmin = {
      auth: {getUser: async () => ({data: {user: {id: id(1)}}})},
      from: table => {
        const filters = {}
        return {
          select(fields) {
            assert.equal(fields, 'request_hash')
            return this
          },
          eq(field, value) {
            filters[field] = value
            return this
          },
          async maybeSingle() {
            assert.equal(table, 'game_actions')
            return {
              data: await one('select request_hash from public.game_actions where actor_id=$1 and command_id=$2', [
                filters.actor_id,
                filters.command_id,
              ]),
            }
          },
        }
      },
      async rpc(name, params) {
        try {
          return {data: await rpc(name, params)}
        } catch (error) {
          return {error}
        }
      },
    }
    const save = (row, upgrades, extra = {}) =>
      applyEquipmentCommand(callAdmin, id(1), {
        type: 'equipment_save',
        character_id: id(10),
        instance_id: row.id,
        revision: row.revision,
        configuration: {upgrades, ...extra},
      })
    const energetic = [{id: 'curse-weapon-energetica'}]
    assert.equal((await save(pistol, [{id: 'curse-weapon-energetica', attackBonus: 999}])).status, 422)
    assert.equal((await save(pistol, energetic)).status, 200)
    assert.equal((await save(pistol, energetic)).status, 200)
    assert.equal((await save(pistol, [{id: 'modification-weapon-certeira'}])).status, 409)
    assert.equal((await save(armor, [{id: 'curse-armor-regenerativa'}])).status, 200)
    assert.equal(
      (await context()).instances.find(row => row.id === second.id).data.state.equipment_customization_v1,
      undefined
    )

    const callDice = createDiceHandler({
      admin: callAdmin,
      die: sides => (sides === 20 ? 10 : 3),
      loadContext: async params => ({data: await rpc('load_dice_context_v1', Object.values(params))}),
    })
    const action = 'curse-weapon-energetica:energy_attack'
    const attack = (command, instance = pistol.id, extra = {}) =>
      callDice(
        new Request('https://mesa.test', {
          method: 'POST',
          headers: {authorization: 'Bearer fixture'},
          body: JSON.stringify({
            command_id: command,
            type: 'attack',
            character_id: id(10),
            visibility: 'personal',
            attack_id: 'weapon:' + instance,
            skill_id: 'pontaria',
            include_damage: true,
            equipment_action: action,
            ...extra,
          }),
        })
      )
    assert.equal((await attack(id(30), second.id)).status, 422)
    const first = await attack(id(31))
    assert.equal(first.status, 200, await first.clone().text())
    const paid = await first.json()
    assert.equal(paid.result.bonus, 5)
    assert.equal(paid.result.details.damageRoll.details.damageType, 'energia')
    assert.equal(paid.result.details.damageRoll.details.ignoreDamageResistance, true)
    assert.equal((await state()).resources.pe.current, 10)
    assert.equal((await (await attack(id(31))).json()).id, paid.id)
    assert.equal((await state()).resources.pe.current, 10)
    const regular = await attack(id(32), pistol.id, {equipment_action: undefined})
    assert.equal(regular.status, 200, await regular.clone().text())
    assert.equal((await regular.json()).result.bonus, 0)

    const heal = {
      type: 'equipment_action',
      character_id: id(10),
      instance_id: armor.id,
      action: 'curse-armor-regenerativa:heal',
      command_id: id(40),
    }
    const apply = (body, actor = id(1)) => applyEquipmentCommand(callAdmin, actor, body, {die: () => 7})
    assert.equal((await apply(heal, id(2))).status, 403)
    const healed = await apply(heal)
    assert.equal(healed.status, 200, JSON.stringify(healed))
    assert.equal(healed.data.rolled, 7)
    assert.equal((await apply(heal)).data.pv.id, healed.data.pv.id)
    assert.deepEqual([(await state()).resources.pe.current, (await state()).resources.pv.current], [9, 17])
    assert.equal((await state()).resources.sanidade.current, 10)
    const rev = (await state()).revision
    // PE insuficiente já não trava (vai a 0; ver free-sheet-editing-db); revisão velha continua travando.
    await assert.rejects(
      rpc('record_equipment_resources', [
        id(1),
        id(41),
        hash,
        id(10),
        null,
        rev - 1,
        10,
        12,
        null,
        null,
        'Revisão antiga',
      ]),
      /ficha alterada/
    )
    assert.equal((await state()).resources.pe.current, 9)
    await assert.rejects(
      rpc('record_equipment_resources', [id(1), id(42), hash, id(10), null, rev, 1, 12, 5, null, 'PV inválido']),
      /Missing resource/
    )
    assert.equal((await state()).resources.pe.current, 9)
    const activation = await save(accessory, [{id: 'curse-accessory-esforco-adicional', day: true}])
    assert.equal(activation.status, 200, JSON.stringify(activation))
    await claim(1)
    const publicTeam = () => one('select pe_current,pe_max from public.tabletop_team_status where link_id=$1', [id(21)])
    assert.equal(Number((await publicTeam()).pe_max), 17)
    assert.equal(Number((await publicTeam()).pe_current), 9)
    await db.query("update public.content_instances set data=jsonb_set(data,'{equipped}','false') where id=$1", [
      accessory.id,
    ])
    assert.equal(Number((await publicTeam()).pe_max), 12)
    await db.query("update public.content_instances set data=jsonb_set(data,'{equipped}','true') where id=$1", [
      accessory.id,
    ])
    assert.equal(Number((await publicTeam()).pe_max), 17)
    await assert.rejects(
      db.query("update public.content_instances set data=jsonb_set(data,'{quantity}','2') where id=$1", [accessory.id]),
      /outra instância/
    )
    await db.exec('reset role;set role service_role')
    const updatedArmor = (await context()).instances.find(row => row.id === armor.id)
    assert.equal((await save(updatedArmor, [{id: 'curse-armor-voltaica'}])).status, 200)
    const voltaica = {...heal, action: 'curse-armor-voltaica:adjacent_damage', command_id: id(44)}
    const active = await apply(voltaica)
    assert.equal(active.status, 200, JSON.stringify(active))
    assert.equal(active.data.active, true)
    assert.equal((await apply(voltaica)).data.active, true)
    assert.equal((await state()).resources.pe.current, 7)
    assert.equal((await apply({...voltaica, command_id: id(45)})).status, 409)
    assert.equal((await state()).resources.pe.current, 7)
    assert.equal((await apply({...voltaica, action: voltaica.action + ':end', command_id: id(46)})).data.active, false)
    assert.equal((await state()).resources.pe.current, 7)
    const loaded = (await context()).instances.find(row => row.id === pistol.id)
    assert.equal(JSON.parse(loaded.data.state.equipment_customization_v1).upgrades[0].id, energetic[0].id)
    assert.deepEqual(loaded.data.snapshot, pistol.data.snapshot)
    assert.equal((await save(loaded, [{id: 'curse-weapon-antielemento', targetElement: 'sangue'}])).status, 200)
    const anti = (command, element, defense) =>
      attack(id(command), pistol.id, {
        equipment_action: 'curse-weapon-antielemento:conditional_damage:attack_matching_element_hit',
        target_element: element,
        target_defense: defense,
      })
    assert.equal((await anti(50, 'morte', 9)).status, 422)
    const miss = await (await anti(51, 'sangue', 30)).json()
    assert.equal(miss.result.details.damageRoll.dice.length, 1)
    const hit = await (await anti(52, 'sangue', 9)).json()
    assert.equal(hit.result.details.damageRoll.dice.filter(die => die.sides === 8).length, 4)
    const hiddenDefense = await (await anti(53, 'sangue')).json()
    assert.equal(hiddenDefense.result.details.confirmedHitAuxiliary, '4d8')
    assert.equal((await state()).resources.pe.current, 1)
  } finally {
    await db.close()
  }
})
