import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {emptySheet} from '../src/domain/character-sheet.js'
import {blankCreation} from '../src/domain/creations.js'

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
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
]

test('Central do Mestre: migração local, isolamento, sessões e revelação direcionada', async () => {
  const db = new PGlite()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const user = async n =>
    db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
   create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',encrypted_password text default 'fixture');
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
   create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
   alter table storage.objects enable row level security; grant usage on schema storage to authenticated,anon;
   grant select,insert,update,delete on storage.objects to authenticated,anon;`)
    for (const name of migrations)
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'))
    for (const [n, role] of [
      [1, 'master'],
      [2, 'player'],
      [3, 'master'],
      [4, 'player'],
      [5, 'player'],
    ]) {
      await db.query('insert into auth.users(id,email,raw_app_meta_data) values($1,$2,$3)', [
        id(n),
        `fixture${n}@example.test`,
        {mesa_username: `fixture.${n}`},
      ])
      await db.query(
        'insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password) values($1,$2,$2,$3,true,false)',
        [id(n), `fixture.${n}`, role]
      )
    }
    await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$5,$6)', [
      id(20),
      id(1),
      'Mesa A',
      id(21),
      id(3),
      'Mesa B',
    ])
    await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($3,$4),($5,$6)', [
      id(20),
      id(2),
      id(20),
      id(4),
      id(21),
      id(5),
    ])
    const sheet = emptySheet()
    sheet.identity.nex = 5
    sheet.resources.pv = {current: 40, max: 30}
    sheet.modules.resource_pv = {mode: 'manual', manual_base: 30}
    await db.query('insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,$3,$4)', [
      id(10),
      id(2),
      'Original',
      sheet,
    ])
    await db.query(
      "insert into public.campaign_characters(id,campaign_id,owner_id,source_character_id,kind,name,sheet_data) values($1,$2,$3,$4,'player_character',$5,$6)",
      [id(30), id(20), id(2), id(10), 'Cópia', sheet]
    )
    await db.exec('set role service_role')
    const actionArgs = (command, delta, revision) => [
      id(1),
      id(command),
      'a'.repeat(64),
      null,
      id(30),
      'pv',
      delta,
      30,
      'Auditoria',
      revision,
    ]
    assert.equal(
      (
        await one(
          'select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value',
          actionArgs(101, -5, 1)
        )
      ).value,
      '35'
    )
    assert.equal(
      (
        await one(
          'select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value',
          actionArgs(102, -5, 2)
        )
      ).value,
      '30'
    )
    assert.equal(
      (
        await one(
          'select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value',
          actionArgs(103, 5, 3)
        )
      ).value,
      '30'
    )
    assert.equal(
      (
        await one(
          'select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value',
          actionArgs(101, -5, 1)
        )
      ).value,
      '35'
    )
    const history = await one(
      'select before_value,delta,after_value,resulting_revision from public.game_actions where actor_id=$1 and command_id=$2',
      [id(1), id(101)]
    )
    assert.deepEqual(
      [
        Number(history.before_value),
        Number(history.delta),
        Number(history.after_value),
        Number(history.resulting_revision),
      ],
      [40, -5, 35, 2]
    )
    assert.equal(
      (
        await one('select count(*)::int n from public.game_actions where actor_id=$1 and command_id=$2', [
          id(1),
          id(101),
        ])
      ).n,
      1
    )
    await assert.rejects(
      db.query('select public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
        ...actionArgs(101, -5, 1).slice(0, 2),
        'b'.repeat(64),
        ...actionArgs(101, -5, 1).slice(3),
      ]),
      /Command reused/
    )
    await assert.rejects(
      db.query('select public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
        id(5),
        ...actionArgs(104, -5, 4).slice(1),
      ]),
      /Unauthorized resource target/
    )
    assert.equal(
      (await one("select sheet_data #>> '{resources,pv,current}' value from public.characters where id=$1", [id(10)]))
        .value,
      '40'
    )
    const item = blankCreation('item')
    item.name = 'Inventário de teste'
    await user(1)
    await db.query('insert into public.content_instances(campaign_character_id,data) values($1,$2)', [
      id(30),
      {
        schema_version: 1,
        snapshot: item,
        quantity: 1,
        equipped: false,
        state: {},
        modifications: [],
        curses: [],
        adjustments: [],
        notes: '',
      },
    ])
    assert.equal(
      Number((await one('select revision from public.campaign_characters where id=$1', [id(30)])).revision),
      5
    )
    await db.exec('reset role; set role service_role')
    await assert.rejects(
      db.query('select public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', actionArgs(105, -5, 4)),
      /Sheet revision changed/
    )
    assert.equal(
      (
        await one(
          'select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value',
          actionArgs(105, -5, 5)
        )
      ).value,
      '25'
    )
    assert.equal(
      (
        await one('select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value', [
          id(2),
          id(106),
          'c'.repeat(64),
          id(10),
          null,
          'pv',
          -5,
          30,
          'Pessoal',
          1,
        ])
      ).value,
      '35'
    )
    assert.equal(
      (
        await one("select sheet_data #>> '{resources,pv,current}' value from public.campaign_characters where id=$1", [
          id(30),
        ])
      ).value,
      '25'
    )
    assert.equal(
      (
        await one('select (public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)).after_value as value', [
          id(2),
          id(107),
          'd'.repeat(64),
          null,
          id(30),
          'pv',
          -5,
          30,
          'Campanha',
          6,
        ])
      ).value,
      '20'
    )
    assert.equal(
      (await one("select sheet_data #>> '{resources,pv,current}' value from public.characters where id=$1", [id(10)]))
        .value,
      '35'
    )
    await user(2)
    await assert.rejects(
      db.query('select public.record_resource_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', actionArgs(104, -5, 4)),
      /permission denied/
    )
    await user(1)
    const session = await one('select (public.create_campaign_session($1,$2,$3,$4,$5,$6,$7)).*', [
      id(20),
      'Primeira sessão',
      null,
      'Resumo compartilhável',
      false,
      'Plano oculto',
      id(69),
    ])
    assert.equal(
      (
        await one('select (public.create_campaign_session($1,$2,$3,$4,$5,$6,$7)).id as id', [
          id(20),
          'Primeira sessão',
          null,
          'Resumo compartilhável',
          false,
          'Plano oculto',
          id(69),
        ])
      ).id,
      session.id
    )
    await assert.rejects(
      db.query('select public.create_campaign_session($1,$2,$3,$4,$5,$6,$7)', [
        id(20),
        'Outro título',
        null,
        'Resumo compartilhável',
        false,
        'Plano oculto',
        id(69),
      ]),
      /Command reused/
    )
    assert.equal(
      (await one('select notes from public.entity_secrets where session_id=$1', [session.id])).notes,
      'Plano oculto'
    )
    const clue = await one(
      'insert into public.campaign_clues(campaign_id,session_id,title,description) values($1,$2,$3,$4) returning id',
      [id(20), session.id, 'Pista A', 'Conteúdo revelável']
    )
    await db.query('insert into public.entity_secrets(clue_id,notes) values($1,$2)', [clue.id, 'Fraqueza secreta'])
    await user(2)
    assert.equal((await one('select count(*)::int n from public.campaign_sessions')).n, 0)
    assert.equal((await one('select count(*)::int n from public.campaign_clues')).n, 0)
    assert.equal((await one('select count(*)::int n from public.entity_secrets')).n, 0)
    await assert.rejects(
      db.query('select public.reveal_campaign_clue($1,$2,$3)', [clue.id, null, id(70)]),
      /Pista indisponível/
    )
    await user(3)
    assert.equal((await one('select count(*)::int n from public.entity_secrets')).n, 0)
    await user(1)
    const revealed = await one('select (public.reveal_campaign_clue($1,$2,$3)).id as id', [clue.id, id(2), id(71)])
    assert.equal(
      (await one('select (public.reveal_campaign_clue($1,$2,$3)).id as id', [clue.id, id(2), id(71)])).id,
      revealed.id
    )
    await user(4)
    assert.equal((await one('select count(*)::int n from public.clue_revelations')).n, 0)
    await user(2)
    assert.equal((await one('select count(*)::int n from public.clue_revelations')).n, 1)
    assert.equal((await one('select count(*)::int n from public.entity_secrets')).n, 0)
    await user(1)
    await db.query('update public.campaign_sessions set shared=true,shared_summary=$1 where id=$2', [
      'A pista foi encontrada',
      session.id,
    ])
    await db.query('select public.set_campaign_session_status($1,$2,$3,$4)', [session.id, 'active', 2, id(72)])
    await db.query('select public.set_campaign_session_status($1,$2,$3,$4)', [session.id, 'completed', 3, id(73)])
    await user(2)
    assert.equal((await one('select count(*)::int n from public.campaign_sessions')).n, 1)
    const sharedSession = await one('select * from public.campaign_sessions where id=$1', [session.id])
    assert.equal(sharedSession.shared_summary, 'A pista foi encontrada')
    assert.equal('description' in sharedSession, false)
    assert.equal((await one('select count(*)::int n from public.entity_secrets')).n, 0)
    await user(1)
    const encounter = await one(
      "insert into public.campaign_encounters(campaign_id,title,visibility) values($1,$2,'campaign') returning id,revision",
      [id(20), 'Encontro local']
    )
    const combatant = await one(
      "insert into public.encounter_participants(encounter_id,campaign_character_id,display_name,kind,visibility) values($1,$2,$3,'player_character','campaign') returning id,revision",
      [encounter.id, id(30), 'Cópia']
    )
    const hidden = await one(
      "insert into public.encounter_participants(encounter_id,display_name,kind) values($1,$2,'temporary') returning id,revision",
      [encounter.id, 'Criatura oculta']
    )
    await db.exec('reset role; set role service_role')
    const roll = await one(
      "insert into public.dice_rolls(actor_id,command_id,request_hash,campaign_character_id,campaign_id,visibility,action_type,name,result) values($1,$2,$3,$4,$5,'campaign','skill','Iniciativa',$6) returning id",
      [id(2), id(90), 'a'.repeat(64), id(30), id(20), {total: 12, details: {skill: 'iniciativa'}}]
    )
    await user(1)
    await db.query('select public.set_encounter_initiative($1,$2,$3,$4,$5)', [combatant.id, roll.id, null, 1, id(74)])
    assert.equal(
      (await one('select initiative_source from public.encounter_participants where id=$1', [combatant.id]))
        .initiative_source,
      'roll'
    )
    await db.query('select public.set_encounter_initiative($1,$2,$3,$4,$5)', [hidden.id, null, 8, 1, id(75)])
    await db.query('select public.set_encounter_order($1,$2,$3,$4)', [
      encounter.id,
      [combatant.id, hidden.id],
      1,
      id(76),
    ])
    const started = await one("select (public.command_encounter($1,'start',2,$2)).id as id", [encounter.id, id(77)])
    assert.equal(
      (await one("select (public.command_encounter($1,'start',2,$2)).id as id", [encounter.id, id(77)])).id,
      started.id
    )
    await db.query("select public.command_encounter($1,'next',3,$2)", [encounter.id, id(78)])
    await db.query("select public.command_encounter($1,'next',4,$2)", [encounter.id, id(79)])
    assert.deepEqual(
      await one('select status,round_number,turn_index from public.campaign_encounters where id=$1', [encounter.id]),
      {status: 'active', round_number: 2, turn_index: 0}
    )
    await user(2)
    assert.equal((await one('select count(*)::int n from public.campaign_encounters')).n, 1)
    assert.equal((await one('select count(*)::int n from public.encounter_participants')).n, 1)
    await assert.rejects(
      db.query("select public.command_encounter($1,'end',5,$2)", [encounter.id, id(80)]),
      /Encontro ou revisão alterados/
    )
    await user(3)
    assert.equal((await one('select count(*)::int n from public.campaign_encounters')).n, 0)
    await user(1)
    await db.query("select public.command_encounter($1,'end',5,$2)", [encounter.id, id(81)])
    assert.equal(
      (await one('select status from public.campaign_encounters where id=$1', [encounter.id])).status,
      'completed'
    )
    const image = await one(
      "insert into public.media_assets(campaign_id,slot,mime_type,byte_size,visibility) values($1,'image','image/webp',12,'private') returning id",
      [id(20)]
    )
    const imageClue = await one(
      'insert into public.campaign_clues(campaign_id,title,media_asset_id) values($1,$2,$3) returning id',
      [id(20), 'Pista ilustrada', image.id]
    )
    await user(2)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [image.id])).n, 0)
    await user(1)
    await db.query('select public.reveal_campaign_clue($1,$2,$3)', [imageClue.id, id(2), id(84)])
    await user(2)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [image.id])).n, 1)
    await user(4)
    assert.equal((await one('select count(*)::int n from public.media_assets where id=$1', [image.id])).n, 0)
    await user(1)
    await assert.rejects(db.query('delete from public.media_assets where id=$1', [image.id]), /foreign key constraint/)
    await assert.rejects(
      db.query('select public.set_encounter_initiative($1,$2,$3,$4,$5)', [combatant.id, null, 13, 1, id(74)]),
      /Command reused/
    )
    await assert.rejects(
      db.query('select public.set_encounter_order($1,$2,$3,$4)', [encounter.id, [hidden.id, combatant.id], 1, id(76)]),
      /Command reused/
    )
    assert.equal((await one('select count(*)::int n from public.list_campaign_participants($1)', [id(20)])).n, 2)
    const invite = await one(
      'insert into public.campaign_invites(campaign_id,created_by,recipient_id) values($1,$2,$3) returning invite_code',
      [id(20), id(1), id(5)]
    )
    await user(4)
    assert.equal(
      (await one('select count(*)::int n from public.preview_campaign_invite($1)', [invite.invite_code])).n,
      0
    )
    await user(5)
    assert.equal(
      (await one('select count(*)::int n from public.preview_campaign_invite($1)', [invite.invite_code])).n,
      1
    )
    await user(3)
    assert.equal(
      (await one('select count(*)::int n from public.search_invitable_accounts($1,$2)', [id(20), 'fi'])).n,
      0
    )
    assert.equal(
      (await db.query("update public.campaigns set name='Intrusão' where id=$1 returning id", [id(20)])).rows.length,
      0
    )
    await assert.rejects(
      db.query('select public.remove_campaign_member($1,$2,$3)', [id(20), id(2), id(82)]),
      /Sem permissão/
    )
    await user(1)
    const rev = (await one('select revision from public.campaigns where id=$1', [id(20)])).revision
    await db.query("update public.campaigns set status='archived' where id=$1 and revision=$2", [id(20), rev])
    await user(5)
    assert.equal(
      (await one('select count(*)::int n from public.preview_campaign_invite($1)', [invite.invite_code])).n,
      0
    )
    await user(1)
    await db.query("update public.campaigns set status='active' where id=$1", [id(20)])
    const model = blankCreation('creature')
    model.name = 'Criatura modelo'
    model.mechanics.resources.pv = {current: 35, max: 35}
    const creation = await one(
      "insert into public.creations(campaign_id,document,visibility) values($1,$2,'private') returning id,revision",
      [id(20), model]
    )
    const instanceA = await one(
      "insert into public.campaign_characters(campaign_id,kind,name,source_creation_id) values($1,'creature','Criatura A',$2) returning id,sheet_data,source_creation_revision",
      [id(20), creation.id]
    )
    const instanceB = await one(
      "insert into public.campaign_characters(campaign_id,kind,name,source_creation_id) values($1,'creature','Criatura B',$2) returning id,sheet_data",
      [id(20), creation.id]
    )
    assert.equal(instanceA.source_creation_revision, creation.revision)
    assert.equal(instanceA.sheet_data.resources.pv.current, 35)
    await db.query(
      "update public.campaign_characters set sheet_data=jsonb_set(sheet_data,'{resources,pv,current}','18') where id=$1",
      [instanceA.id]
    )
    assert.equal(
      (
        await one("select sheet_data #>> '{resources,pv,current}' value from public.campaign_characters where id=$1", [
          instanceB.id,
        ])
      ).value,
      '35'
    )
    assert.equal(
      (
        await one("select document #>> '{mechanics,resources,pv,current}' value from public.creations where id=$1", [
          creation.id,
        ])
      ).value,
      '35'
    )
    await assert.rejects(
      db.query(
        "insert into public.campaign_characters(campaign_id,kind,name,source_creation_id) values($1,'creature','Intrusão',$2)",
        [id(21), creation.id]
      ),
      /Invalid campaign creation/
    )
    const removed = await one('select (public.remove_campaign_member($1,$2,$3)).id as id', [id(20), id(2), id(83)])
    assert.equal(
      (await one('select (public.remove_campaign_member($1,$2,$3)).id as id', [id(20), id(2), id(83)])).id,
      removed.id
    )
    assert.equal((await one('select owner_id from public.campaign_characters where id=$1', [id(30)])).owner_id, null)
    await user(2)
    assert.equal((await one('select count(*)::int n from public.campaign_characters where id=$1', [id(30)])).n, 0)
    assert.equal((await one('select count(*)::int n from public.characters where id=$1', [id(10)])).n, 1)
  } finally {
    await db.close()
  }
})
