import assert from 'node:assert/strict'
import {readFile, writeFile} from 'node:fs/promises'
import {inventory} from './lib/action-audit-inventory.mjs'
import {createPrivateImageMemory} from '../src/lib/private-image-memory.js'

const baselineFile = new URL('../docs/performance/NETWORK_BASELINE.json', import.meta.url)
const matrixFile = new URL('../docs/performance/ACTION_NETWORK_COSTS.csv', import.meta.url)
const baseline = JSON.parse(await readFile(baselineFile, 'utf8'))
const matrix = (await readFile(matrixFile, 'utf8')).trimEnd().split(/\r?\n/)
const parse = line =>
  line
    .slice(1, -1)
    .split('\",\"')
    .map(field => field.replaceAll('\"\"', '\"'))
const columns = parse(matrix[0])
const prefix = 'Fase 5 / '
const counted = (list, where) => list.filter(row => Object.entries(where).every(([key, value]) => row[key] === value))
function pick(list, where) {
  const matches = counted(list, where)
  assert.equal(matches.length, 1, JSON.stringify(where))
  return matches[0]
}

const historicalImages = {
  source: 'docs/arquivo/RELATORIO_EGRESS_MESA_V2.md, Fases A–C, roteiro de mídia com seis contas',
  original: 93207918,
  memoryOnly: 43259562,
  optimized: 9398820,
  persistentCold: 9398820,
  persistentWarm: 2414220,
  imageBodies: [174, 48, 24, 24, 12],
  imageSignatures: [175, 48, 24, 24, 12],
  repeatImageBodies: [84, 0, 0, 0, 0],
  persistentWarmMapBodies: 0,
  persistentWarmDiskHits: 12,
  persistentWarmMemoryHits: 36,
  f5ImageBytes: 0,
  f5OtherDecodedBodies: 741510,
}

async function replayMedia(persistent) {
  const diskRows = new Map()
  const maps = [
    {id: 'map-a', object_path: 'map-a', size: 625516},
    {id: 'map-b', object_path: 'map-b', size: 538584},
  ]
  const accounts = ['mestre', ...Array.from({length: 5}, (_, i) => `jogador-${i + 1}`)]
  const walk = async () => {
    const bytes = {downloadBytes: 0, signatures: 0, authorizations: 0, storageInfo: 0}
    const pool = createPrivateImageMemory({
      disk: persistent
        ? {
            begin: async () => 0,
            get: async (key, user, _epoch, stamp) => {
              const row = diskRows.get(key)
              return row?.user === user && row.version === stamp.version ? row.blob : null
            },
            put: async (key, identity, _epoch, stamp, blob) =>
              diskRows.set(key, {user: identity.user, version: stamp.version, blob}),
          }
        : undefined,
      fetchImage: async path => {
        const {id, size} = pick(maps, {object_path: path})
        bytes.downloadBytes += size
        return new Response(new Uint8Array(size), {
          headers: {'content-type': 'image/webp', 'content-length': String(size), etag: id},
        })
      },
    })
    let concurrentConsumers = 0
    try {
      for (const asset of [...maps, ...maps]) {
        for (const user of accounts) {
          const ticket = {
            user,
            context: 'campaign',
            asset,
            allowDisk: () => persistent,
            authorize: async () => {
              bytes.authorizations++
              return true
            },
            storage: {
              info: async () => {
                bytes.storageInfo++
                return {data: {id: asset.id, version: '1', size: asset.size, contentType: 'image/webp', etag: asset.id}}
              },
            },
            sign: async () => {
              bytes.signatures++
              return asset.object_path
            },
          }
          const [first, second] = await Promise.all([pool.acquire(ticket), pool.acquire(ticket)])
          assert.match(first.url, /^blob:/)
          assert.equal(first.url, second.url)
          concurrentConsumers++
          first.release()
          second.release()
        }
        pool.invalidate(() => true, {retainBytes: true})
      }
      return {...bytes, ...pool.stats(), concurrentConsumers}
    } finally {
      pool.invalidate(() => true)
    }
  }
  return {first: await walk(), reopened: await walk()}
}

const media = {off: await replayMedia(false), on: await replayMedia(true)}
assert.equal(media.off.first.downloadBytes, media.on.first.downloadBytes)
assert.equal(media.off.reopened.downloadBytes, 6984600)
assert.equal(media.on.reopened.downloadBytes, 0)
assert.equal(media.on.reopened.persistentHits, 12)
assert.equal(media.on.reopened.authorizations, media.off.reopened.authorizations)
assert.equal(media.on.reopened.storageInfo, media.off.reopened.storageInfo)

const edgeResources = {'sheet-pv': 'resource-pv', 'sheet-pe': 'resource-pe', 'sheet-san': 'resource-sanidade'}
const sceneRounds = {investigacao: [1, 2, 0], combate: [0, 1, 0], intensa: [3, 7, 2], quente: [0, 2, 1]}
const extraSql = {
  investigacao: [
    ['creation-revelar-pista', 'mestre', 'SQL revelar pista para um jogador', 4],
    ['creation-abrir-pista', 'jogador', 'SQL pista autorizada ao destinatário', 12],
  ],
  combate: [
    ['combat-create', 'mestre', 'SQL 16 participantes', 1],
    ['combat-registrar-iniciativa-de-jogador', 'mestre', 'SQL lote de cinco iniciativas', 1],
    ['combat-alterar-ordem', 'mestre', 'SQL', 1],
    ['combat-ocultar-status', 'mestre', 'SQL ocultar status antes visível', 2],
    ['combat-revelar-status', 'mestre', 'SQL', 2],
    ['combat-encerrar-combate', 'mestre', 'SQL', 1],
  ],
  intensa: [
    ['creation-criar-pista', 'mestre', 'SQL', 3],
    ['creation-editar-pista', 'mestre', 'SQL', 6],
    ['npc-criar-npc', 'mestre', 'SQL', 2],
    ['npc-editar-npc', 'mestre', 'SQL', 6],
  ],
  quente: [],
}
const gaps = {
  investigacao: [
    'Conversas orais sem atribuição de rede. Binários de NPCs e pistas cobertos apenas no roteiro histórico de mídia.',
  ],
  combate: [
    'Quatro rodadas virtuais. Passagem de turno, rituais, condições, ficha flutuante e ocultação de identidade têm validação funcional ou por código, sem custo isolado neste replay.',
  ],
  intensa: [
    'Duas reinicializações por perfil via fixture F5. Retorno de foco, painéis e custos de uploads não isolados.',
  ],
  quente: [
    'Reabertura simulada pelo reinício do pool. IndexedDB nativo/F5 são verificações separadas. Contratos CORS e dispositivos reais aguardam homologação.',
  ],
}
const idle60 = baseline.phase3Comparison.idle.at(-1)
const idle = {
  durationHours: 4,
  accountChecks: idle60.accountValidationsSixTabs * 4,
  jsonAndResponseBytes: 60 * 4 * (idle60.probeBytes.mestre + 5 * idle60.probeBytes.jogador),
  heartbeatAttempts: idle60.heartbeatAttemptsSixConnectedSockets * 4,
  heartbeatBytes: null,
}

function plan(name) {
  const selected = []
  const add = (source, action, times, options = {}) => {
    if (times) selected.push({source, action, times, ...options})
  }
  for (const [role, times] of [
    ['mestre', 1],
    ['jogador', 5],
  ]) {
    if (name === 'investigacao' || name === 'intensa') {
      add('v3', 'auth-login', times, {role, scenario: 'preflight explícito'})
      add('v3', 'auth-login', times, {role, scenario: 'handler de login'})
    }
    add('v3', 'auth-refresh-de-sessao-auth', times, {role, scenario: 'refresh SDK com sessão sintética'})
  }
  for (const {action, scenario, role, times} of baseline.sessions[name].frequencies) {
    if (['tabletop-active-scene', 'tabletop-return-scene', 'tabletop-rotate', 'auth-reconnect'].includes(action))
      continue
    if (name === 'quente' && action === 'library-open') {
      add('v3', action, times, {scenario: 'frio', role})
    } else if (name === 'quente' && action === 'sheet-open') {
      add('v3', action, role === 'mestre' ? 1 : 5, {scenario: 'frio', role})
      add('v3', action, times - (role === 'mestre' ? 1 : 5), {scenario, role})
    } else if (action === 'sheet-autosave') {
      add('phase1', 'sheet-autosave-legitimate', times, {role, scenario: 'edição efetiva de nome'})
    } else if (edgeResources[action]) {
      add('edge', edgeResources[action], times, {population: `1 ${role}`})
    } else if (role === 'jogador' && ['roll-skill', 'roll-manual'].includes(action)) {
      add('edge', action === 'roll-skill' ? 'dice-skill' : 'dice-manual', times, {population: 'jogador'})
    } else {
      add('v3', action, times, {scenario, role})
    }
  }
  const [delayed, batched, recovery] = sceneRounds[name]
  add('rt', 'scene-delayed', delayed)
  add('rt', 'scene-same-batch', batched)
  add('rt', 'scene-recovery', recovery)
  if (name !== 'quente') {
    add('queries', 'inventory-mine-no-catalog', 1, {temperature: 'frio'})
    add('queries', 'inventory-mine-no-catalog', name === 'intensa' ? 3 : 1, {temperature: 'quente'})
  }
  if (name === 'investigacao' || name === 'intensa') {
    add('queries', 'inventory-catalog', 1, {temperature: 'frio'})
    add('queries', 'inventory-catalog', name === 'intensa' ? 3 : 1, {temperature: 'quente'})
    add('queries', 'npc-traverse', name === 'intensa' ? 2 : 1, {temperature: 'frio'})
  }
  if (name === 'combate') {
    add('rt', 'combat-16', 1)
    add('rt', 'token-visual', 8)
    add('edge', 'combat-start', 1, {population: 'mestre'})
    add('edge', 'dice-attack', 48, {population: 'jogador'})
    add('edge', 'dice-critical', 24, {population: 'jogador'})
  }
  if (name === 'intensa') {
    add('phase1', 'sheet-autosave', 12, {role: 'jogador', scenario: 'rascunho retornou ao confirmado'})
    add('v3', 'inventory-add', 10, {role: 'jogador', scenario: 'inserção em fixture'})
    add('v3', 'inventory-remove', 6, {role: 'jogador', scenario: 'remoção em fixture'})
    add('phase1sql', 'combat-edit', 1, {role: 'mestre', scenario: 'só o título, 16 participantes'})
  }
  for (const [action, role, scenario, times] of extraSql[name]) add('sql', action, times, {role, scenario})
  return selected
}

function sqlMetrics(row) {
  const deltas = Object.values(row.tableDeltas ?? {})
  const fromTables = field => deltas.reduce((sum, table) => sum + (table[field] ?? 0), 0)
  const changed =
    (row.rowsInserted ?? row.inserted ?? fromTables('n_tup_ins')) +
    (row.rowsUpdated ?? row.updated ?? fromTables('n_tup_upd')) +
    (row.rowsDeleted ?? row.deleted ?? fromTables('n_tup_del'))
  return {
    sqlCommands: row.topLevelSql,
    sqlReadCommands: changed === 0 ? row.topLevelSql : 0,
    sqlWriteCommands: changed > 0 ? row.topLevelSql : 0,
    sqlChangedRows: changed,
    sqlReturnedRows: row.rowsReturned,
    scans: row.scans ?? fromTables('idx_scan') + fromTables('seq_scan'),
  }
}

function sample(step, version) {
  const {source, action, role, scenario, population, temperature} = step
  if (source === 'v3') {
    const row = pick(baseline.actions, {id: action, role, scenario})
    const measured = {
      http: row.http,
      rest: row.rest,
      rpc: row.rpc,
      auth: row.auth,
      edge: row.edge,
      internalRest: row.edgeInternalRest,
      internalRpc: row.edgeInternalRpc,
      internalAuth: row.edgeInternalAuth,
      internalResponseBytes: row.edgeInternalResponseBytes,
      responseBytes: row.responseBodyBytes,
      requestBytes: row.requestBodyBytes,
      httpJsonDecodedBytes: row.jsonBytes,
      rtInjectedBytes: row.realtimeInjectedPayloadBytes,
      rtInjectedMessages: row.realtime?.dataReceived,
      rtJoins: row.realtime?.join,
      elapsedMs: row.elapsedMs,
    }
    for (const event of row.events.filter(e => e.kind === 'request' && e.hop === 'client')) {
      const key = {
        auth: 'authResponseBytes',
        rest: 'databaseResponseBytes',
        rpc: 'databaseResponseBytes',
        edge: 'edgeResponseBytes',
        storage: 'storageMetadataBytes',
      }[event.service]
      if (key) measured[key] = (measured[key] ?? 0) + (event.outputBytes ?? 0)
    }
    if (action === 'tabletop-drop' && role === 'jogador')
      Object.assign(
        measured,
        sqlMetrics(pick(baseline.sql.samples, {id: action, role, scenario: 'SQL primeira gravação'}))
      )
    return measured
  }
  const phase = version === 'antes' ? 'before' : 'after'
  if (source === 'phase1') {
    const row = pick(baseline.phase1Comparison[phase].client, {id: action, role, scenario})
    const sql = counted(baseline.phase1Comparison[phase].sql, {id: action, role, scenario})[0]
    return {
      http: row.http,
      rest: row.rest,
      rpc: row.rpc,
      auth: row.auth,
      requestBytes: row.inputBytes,
      responseBytes: row.outputBytes,
      httpJsonDecodedBytes: row.jsonBytes,
      databaseResponseBytes: row.outputBytes,
      elapsedMs: row.elapsedMs,
      ...(sql && sqlMetrics(sql)),
    }
  }
  if (source === 'queries') {
    const row = pick(baseline.phase2Comparison.summaries, {action, version, population: '6 contas', temperature})
    return {
      http: row.http,
      rest: row.get,
      rpc: row.rpc,
      requestBytes: row.sentBodyBytes,
      responseBytes: row.bodyBytes,
      httpJsonDecodedBytes: row.jsonBytes,
      databaseResponseBytes: row.bodyBytes,
      gzipFixtureWireBytes: row.wireBytes,
      sqlCommands: row.sql,
      sqlReadCommands: row.sql,
      sqlReturnedRows: row.sqlRows,
      dataCacheHits: row.hits,
      elapsedMs: row.medianMs,
    }
  }
  if (source === 'rt') {
    const row = pick(baseline.phase3Comparison.measured, {action, version, population: '6 contas'})
    return {
      http: row.http,
      rest: row.rest,
      rpc: row.rpc,
      auth: row.auth,
      requestBytes: row.inputBytes,
      responseBytes: row.responseBytes,
      httpJsonDecodedBytes: row.httpJsonBytes,
      databaseResponseBytes: row.responseBytes,
      rtJoins: row.joins,
      rtReceived: row.realtimeReceived,
      wsFrameBytes: row.realtimeWireBytes,
      repeatedReads: row.repeatedReads,
      elapsedMs: row.elapsedMs,
    }
  }
  if (source === 'edge') {
    const row = pick(baseline.phase4Comparison.comparisons, {action, version, population})
    const sqlRows = baseline.phase4Comparison[phase].samples
    let sql = []
    if (action === 'combat-start')
      sql = ['load_encounter_start_v2', 'start_encounter_v2'].map(id => sqlRows.find(row => row.id === id))
    if (action.startsWith('resource-')) {
      const role = population.split(' ')[1]
      const index = Object.values(edgeResources).indexOf(action)
      const groups =
        phase === 'after'
          ? ['load_resource_action_context_v1']
          : [
              'resource-account',
              'resource-sheet',
              'resource-inventory',
              ...(role === 'mestre' ? ['resource-campaign'] : []),
            ]
      sql = groups.map(id => counted(sqlRows, {id, role})[index])
      sql.push(counted(sqlRows, {id: 'record_resource_action', role})[index === 0 ? 0 : index + 1])
    }
    const sum = {}
    for (const item of sql)
      for (const [key, value] of Object.entries(sqlMetrics(item))) sum[key] = (sum[key] ?? 0) + value
    return {
      http: row.client,
      edge: row.edge,
      requestBytes: row.browserIn,
      responseBytes: row.browserOut,
      httpJsonDecodedBytes: row.browserOut,
      edgeResponseBytes: row.browserOut,
      internalRest: row.rest,
      internalRpc: row.rpc,
      internalAuth: row.auth,
      internalResponseBytes: row.internalOut,
      internalRequestBytes: row.internalIn,
      elapsedMs: row.elapsedMs,
      ...sum,
    }
  }
  const candidates = (source === 'phase1sql' ? baseline.phase1Comparison[phase].sql : baseline.sql.samples).filter(
    row => row.id === action && row.role === role && row.scenario.startsWith(scenario)
  )
  return sqlMetrics(pick(candidates, {id: action}))
}

const sessionNames = ['investigacao', 'combate', 'intensa', 'quente']
const sessions = Object.fromEntries(
  sessionNames.map(name => {
    const steps = plan(name)
    const compare = Object.fromEntries(
      ['antes', 'depois'].map(version => {
        const totals = {}
        let timingSamples = 0
        for (const step of steps) {
          const measured = sample(step, version)
          if (measured.elapsedMs !== undefined) timingSamples += step.times
          for (const [key, value] of Object.entries(measured)) {
            if (value != null) totals[key] = (totals[key] ?? 0) + value * step.times
          }
        }
        const fixtureMeanMs = +(totals.elapsedMs / timingSamples).toFixed(3)
        delete totals.elapsedMs
        const observedBodies = totals.requestBytes + totals.responseBytes
        const observedExternalBytesMix = observedBodies + (totals.wsFrameBytes ?? 0)
        return [
          version,
          {
            ...totals,
            observedBodies,
            observedExternalBytesMix,
            fixtureMeanMs,
            timingSamples,
            mediaBytes: name === 'quente' ? null : historicalImages.optimized,
            completeWireBytes: null,
          },
        ]
      })
    )
    return [
      name,
      {durationVirtualHours: 4, participants: {mestre: 1, jogador: 5}, steps, compare, idle, gaps: gaps[name]},
    ]
  })
)

const conservationNotes = {
  snapshots:
    'Antes usa os pontos de controle por fase. Após usa a amostra comparável mais recente para o caminho escolhido.',
  media:
    'Roteiro padronizado V2 de mídia é uma pista separada. D executa somente dois mapas em seis perfis sintéticos.',
  transfer:
    'Soma observada mista = corpos HTTP de entrada/saída registrados + frames de loopback. HTTP wire gzip F2 é subconjunto e nunca soma a isso.',
  sql: 'Comandos de leitura/escrita são amostras classificadas pelo efeito, sem contar leituras internas da escrita duas vezes. Sem extrapolar implantação.',
  services:
    'Corpos retornados pelo navegador são separados por endpoint nas amostras que o sinalizam. Bytes Edge→SQL/Auth e payload RT injetado nunca somam ao total externo.',
  gaps: 'Lacunas ficam sem atribuição de custo. Contagens e latência são estimadas pela frequência das amostras, sem soma de faturamento.',
}

function coverage() {
  const ids = new Set(inventory.map(row => row.id))
  const baselineSamples = [...baseline.actions, ...baseline.sql.samples].filter(row => ids.has(row.id))
  const aliases = {
    ...Object.fromEntries(Object.entries(edgeResources).map(([id, phaseId]) => [phaseId, id])),
    'inventory-mine-no-catalog': 'inventory-open',
    'npc-personal-reuse': 'npc-atribuir-ficha-existente',
    'idle-probe': 'auth-idle',
    'scene-delayed': 'tabletop-scene-change',
    'scene-same-batch': 'tabletop-scene-change',
    'token-move': 'tabletop-drop',
    'combat-16': 'combat-open',
    'combat-start': 'combat-iniciar-combate',
    'dice-attack': 'roll-rolar-ataque',
    'dice-critical': 'roll-rolar-critico',
    'dice-skill': 'roll-skill',
    'dice-manual': 'roll-manual',
  }
  const counts = {}
  const measuredIds = new Set(baselineSamples.map(row => row.id))
  const scenarios = new Set()
  const add = (group, rows) => {
    counts[group] = rows.length
    for (const row of rows) {
      const action = row.action ?? row.id
      const id = aliases[action] ?? action
      if (ids.has(id)) measuredIds.add(id)
      scenarios.add(JSON.stringify([id, row.population ?? row.role, row.scenario ?? row.temperature ?? action]))
    }
  }
  add('v3Http', baseline.actions)
  add('v3Sql', baseline.sql.samples)
  add('phase1Http', baseline.phase1Comparison.after.client)
  add('phase1Sql', baseline.phase1Comparison.after.sql)
  add(
    'phase2Aggregates',
    baseline.phase2Comparison.summaries.filter(row => row.version === 'depois')
  )
  add(
    'phase3Transport',
    baseline.phase3Comparison.measured.filter(row => row.version === 'depois')
  )
  add('phase3Sql', baseline.phase3Comparison.sql)
  add(
    'phase4Edge',
    baseline.phase4Comparison.comparisons.filter(row => row.version === 'depois')
  )
  add('phase4Sql', baseline.phase4Comparison.after.samples)
  const unavailable = new Set(
    matrix
      .slice(1)
      .map(parse)
      .filter(row => row[columns.indexOf('classificacao')] === 'Indisponível')
      .map(row => row[columns.indexOf('id')])
      .filter(id => ids.has(id) && !measuredIds.has(id))
  )
  const codeOnly = [...ids].filter(id => !measuredIds.has(id) && !unavailable.has(id))
  return {
    inventory: ids.size,
    modules: new Set(inventory.map(row => row.module)).size,
    originalMeasured: baseline.coverage.measuredActions,
    measured: measuredIds.size,
    measuredIds: [...measuredIds].sort(),
    codeOnly: codeOnly.length,
    codeOnlyIds: codeOnly.sort(),
    unavailable: unavailable.size,
    unavailableIds: [...unavailable].sort(),
    percent: +((100 * measuredIds.size) / ids.size).toFixed(2),
    distinctScenarios: scenarios.size,
    scenarioRowsBySource: counts,
  }
}

function monthly() {
  const perSession = (name, storageBinary) => {
    const row = sessions[name].compare.depois
    return {
      storageBinary,
      databaseDecodedObserved: (row.databaseResponseBytes ?? 0) + idle.jsonAndResponseBytes,
      storageMetadataDecodedObserved: row.storageMetadataBytes ?? 0,
      authDecodedObserved: row.authResponseBytes ?? 0,
      edgeDecodedObserved: row.edgeResponseBytes ?? 0,
      realtimeObserved: row.wsFrameBytes ?? 0,
      totalExternalObservableMix:
        storageBinary + row.responseBytes + (row.wsFrameBytes ?? 0) + idle.jsonAndResponseBytes,
    }
  }
  const bins = {
    investigacao: perSession('investigacao', historicalImages.optimized),
    combate: perSession('combate', historicalImages.optimized),
    intensa: perSession('intensa', 2 * historicalImages.optimized),
    quente: perSession('quente', historicalImages.persistentWarm),
  }
  const mix = {
    otimista: i => (i ? 'quente' : 'investigacao'),
    intermediario: i => (i % 2 ? 'combate' : 'investigacao'),
    conservador: () => 'intensa',
  }
  const forecast = Object.fromEntries(
    Object.entries(mix).map(([name, select]) => [
      name,
      [4, 8, 12, 16].map(count => {
        const totals = {}
        for (let i = 0; i < count; i++)
          for (const [key, value] of Object.entries(bins[select(i)])) totals[key] = (totals[key] ?? 0) + value
        const total = totals.totalExternalObservableMix
        return {
          sessions: count,
          virtualHours: 4 * count,
          ...totals,
          marginTo1GB: 1_000_000_000 - total,
          theoreticalUncachedFreeMargin: 5_000_000_000 - total,
          cachedBillingBytes: null,
          vercelWireBytes: null,
        }
      }),
    ])
  )
  return {
    sessionCosts: bins,
    forecast,
    developmentRemoteBytes: 0,
    localTestsRemoteBytes: 0,
    unquantified: [
      'Atividades remotas de desenvolvimento e homologação',
      'Manutenção e aquisição avulsa',
      'Cota de uploads e de armazenamento',
      'Egress gerado por leituras dos novos uploads',
      'Hits do CDN Supabase',
      'Gateway/TLS/handshakes/heartbeats completos',
      'Transferência e requisições Vercel',
    ],
  }
}

const result = {
  reference: 'mesa-low-egress-fase5-base',
  mode: 'replay de evidências locais com mídia sintética',
  notes: conservationNotes,
  historicalImages,
  media,
  sessions,
  coverage: coverage(),
  monthly: monthly(),
}

const quote = value => '\"' + String(value ?? '').replaceAll('\"', '\"\"') + '\"'
const rows = []
for (const [name, session] of Object.entries(sessions))
  for (const [version, row] of Object.entries(session.compare)) {
    rows.push({
      modulo: 'Sessão',
      id: `phase5-${name}`,
      acao: name,
      papel: '1 mestre e 5 jogadores',
      cenario: prefix + version,
      http_total: row.http,
      rest: row.rest,
      rpc: row.rpc,
      auth_http: row.auth,
      edge_functions: row.edge,
      edge_rest_interno: row.internalRest,
      edge_rpc_interno: row.internalRpc,
      edge_auth_interno: row.internalAuth,
      sql_comandos_observados: row.sqlCommands,
      sql_scans_observados: row.scans,
      sql_linhas_retornadas: row.sqlReturnedRows,
      rt_novas_inscricoes: row.rtJoins,
      rt_recebidas: row.rtReceived,
      json_bytes: row.httpJsonDecodedBytes,
      websocket_bytes: row.wsFrameBytes,
      rt_payload_injetado_bytes: row.rtInjectedBytes,
      corpos_http_recebidos_bytes: row.responseBytes,
      corpos_http_enviados_bytes: row.requestBytes,
      transferencia_total_observavel_bytes: row.observedExternalBytesMix,
      latencia_ms: row.fixtureMeanMs,
      classificacao: 'Modelo',
      nota: 'Ponderação de amostras locais. Sessão ativa sem mídia e sem janela de repouso. Wire HTTP integral indisponível.',
    })
  }
for (const [name, byRun] of Object.entries(media))
  for (const [run, row] of Object.entries(byRun)) {
    rows.push({
      modulo: 'Mídia',
      id: 'phase5-map-cache',
      acao: 'Mapas elegíveis',
      papel: '1 mestre e 5 jogadores',
      cenario: `${prefix}${name} ${run}`,
      storage_metadados_versao: row.storageInfo,
      assinaturas_midia: row.signatures,
      downloads_integrais: row.downloads,
      imagem_bytes: row.downloadBytes,
      cache: `memória ${row.hits}; persistente ${row.persistentHits}`,
      classificacao: 'Medido em ambiente local',
      nota: 'Pool da aplicação com duas mídias sintéticas e adaptador de disco. Nenhum request foi enviado ao Supabase.',
    })
  }
if (process.argv.includes('--record')) {
  const retained = matrix.filter(line => !line.includes(prefix))
  await writeFile(
    matrixFile,
    [...retained, ...rows.map(row => columns.map(column => quote(row[column])).join(','))].join('\n') + '\n'
  )
  await writeFile(
    baselineFile,
    JSON.stringify({...baseline, phase5Consolidation: {...result, matrixRowsAdded: rows.length}}, null, 2) + '\n'
  )
}
console.log(JSON.stringify(result, null, 2))
