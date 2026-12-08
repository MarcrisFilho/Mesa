import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile, writeFile} from 'node:fs/promises'
import {createClient} from '@supabase/supabase-js'
import {captureLocalSql} from './lib/action-audit-sql.mjs'
import {createActionRecorder} from './lib/action-network-recorder.mjs'
import {fixtureId as id} from './lib/action-audit-fixture.mjs'
import {virtualTimeouts, withPhase3Loopback} from './lib/phase3-loopback.mjs'
import {createManagedAccountCheck, managedAccountFields} from '../src/lib/managed-account-check.js'
import {
  createSceneNoticeQueue,
  readActiveScene,
  requestSceneImageCleanup,
  saveTabletopRow,
  sceneImageWasReplaced,
  subscribeSceneChanges,
} from '../src/lib/tabletop-scene-sync.js'
import {applyTokenChange} from '../src/lib/tabletop-token-motion.js'

const reference = '1edb9c0'
const mode = process.argv[2]
if (process.argv.length > 3 || (mode && mode !== '--record')) throw new Error('Use sem argumentos ou passe --record.')
const beforeSource = execFileSync('git', ['show', reference + ':src/lib/tabletop-scene-sync.js'])
const beforeModule = await import('data:text/javascript;base64,' + beforeSource.toString('base64'))
const sum = (rows, field) => rows.reduce((total, row) => total + (row[field] ?? 0), 0)
const size = data => Buffer.byteLength(JSON.stringify(data))

// Replay the timer and prioritization from TabletopPage at the restoration point.
function beforeQueue({onFlush, clock}) {
  let timer,
    recover = false,
    verifyCampaign = false
  return {
    notify(source) {
      recover ||= ['online', 'focus', 'reconnect'].includes(source)
      verifyCampaign ||= source === 'campaign'
      clock.clearTimeout(timer)
      timer = clock.setTimeout(() => {
        const flags = {recover, verifyCampaign}
        recover = verifyCampaign = false
        onFlush(flags)
      }, 100)
    },
    close() {
      clock.clearTimeout(timer)
    },
  }
}

const sql = await captureLocalSql({
  phase3: async ({db, as, rpc, measure, samples, campaign, teams, first, second, token}) => {
    const sample = async (action, role, statement, args = [], extra = {}) =>
      (
        await measure(
          {id: action, scenario: 'PGlite / RLS', role, actor: role === 'mestre' ? 1 : 2, ...extra},
          statement,
          args
        )
      ).rows
    const read = (statement, args) => db.query(statement, args).then(result => result.rows)
    const scenesBefore = await read('select * from public.tabletop_scenes where campaign_id=$1 order by id', [campaign])
    const moveSql = 'select * from public.move_tabletop_token($1,$2,$3,$4,$5)'
    const moveArgs = [token, 0.4, 0.6, 1, id(501)]
    await sample('token-move', 'jogador', moveSql, moveArgs, {rpcName: 'move_tabletop_token'})
    await sample('token-move-retry', 'jogador', moveSql, moveArgs, {rpcName: 'move_tabletop_token'})
    for (let i = 0; i < 16; i++) {
      await db.query(
        'insert into public.tabletop_tokens(id,scene_id,campaign_character_id,display_name,x,y) values($1,$2,$3,$4,.2,.3)',
        [id(850 + i), second, i === 0 ? null : id(20 + i), 'Token ' + i]
      )
    }
    const [active] = await sample(
      'scene-activate',
      'mestre',
      'select * from public.activate_tabletop_scene($1,$2)',
      [second, scenesBefore.find(row => row.id === second).revision],
      {rpcName: 'activate_tabletop_scene'}
    )
    const [masterCampaign] = await sample('campaign-recovery', 'mestre', 'select * from public.campaigns where id=$1', [
      campaign,
    ])
    const [playerCampaign] = await sample(
      'campaign-recovery',
      'jogador',
      'select * from public.campaigns where id=$1',
      [campaign]
    )
    const masterScenes = await sample(
      'scene-list',
      'mestre',
      'select * from public.tabletop_scenes where campaign_id=$1 order by id',
      [campaign]
    )
    const playerScenes = await sample(
      'scene-active-read',
      'jogador',
      "select * from public.tabletop_scenes where campaign_id=$1 and status='active'",
      [campaign]
    )
    assert.equal(playerScenes.length, 1)
    assert.equal(playerScenes[0].id, second)
    assert.ok(masterScenes.some(row => row.id === first && row.status === 'prepared'))
    const selectTokens = 'select * from public.tabletop_tokens where scene_id=$1 order by id'
    const tokens = await sample('token-list', 'mestre', selectTokens, [second])
    assert.equal(tokens.length, 16)
    const playerTokens = await sample('token-list', 'jogador', selectTokens, [second])
    const [updatedToken] = await sample(
      'token-visual-save',
      'mestre',
      "update public.tabletop_tokens set visual_state='marked' where id=$1 and revision=$2 returning *",
      [tokens[0].id, tokens[0].revision]
    )
    const [renamedScene] = await sample(
      'scene-rename',
      'mestre',
      'update public.tabletop_scenes set name=$1 where id=$2 and revision=$3 returning *',
      ['Cena renomeada', active.id, active.revision],
      {rollback: true}
    )
    assert.equal(sceneImageWasReplaced(active, renamedScene), false)
    assert.equal(updatedToken.visual_state, 'marked')
    assert.equal(updatedToken.x, tokens[0].x)
    const baseAccounts = await read('select ' + managedAccountFields + ' from public.managed_accounts order by user_id')
    await sample(
      'idle-account',
      'jogador',
      'select ' + managedAccountFields + ' from public.managed_accounts where user_id=$1',
      [id(2)]
    )
    const empty = await sample('cleanup-empty', 'mestre', 'select * from public.pending_tabletop_images()', [], {
      rpcName: 'pending_tabletop_images',
    })
    assert.deepEqual(empty, [])
    const encounter = id(250)
    await as('authenticated', 1)
    await rpc('public.save_encounter_v2($1,$2,null,$3,$4::jsonb)', [
      campaign,
      encounter,
      'Fixture Fase 3',
      JSON.stringify(teams),
    ])
    await db.exec('reset role')
    await db.query("update public.campaign_encounters set status='waiting' where id=$1", [encounter])
    await db.query('update public.encounter_participants set initiative_total=24,turn_order=1 where id=$1', [id(305)])
    const encounterSql = 'select public.read_encounter_v2($1) as value'
    const [{value: masterCombat}] = await sample('combat-16', 'mestre', encounterSql, [campaign], {
      rpcName: 'read_encounter_v2',
    })
    const [{value: playerCombat}] = await sample('combat-16', 'jogador', encounterSql, [campaign], {
      rpcName: 'read_encounter_v2',
    })
    assert.equal(masterCombat.encounter.participants.length, 16)
    assert.ok(playerCombat.encounter.participants.length > 0)
    assert.ok(playerCombat.encounter.participants.every(row => !Object.hasOwn(row, 'initiative_total')))
    const publication = new Set(
      (
        await read(
          "select schemaname||'.'||tablename as name from pg_publication_tables where pubname='supabase_realtime'"
        )
      ).map(row => row.name)
    )
    for (const entry of samples)
      entry.publishedRowChanges = Object.entries(entry.tableDeltas)
        .filter(([table]) => publication.has(table))
        .reduce(
          (count, [, delta]) => count + (delta.n_tup_upd ?? 0) + (delta.n_tup_ins ?? 0) + (delta.n_tup_del ?? 0),
          0
        )
    const activation = samples.find(row => row.id === 'scene-activate')
    assert.equal(activation.publishedRowChanges, 3)
    const move = samples.find(row => row.id === 'token-move')
    const retry = samples.find(row => row.id === 'token-move-retry')
    assert.ok(move.publishedRowChanges > 0)
    assert.equal(retry.publishedRowChanges, 0)
    return {
      samples,
      campaign,
      first,
      second,
      masterCampaign,
      playerCampaign,
      scenesBefore,
      active,
      masterScenes,
      playerScenes,
      tokens,
      playerTokens,
      updatedToken,
      renamedScene,
      baseAccounts,
      masterCombat,
      playerCombat,
    }
  },
})

const recorder = createActionRecorder({
  tables: ['campaigns', 'tabletop_scenes', 'tabletop_tokens', 'managed_accounts'],
  rpcs: ['pending_tabletop_images', 'finish_tabletop_image_cleanup', 'read_encounter_v2'],
})
const populations = [
  ['1 mestre', ['mestre']],
  ['1 jogador', ['jogador']],
  ['6 contas', ['mestre', ...Array(5).fill('jogador')]],
  ['2 abas do mestre', ['mestre', 'mestre']],
]
const previousNotice = (table, newRow) => ({
  schema: 'public',
  table,
  eventType: 'UPDATE',
  new: newRow,
  old: {id: newRow.id},
})
const campaignNotice = previousNotice('campaigns', sql.masterCampaign)
const activeNotice = previousNotice('tabletop_scenes', sql.active)
const preparedNotice = previousNotice(
  'tabletop_scenes',
  sql.masterScenes.find(row => row.id === sql.first)
)
const tokenNotice = previousNotice('tabletop_tokens', sql.updatedToken)
const summary = (action, {events, ...meta}) => {
  const requests = events.filter(event => event.kind === 'request')
  const responseBytes = sum(requests, 'outputBytes'),
    inputBytes = sum(requests, 'inputBytes')
  return {
    ...meta,
    action,
    http: requests.length,
    get: requests.filter(row => row.method === 'GET').length,
    patch: requests.filter(row => row.method === 'PATCH').length,
    post: requests.filter(row => row.method === 'POST').length,
    delete: requests.filter(row => row.method === 'DELETE').length,
    rest: requests.filter(row => row.service === 'rest').length,
    rpc: requests.filter(row => row.service === 'rpc').length,
    auth: requests.filter(row => row.service === 'auth').length,
    storage: requests.filter(row => row.service === 'storage').length,
    repeatedReads: requests.filter(row => row.repeatedRead).length,
    responseBytes,
    inputBytes,
    httpJsonBytes:
      sum(
        requests.filter(row => row.json),
        'outputBytes'
      ) + sum(requests, 'inputJsonBytes'),
    joins: events.filter(row => row.kind === 'join').length,
    leaves: events.filter(row => row.kind === 'leave').length,
    reconnects: events.filter(row => row.kind === 'rejoin').length,
  }
}

const measured = await withPhase3Loopback(async loopback => {
  const rows = []
  for (const before of [true, false]) {
    const version = before ? 'antes' : 'depois'
    for (const [population, roles] of populations) {
      const actions = [
        'scene-delayed',
        'scene-same-batch',
        'scene-recovery',
        'token-visual',
        'cleanup-empty',
        'cleanup-pending',
        'cleanup-metadata',
        'combat-16',
        'idle-probe',
      ]
      for (const action of actions) {
        if (population === '1 jogador' && action.startsWith('cleanup')) continue
        if (population === '2 abas do mestre' && !['cleanup-empty', 'scene-delayed', 'idle-probe'].includes(action))
          continue
        const clock = virtualTimeouts()
        let appReads = 0,
          updates = 0,
          wireBytes = 0,
          emitted = 0
        const files = ['fixture/synthetic.webp']
        const sessions = []
        function emitTo(session, event) {
          const relevant = session.activeChannel
          if (!relevant) return
          const handlers = relevant.registrations.filter(
            item => item.table === event.table && (item.event === '*' || item.event === event.eventType)
          )
          if (!handlers.length) return
          session.realtimeReceived++
          session.realtimeJsonBytes += size(event)
          for (const {handler} of handlers) handler(event)
        }
        try {
          for (const [index, role] of roles.entries()) {
            const actor =
              population === '2 abas do mestre' ? 1 : role === 'mestre' ? 1 : population === '1 jogador' ? 2 : index + 1
            const master = role === 'mestre'
            const session = {
              actor,
              role,
              master,
              scenes: master ? sql.scenesBefore : sql.scenesBefore.filter(row => row.status === 'active'),
              pending: [],
              tokens: master ? sql.tokens : sql.playerTokens,
              queue: null,
              reads: 0,
              updates: 0,
              realtimeReceived: 0,
              realtimeJsonBytes: 0,
              files: action === 'cleanup-pending' ? [...files] : [],
            }
            const sub = await loopback.connect({
              receive: event => emitTo(session, event),
              async respond(method, path, body, headers) {
                const [layer, , table, name] = path.pathname.slice(1).split('/')
                const singular = headers.accept?.includes('object+json')
                if (layer === 'auth') throw new Error('O caso não agenda refresh Auth.')
                if (layer === 'storage' && method === 'DELETE') {
                  session.files = []
                  return files.map(file => ({name: file}))
                }
                if (table === 'rpc') {
                  if (name === 'pending_tabletop_images') {
                    const snapshot = session.files.map(object_path => ({object_path}))
                    // Ensure both equivalent triggers can see the same pre-cleanup queue.
                    await new Promise(resolve => setTimeout(resolve, 12))
                    return snapshot
                  }
                  if (name === 'finish_tabletop_image_cleanup') {
                    assert.deepEqual(body.p_paths, files)
                    return null
                  }
                  if (name === 'read_encounter_v2') return master ? sql.masterCombat : sql.playerCombat
                }
                if (table === 'managed_accounts') {
                  const value = sql.baseAccounts.find(row => row.user_id === id(actor))
                  return singular ? value : [value]
                }
                if (table === 'campaigns')
                  return singular
                    ? master
                      ? sql.masterCampaign
                      : sql.playerCampaign
                    : [master ? sql.masterCampaign : sql.playerCampaign]
                if (table === 'tabletop_scenes' && method === 'PATCH') {
                  assert.equal(body.name, sql.renamedScene.name)
                  assert.equal(path.searchParams.get('revision'), 'eq.' + sql.active.revision)
                  return singular ? sql.renamedScene : [sql.renamedScene]
                }
                if (table === 'tabletop_scenes')
                  return singular ? sql.active : master ? sql.masterScenes : sql.playerScenes
                if (table === 'tabletop_tokens' && method === 'PATCH') {
                  assert.equal(body.visual_state, sql.updatedToken.visual_state)
                  assert.equal(path.searchParams.get('revision'), 'eq.' + sql.tokens[0].revision)
                  assert.ok(master)
                  return singular ? sql.updatedToken : [sql.updatedToken]
                }
                if (table === 'tabletop_tokens')
                  return session.tokens.map(row => (row.id === sql.updatedToken.id ? sql.updatedToken : row))
                throw new Error('Rota de bancada desconhecida: ' + path.pathname)
              },
            })
            session.socket = sub
            const fetcher = recorder.observeFetch(fetch, 'client:' + sub.key, loopback.origin)
            const client = createClient(loopback.origin, 'local-phase3-fixture', {
              auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
              global: {fetch: fetcher, headers: {'x-mesa-fixture': sub.key}},
            })
            session.client = client
            client.channel = _name => {
              assert.equal(session.activeChannel, undefined)
              const registrations = []
              const channel = {
                registrations,
                on(_kind, filter, handler) {
                  registrations.push({...filter, handler})
                  return channel
                },
                subscribe(status) {
                  session.activeChannel = channel
                  channel.status = status
                  recorder.realtime('join', 'phase3')
                  return channel
                },
              }
              return channel
            }
            client.removeChannel = async channel => {
              assert.equal(channel, session.activeChannel)
              session.activeChannel = undefined
              recorder.realtime('leave', 'phase3')
            }
            sessions.push(session)
          }
          const checked = await recorder.measure({version, population}, async () => {
            const get = async query => {
              const {data, error} = await query
              if (error) throw error
              return data
            }
            async function broadcast(event, predicate = () => true) {
              emitted++
              for (const session of sessions.filter(predicate)) wireBytes += (await session.socket.send(event)).wsBytes
            }
            async function flush(delay = 100) {
              clock.advance(delay)
              await Promise.all(sessions.flatMap(session => session.pending.splice(0)))
            }
            if (action.startsWith('scene-')) {
              for (const session of sessions) {
                const {client, master} = session
                function onFlush({recover, verifyCampaign}) {
                  session.pending.push(
                    (async () => {
                      session.reads++
                      if (recover || (master && verifyCampaign))
                        await get(client.from('campaigns').select('*').eq('id', sql.campaign).single())
                      const prior = session.scenes.find(row => row.status === 'active')
                      const visible = master
                        ? await get(
                            client
                              .from('tabletop_scenes')
                              .select('*')
                              .eq('campaign_id', sql.campaign)
                              .order('sort_order')
                          )
                        : [await readActiveScene(client, sql.campaign)].filter(Boolean)
                      session.scenes = visible
                      const next = visible.find(row => row.status === 'active')
                      if (next?.id !== prior?.id || next?.revision !== prior?.revision) session.updates++
                      if (recover || next?.id !== prior?.id)
                        session.tokens = await get(client.from('tabletop_tokens').select('*').eq('scene_id', next.id))
                    })()
                  )
                }
                session.queue = (before ? beforeQueue : createSceneNoticeQueue)({
                  campaignId: sql.campaign,
                  getScenes: () => session.scenes,
                  onFlush,
                  clock,
                })
                session.stop = (before ? beforeModule.subscribeSceneChanges : subscribeSceneChanges)(client, {
                  campaignId: sql.campaign,
                  userId: id(session.actor),
                  master,
                  onChange: session.queue.notify,
                  onStatus: () => {},
                })
                session.activeChannel.status('SUBSCRIBED')
              }
              if (action === 'scene-recovery') {
                for (const session of sessions) {
                  session.scenes = session.master ? sql.masterScenes : sql.playerScenes
                  session.queue.notify('focus')
                  session.queue.notify('online')
                  recorder.realtime('rejoin', 'phase3')
                  session.queue.notify('reconnect')
                }
              } else {
                await broadcast(campaignNotice)
                if (action === 'scene-delayed') await flush()
                await broadcast(preparedNotice, session => session.master)
                await broadcast(activeNotice)
              }
              await flush()
              for (const session of sessions) {
                assert.equal(session.scenes.find(row => row.status === 'active').id, sql.second)
                appReads += session.reads
                updates += session.updates
                session.queue.close()
                await session.stop()
              }
            } else if (action === 'token-visual') {
              const masterSession = sessions.find(session => session.master)
              for (const session of sessions) {
                session.activeChannel = session.client
                  .channel('tokens')
                  .on('postgres_changes', {table: 'tabletop_tokens', event: 'UPDATE'}, event => {
                    const next = applyTokenChange(session.tokens, event.new.id, event.new)
                    if (next !== session.tokens) session.updates++
                    session.tokens = next
                  })
                  .subscribe(() => {})
              }
              if (masterSession) {
                const {client} = masterSession
                const saved = await saveTabletopRow(client, 'tabletop_tokens', sql.tokens[0], {
                  visual_state: sql.updatedToken.visual_state,
                })
                if (before)
                  masterSession.tokens = await get(
                    client.from('tabletop_tokens').select('*').eq('scene_id', sql.second)
                  )
                else masterSession.tokens = applyTokenChange(masterSession.tokens, saved.id, saved)
                masterSession.updates++
              }
              await broadcast(tokenNotice)
              for (const session of sessions) {
                assert.equal(session.tokens[0].visual_state, sql.updatedToken.visual_state)
                assert.equal(session.tokens[0].revision, sql.updatedToken.revision)
                updates += session.updates
                await session.client.removeChannel(session.activeChannel)
              }
            } else if (action.startsWith('cleanup')) {
              await Promise.all(
                sessions
                  .filter(session => session.master)
                  .map(async session => {
                    const scope = 'fixture-account-' + session.actor
                    const run = () =>
                      before
                        ? beforeModule.cleanupSceneImages(session.client)
                        : requestSceneImageCleanup(session.client, scope, {isCurrent: () => true})
                    if (action === 'cleanup-metadata') {
                      const updated = await saveTabletopRow(session.client, 'tabletop_scenes', sql.active, {
                        name: sql.renamedScene.name,
                      })
                      if (before || sceneImageWasReplaced(sql.active, updated)) await run()
                    } else await Promise.all([run(), run()])
                    assert.deepEqual(session.files, [])
                  })
              )
            } else if (action === 'combat-16') {
              await Promise.all(
                sessions.map(async ({client, master}) => {
                  const data = await get(client.rpc('read_encounter_v2', {p_campaign: sql.campaign}))
                  assert.equal(
                    data.encounter.participants.length,
                    master ? 16 : sql.playerCombat.encounter.participants.length
                  )
                })
              )
            } else if (action === 'idle-probe') {
              await Promise.all(
                sessions.map(async ({client, actor}) => {
                  let checks = 0
                  const service = createManagedAccountCheck(client, (_id, row) => {
                    assert.equal(row.user_id, id(actor))
                    checks++
                  })
                  service.setSession({user: {id: id(actor)}, access_token: 'phase3-fixture'})
                  await service.verify()
                  assert.equal(checks, 1)
                })
              )
            }
          })
          rows.push({
            ...summary(action, checked),
            contexts: sessions.length,
            emitted,
            realtimeWireBytes: wireBytes,
            appReads,
            updates,
            realtimeReceived: sum(sessions, 'realtimeReceived'),
            realtimeJsonBytes: sum(sessions, 'realtimeJsonBytes'),
          })
        } finally {
          for (const {socket} of sessions) socket.close()
        }
      }
    }
  }
  return rows
})

const labels = {
  'scene-delayed': [
    'Tabletop',
    'Ativar cena, avisos separados após a primeira leitura',
    'src/lib/tabletop-scene-sync.js',
    'Ação',
  ],
  'scene-same-batch': ['Tabletop', 'Ativar cena, avisos no mesmo lote', 'src/lib/tabletop-scene-sync.js', 'Ação'],
  'scene-recovery': [
    'Tabletop',
    'Foco, online e reinscrição no mesmo lote',
    'src/pages/TabletopPage.jsx',
    'Recuperação',
  ],
  'token-visual': ['Tabletop', 'Atualizar estado visual de um token entre 16', 'src/pages/TabletopPage.jsx', 'Ação'],
  'cleanup-empty': [
    'Tabletop',
    'Entrada do mestre e online coincidentes, fila vazia',
    'src/lib/tabletop-scene-sync.js',
    'Manutenção',
  ],
  'cleanup-pending': [
    'Tabletop',
    'Dois gatilhos de limpeza, fila sintética',
    'src/lib/tabletop-scene-sync.js',
    'Manutenção',
  ],
  'cleanup-metadata': [
    'Tabletop',
    'Editar nome da cena sem retirar imagem',
    'src/pages/TabletopPage.jsx',
    'Ação e manutenção',
  ],
  'combat-16': [
    'Combate',
    'Leitura de combate com 16 participantes',
    'src/components/encounters/useTabletopEncounter.js',
    'Controle',
  ],
  'idle-probe': [
    'Autenticação',
    'Uma verificação de conta durante repouso',
    'src/context/AuthContext.jsx',
    'Automático',
  ],
}
const rowFor = (action, version, population) =>
  measured.find(row => row.action === action && row.version === version && row.population === population)
for (const [population, extra] of [
  ['1 mestre', 1],
  ['1 jogador', 1],
  ['6 contas', 6],
  ['2 abas do mestre', 2],
]) {
  const old = rowFor('scene-delayed', 'antes', population),
    next = rowFor('scene-delayed', 'depois', population)
  assert.equal(old.get - next.get, extra)
  assert.equal(old.realtimeReceived, next.realtimeReceived)
  assert.equal(old.realtimeWireBytes, next.realtimeWireBytes)
  assert.equal(old.updates, next.updates)
  assert.equal(old.repeatedReads - next.repeatedReads, extra)
}
for (const [action, field, delta] of [
  ['token-visual', 'get', 1],
  ['cleanup-empty', 'rpc', 1],
  ['cleanup-pending', 'storage', 1],
  ['cleanup-metadata', 'rpc', 1],
]) {
  const old = rowFor(action, 'antes', '6 contas'),
    next = rowFor(action, 'depois', '6 contas')
  assert.equal(old[field] - next[field], delta)
}
for (const scenario of ['scene-same-batch', 'scene-recovery', 'combat-16', 'idle-probe']) {
  const old = rowFor(scenario, 'antes', '6 contas'),
    next = rowFor(scenario, 'depois', '6 contas')
  assert.equal(old.http, next.http)
}

const baselinePath = new URL('../docs/performance/NETWORK_BASELINE.json', import.meta.url)
const matrixPath = new URL('../docs/performance/ACTION_NETWORK_COSTS.csv', import.meta.url)
const baseline = JSON.parse(await readFile(baselinePath, 'utf8'))
const idle = baseline.idle.map(row => ({
  ...row,
  calculator: 'Janelas virtuais após o boot. Fases 2 e 3 têm a mesma cadência.',
  contexts: ['Dashboard', 'Biblioteca', 'Ficha', 'Tabletop', 'Combate', 'Aba em segundo plano sem throttling'],
  probeBytes: {
    mestre: rowFor('idle-probe', 'depois', '1 mestre').responseBytes,
    jogador: rowFor('idle-probe', 'depois', '1 jogador').responseBytes,
  },
  after: {
    accountValidationsPerTab: row.accountValidationsPerTab,
    accountValidationsSixTabs: row.accountValidationsSixTabs,
    heartbeatAttemptsPerConnectedSocket: row.heartbeatAttemptsPerConnectedSocket,
    heartbeatAttemptsSixConnectedSockets: row.heartbeatAttemptsSixConnectedSockets,
  },
}))
if (mode === '--record') {
  const [header, ...previous] = (await readFile(matrixPath, 'utf8')).trimEnd().split(/\r?\n/)
  const columns = header.split(',').map(key => key.slice(1, -1))
  const q = value => '"' + String(value ?? '').replaceAll('"', '""') + '"'
  const rows = measured.map(row => {
    const [modulo, acao, arquivos, kind] = labels[row.action]
    return {
      modulo,
      acao,
      id: row.action,
      arquivos,
      papel: row.population,
      cenario: ['Fase 3', row.version, kind].join(' / '),
      http_total: row.http,
      get: row.get,
      post: row.post,
      patch: row.patch,
      delete: row.delete,
      rest: row.rest,
      rpc: row.rpc,
      auth_http: row.auth,
      rt_novas_inscricoes: row.joins,
      rt_encerramentos: row.leaves,
      rt_reconexoes: row.reconnects,
      rt_recebidas: row.realtimeReceived,
      json_bytes: row.httpJsonBytes,
      websocket_bytes: row.realtimeWireBytes,
      rt_payload_injetado_bytes: row.realtimeJsonBytes,
      corpos_http_recebidos_bytes: row.responseBytes,
      corpos_http_enviados_bytes: row.inputBytes,
      latencia_ms: row.elapsedMs,
      operacoes_redundantes: row.repeatedReads,
      classificacao: 'Medido em ambiente local',
      nota:
        'HTTP SDK e mensagens de dados WebSocket em loopback. Eventos de origem simulados: ' +
        row.emitted +
        '. Inscrições e reconexões injetadas. SQL das ações em camadas separadas.',
    }
  })
  for (const row of sql.samples) {
    const deltas = Object.values(row.tableDeltas)
    rows.push({
      modulo: 'Banco local',
      acao: row.id,
      id: row.id,
      papel: row.role,
      cenario: 'Fase 3 / controle SQL / ' + row.scenario,
      sql_comandos_observados: row.topLevelSql,
      sql_linhas_retornadas: row.rowsReturned,
      sql_linhas_atualizadas: sum(deltas, 'n_tup_upd'),
      sql_linhas_inseridas: sum(deltas, 'n_tup_ins'),
      sql_linhas_excluidas: sum(deltas, 'n_tup_del'),
      sql_scans_observados: sum(deltas, 'seq_scan') + sum(deltas, 'idx_scan'),
      sql_json_bytes: row.rowJsonBytes,
      latencia_ms: row.elapsedMs,
      classificacao: 'Medido em ambiente local',
      nota: 'PGlite sob RLS. Mutações em tabelas publicadas: ' + row.publishedRowChanges + '.',
    })
  }
  for (const row of idle) {
    rows.push({
      modulo: 'Autenticação',
      acao: 'Repouso estabelecido',
      id: 'idle-probe',
      papel: 'mestre e jogador',
      cenario: 'Fase 3 / ambos / ' + row.virtualMinutes + ' min virtuais',
      classificacao: 'Modelo, sem tráfego remoto',
      nota:
        row.accountValidationsPerTab +
        ' GET de conta por aba e ' +
        row.heartbeatAttemptsPerConnectedSocket +
        ' tentativas de heartbeat por socket. Inclui seis contas na linha de base.',
    })
  }
  await writeFile(
    matrixPath,
    [
      header,
      ...previous.filter(line => !line.includes('Fase 3 / ')),
      ...rows.map(row => columns.map(key => q(row[key])).join(',')),
    ].join('\n') + '\n'
  )
  baseline.phase3Comparison = {
    referenceCommit: reference,
    matrixRowsAdded: rows.length,
    actionScenarios: Object.keys(labels).length,
    measured,
    idle,
    sql: sql.samples,
    limitations: [
      'Cenas dirigidas pelo helper real após a mudança e reprodução do timer anterior. Janelas de 100 ms usam relógio virtual.',
      'HTTP em loopback com SDK real. Corpos medidos sem cabeçalhos ou compactação. Consultas de recuperação do elenco, equipe, NPCs e mídia ficam nas trilhas existentes.',
      'Bytes de WebSocket incluem quadro de texto e JSON de dados no sentido servidor → cliente. Join, leave e rejoin são eventos no adaptador, sem protocolo Phoenix, TLS, WAL hospedado ou batimentos reais.',
      'No SQL PGlite, as mutações de tabelas publicadas são observadas separadamente das entregas dirigidas de mensagens.',
      'Latência é descritiva de uma passada na bancada. Ambiente de produção e navegador não foram acionados.',
    ],
  }
  await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + '\n')
}
console.table(
  measured
    .filter(row => row.population === '6 contas')
    .map(({action, version, http, get, rpc, responseBytes, realtimeReceived, realtimeWireBytes, elapsedMs}) => ({
      action,
      version,
      http,
      get,
      rpc,
      responseBytes,
      realtimeReceived,
      realtimeWireBytes,
      elapsedMs,
    }))
)
