import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile, writeFile} from 'node:fs/promises'
import {createActionRecorder} from './lib/action-network-recorder.mjs'
import {
  createAuditFixture,
  fixtureFunctions,
  fixtureId,
  fixtureRpcs,
  fixtureTables,
} from './lib/action-audit-fixture.mjs'
import {capturePhase4Sql} from './lib/phase4-sql.mjs'

const reference = '41846fb'
const record = process.argv[2] === '--record'
if (process.argv.slice(2).length !== (record ? 1 : 0)) throw Error('Use sem argumentos ou passe --record.')
const baselinePath = new URL('../docs/performance/NETWORK_BASELINE.json', import.meta.url)
const matrixPath = new URL('../docs/performance/ACTION_NETWORK_COSTS.csv', import.meta.url)
const baseline = JSON.parse(await readFile(baselinePath, 'utf8'))
const sum = (items, key) => items.reduce((total, item) => total + (item[key] ?? 0), 0)
const source = execFileSync('git', ['show', reference + ':supabase/functions/game-action/handler.js'], {
  encoding: 'utf8',
}).replace(
  /from '([^']+)'/g,
  (_, specifier) =>
    'from ' + JSON.stringify(new URL(specifier, new URL('../supabase/functions/game-action/', import.meta.url)).href)
)
const {createGameActionHandler: oldAction} = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
)
const recorder = createActionRecorder({tables: fixtureTables, rpcs: fixtureRpcs, functions: fixtureFunctions})
const resourceKeys = ['pv', 'pe', 'sanidade']
const populations = [
  ['1 mestre', ['mestre']],
  ['1 jogador', ['jogador']],
  ['6 contas', ['mestre', ...Array(5).fill('jogador')]],
]

async function resources(before) {
  const results = []
  for (const [population, roles] of populations) {
    const sessions = roles.map((role, i) =>
      createAuditFixture(recorder, {
        role,
        actorNumber: i + 1,
        users: roles.length,
        ...(before ? {gameAction: oldAction} : {}),
      })
    )
    for (const [index, key] of resourceKeys.entries()) {
      const completed = await Promise.all(
        sessions.map((session, i) =>
          recorder.measure(
            {
              population,
              role: roles[i],
              action: 'resource-' + key,
              actor: i + 1,
            },
            async () => {
              const {data, error} = await session.client.functions.invoke('game-action', {
                body: {
                  command_id: fixtureId(930 + index),
                  character_id: session.character.id,
                  resource: key,
                  delta: -1,
                  reason: 'Fixture Fase 4',
                },
              })
              assert.ifError(error)
              assert.equal(Number(data.after_value), Number(data.before_value) - 1)
            }
          )
        )
      )
      results.push(
        ...completed.map(({events, elapsedMs, ...labels}) => {
          const client = events.filter(row => row.hop === 'client'),
            internal = events.filter(row => row.hop === 'edge-internal')
          const rate = service => internal.filter(row => row.service === service).length
          return {
            ...labels,
            client: client.length,
            edge: client.filter(row => row.service === 'edge').length,
            browserIn: sum(client, 'inputBytes'),
            browserOut: sum(client, 'outputBytes'),
            rest: rate('rest'),
            rpc: rate('rpc'),
            auth: rate('auth'),
            internalIn: sum(internal, 'inputBytes'),
            internalOut: sum(internal, 'outputBytes'),
            elapsedMs,
          }
        })
      )
    }
  }
  return results
}
const before = {resources: await resources(true), ...(await capturePhase4Sql({before: true}))}
const after = {resources: await resources(false), ...(await capturePhase4Sql())}
assert.deepEqual(after.firstRolls, before.firstRolls, 'Resultados e PV das 16 instâncias devem permanecer iguais.')
delete before.firstRolls
delete after.firstRolls

const regressions = {}
for (const key of Object.keys(baseline.regressionContract).filter(value => /^sheet-(pv|pe|san)\|/.test(value))) {
  const prior = baseline.regressionContract[key]
  const endpoints = {...prior.endpoints}
  for (const table of ['characters', 'managed_accounts', 'content_instances']) {
    const path = 'edge-internal/GET/rest/' + table
    if (!Object.hasOwn(endpoints, path)) throw new Error('Probe V3 de recursos divergente.')
    delete endpoints[path]
  }
  endpoints['edge-internal/POST/rpc/load_resource_action_context_v1'] = 1
  regressions[key] = {...prior, endpoints}
}
for (const [i, next] of after.resources.entries()) {
  const prior = before.resources[i]
  assert.deepEqual([prior.client, prior.edge, prior.rest, prior.rpc, prior.auth], [1, 1, 3, 1, 1])
  assert.deepEqual([next.client, next.edge, next.rest, next.rpc, next.auth], [1, 1, 0, 2, 1])
  assert.equal(next.browserOut, prior.browserOut)
}
const rpc = (suite, action, name) =>
  suite.actions.find(row => row.action === action).requests.find(row => row.endpoint === name)
const sql = (suite, name) => suite.samples.find(row => row.id === name)
const replay = 'load_dice_context_v1'
const combat = 'load_encounter_start_v2'
const optimized = 'start_encounter_v2'
assert.ok(rpc(after, 'dice-retry', replay).out < rpc(before, 'dice-retry', replay).out)
assert.ok(rpc(after, 'combat-start', combat).out < rpc(before, 'combat-start', combat).out)
assert.ok(sql(after, optimized).scans < sql(before, optimized).scans)
for (const key of ['inserted', 'updated', 'deleted', 'publishedRowChanges'])
  assert.equal(sql(after, optimized)[key], sql(before, optimized)[key])
for (const action of [
  'dice-skill',
  'dice-manual',
  'dice-attack',
  'dice-critical',
  'dice-retry',
  'combat-start',
  'combat-start-retry',
]) {
  const [a, b] = [before, after].map(suite => suite.actions.find(row => row.action === action))
  // Timestamps in persisted PGlite rows may have differing fractional precision.
  assert.ok(Math.abs(b.browserOut - a.browserOut) <= 4)
  assert.equal(b.requests.length, a.requests.length)
}
const labels = {
  'resource-pv': 'Alterar PV',
  'resource-pe': 'Alterar PE',
  'resource-sanidade': 'Alterar SAN',
  'dice-skill': 'Rolar perícia',
  'dice-retry': 'Reenviar rolagem confirmada',
  'dice-manual': 'Rolagem manual',
  'dice-attack': 'Rolar ataque',
  'dice-critical': 'Rolar dano crítico',
  'combat-start': 'Iniciar combate de 16 participantes',
  'combat-start-denied': 'Jogador tenta iniciar combate',
  'combat-start-retry': 'Reenviar início de combate confirmado',
}
const comparisons = []
for (const [version, data] of [
  ['antes', before],
  ['depois', after],
]) {
  for (const [population] of populations) {
    for (const key of resourceKeys) {
      const action = 'resource-' + key
      const rows = data.resources.filter(row => row.population === population && row.action === action)
      const counts = Object.fromEntries(
        ['client', 'edge', 'browserIn', 'browserOut', 'rest', 'rpc', 'auth', 'internalIn', 'internalOut'].map(k => [
          k,
          sum(rows, k),
        ])
      )
      comparisons.push({
        version,
        action,
        population,
        ...counts,
        elapsedMs: Math.max(...rows.map(row => row.elapsedMs)),
        timing: 'maior tempo entre clientes concorrentes',
      })
    }
  }
  for (const {role, requests, ...action} of data.actions) {
    comparisons.push({
      ...action,
      version,
      population: role,
      rest: 0,
      rpc: requests.filter(row => row.kind === 'rpc').length,
      auth: requests.filter(row => row.kind === 'auth').length,
      internalIn: sum(requests, 'in'),
      internalOut: sum(requests, 'out'),
      timing: 'Edge + PostgreSQL com Auth sintético',
    })
  }
}
if (record) {
  const [header, ...previous] = (await readFile(matrixPath, 'utf8')).trimEnd().split(/\r?\n/)
  const fields = header.split(',').map(key => key.slice(1, -1))
  const q = value => '"' + String(value ?? '').replaceAll('"', '""') + '"'
  const rows = comparisons.map(row => ({
    modulo: row.action.startsWith('resource') ? 'Recursos' : 'Rolagens e combate',
    acao: labels[row.action],
    id: row.action,
    papel: row.population,
    cenario: 'Fase 4 / ' + row.version + ' / Edge',
    http_total: row.client,
    post: row.client,
    edge_functions: row.edge,
    edge_rest_interno: row.rest,
    edge_rpc_interno: row.rpc,
    edge_auth_interno: row.auth,
    corpos_http_recebidos_bytes: row.browserOut,
    corpos_http_enviados_bytes: row.browserIn,
    latencia_ms: row.elapsedMs,
    arquivos: row.action.startsWith('resource')
      ? 'supabase/functions/game-action/handler.js'
      : 'supabase/functions/dice-roll/handler.js',
    classificacao: 'Medido em ambiente local',
    nota:
      'JSON interno enviado/recebido: ' +
      row.internalIn +
      '/' +
      row.internalOut +
      ' B. ' +
      row.timing +
      '. Sem Egress faturado.',
  }))
  for (const [version, data] of [
    ['antes', before],
    ['depois', after],
  ])
    for (const row of data.samples)
      rows.push({
        modulo: 'PostgreSQL',
        acao: row.id,
        id: row.id,
        papel: row.role,
        cenario: 'Fase 4 / ' + version + ' / PGlite',
        sql_comandos_observados: row.topLevelSql,
        sql_scans_observados: row.scans,
        sql_linhas_retornadas: row.rowsReturned,
        sql_linhas_inseridas: row.inserted,
        sql_linhas_atualizadas: row.updated,
        sql_linhas_excluidas: row.deleted,
        sql_json_bytes: row.rowJsonBytes,
        latencia_ms: row.elapsedMs,
        classificacao: 'Medido em ambiente local',
        nota:
          row.publishedRowChanges + ' mutações em tabelas publicadas. Entregas WebSocket indisponíveis nesta trilha.',
      })
  await writeFile(
    matrixPath,
    [
      header,
      ...previous.filter(line => !line.includes('Fase 4 / ')),
      ...rows.map(row => fields.map(key => q(row[key])).join(',')),
    ].join('\n') + '\n'
  )
  baseline.phase4Comparison = {
    referenceCommit: reference,
    matrixRowsAdded: rows.length,
    regressionOverrides: regressions,
    coverage: Object.keys(labels),
    comparisons,
    before,
    after,
    limitations: [
      'Corpos HTTP descomprimidos. SDK em adaptador sintético para PV/PE/SAN, SQL PGlite separado para permissões e escritas.',
      'Dice e início executam os handlers contra PGlite com Auth sintético. Leituras e escritas observadas são comandos SQL de topo.',
      'Seis clientes concorrentes são fixtures de transporte independentes. Mutações publicadas em PGlite não equivalem a entregas de eventos.',
      'Latência local descritiva, com uma passagem por caso. Métricas hospedadas, WebSocket e Egress faturado fora da coleta.',
    ],
  }
  await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + '\n')
}
console.table(
  comparisons
    .filter(row => row.population === '6 contas' || ['dice-retry', 'combat-start'].includes(row.action))
    .map(({version, action, client, rest, rpc, auth, browserOut, internalOut, elapsedMs}) => ({
      version,
      action,
      client,
      rest,
      rpc,
      auth,
      browserOut,
      internalOut,
      elapsedMs,
    }))
)
console.table(
  [before, after].map((suite, i) => ({
    version: i ? 'depois' : 'antes',
    combatScans: sql(suite, optimized).scans,
    combatContext: sql(suite, combat).rowJsonBytes,
    combatCommitMs: sql(suite, optimized).elapsedMs,
  }))
)
