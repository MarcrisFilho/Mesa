import assert from 'node:assert/strict'
import {readFile, writeFile} from 'node:fs/promises'
import {captureLocalActions} from './lib/action-audit-scenarios.mjs'
import {captureLocalSql} from './lib/action-audit-sql.mjs'
import {inventory} from './lib/action-audit-inventory.mjs'

const baselineFile = new URL('../docs/performance/NETWORK_BASELINE.json', import.meta.url)
const matrixFile = new URL('../docs/performance/ACTION_NETWORK_COSTS.csv', import.meta.url)
const sum = (rows, fn) => rows.reduce((total, row) => total + fn(row), 0)
const group = items =>
  Object.fromEntries([...new Set(items)].sort().map(item => [item, items.filter(value => value === item).length]))
const requestKey = ({hop, method, service, endpoint}) => [hop, method, service, endpoint].join('/')
const signature = ({id, role, scenario}) => [id, role, scenario].join('|')

function summarize(sample) {
  const {events, ...labels} = sample
  const client = events.filter(event => event.kind === 'request' && event.hop === 'client')
  const internal = events.filter(event => event.kind === 'request' && event.hop === 'edge-internal')
  const realtime = events.filter(event => event.kind !== 'request')
  const media = client.filter(event => event.media && event.status >= 200 && event.status < 300)
  const endpoints = group([...client, ...internal].map(requestKey))
  return {
    ...labels,
    http: client.length,
    methods: group(client.map(event => event.method)),
    statuses: group(client.filter(event => event.status !== undefined).map(event => event.status)),
    errors: client.filter(event => event.result === 'error' || event.status >= 400).length,
    cancelled: client.filter(event => event.result === 'cancelled').length,
    repeatedEndpointAttempts: sum(Object.values(endpoints), n => n - 1),
    repeatedReadAttempts: client.filter(event => event.repeatedRead).length,
    rest: client.filter(event => event.service === 'rest').length,
    rpc: client.filter(event => event.service === 'rpc').length,
    auth: client.filter(event => event.service === 'auth').length,
    edge: client.filter(event => event.service === 'edge' && event.method === 'POST').length,
    edgeInternalRest: internal.filter(event => event.service === 'rest').length,
    edgeInternalRpc: internal.filter(event => event.service === 'rpc').length,
    edgeInternalAuth: internal.filter(event => event.service === 'auth').length,
    edgeInternalResponseBytes: sum(internal, event => event.outputBytes ?? 0),
    edgeInternalLatencyMs: sum(internal, event => event.elapsedMs),
    requestBodyBytes: sum(client, event => event.inputBytes ?? 0),
    responseBodyBytes: sum(client, event => event.outputBytes ?? 0),
    jsonBytes: sum(
      client.filter(event => event.json),
      event => event.outputBytes ?? 0
    ),
    metadata: client.filter(event => event.service === 'storage' && event.endpoint === 'info').length,
    signatures: client.filter(event => event.service === 'storage' && event.endpoint === 'sign').length,
    downloads: media.filter(event => event.status === 200).length,
    partialDownloads: media.filter(event => event.status === 206).length,
    uploads: client.filter(
      event => event.service === 'storage' && event.endpoint === 'object' && ['POST', 'PUT'].includes(event.method)
    ).length,
    imageBytes: sum(media, event => event.outputBytes ?? 0),
    realtime: group(realtime.map(event => event.kind)),
    realtimeInjectedPayloadBytes: sum(realtime, event => event.payloadBytes ?? 0),
    endpoints,
    events,
  }
}

function sqlSummary(row) {
  const tables = Object.values(row.tableDeltas)
  return {
    ...row,
    scans: sum(tables, r => (r.seq_scan ?? 0) + (r.idx_scan ?? 0)),
    rowsInserted: sum(tables, r => r.n_tup_ins ?? 0),
    rowsUpdated: sum(tables, r => r.n_tup_upd ?? 0),
    rowsDeleted: sum(tables, r => r.n_tup_del ?? 0),
  }
}

const suitePlans = {
  investigacao: {
    'library-open|frio': [1, 5],
    'campaign-open|frio': [1, 5],
    'campaign-entities|frio': [1, 5],
    'sheet-open|frio': [1, 5],
    'sheet-open|quente/remontagem': [3, 15],
    'roll-skill|rolagem pessoal confirmada': [8, 25],
    'tabletop-active-scene|leitura autorizada': [3, 15],
    'tabletop-drop|movimento confirmado': [12, 45],
    'roll-history|primeiro consumidor': [1, 5],
    'roll-receive|evento íntegro': [20, 100],
  },
  combate: {
    'sheet-open|frio': [1, 5],
    'sheet-pv|alteração confirmada': [32, 64],
    'sheet-pe|alteração confirmada': [8, 20],
    'sheet-san|alteração confirmada': [4, 8],
    'roll-manual|rolagem pessoal confirmada': [30, 75],
    'tabletop-drop|movimento confirmado': [18, 60],
    'tabletop-rotate|transformação confirmada': [10, 10],
    'roll-history|primeiro consumidor': [1, 5],
    'roll-receive|evento íntegro': [40, 200],
  },
  intensa: {
    'library-open|frio': [1, 5],
    'sheet-open|frio': [1, 5],
    'sheet-open|F5 simulado por cache limpo': [2, 10],
    'sheet-open|quente/remontagem': [12, 60],
    'sheet-autosave|três alterações antes de flush': [10, 25],
    'sheet-pv|alteração confirmada': [25, 60],
    'sheet-pe|alteração confirmada': [12, 40],
    'sheet-san|alteração confirmada': [12, 25],
    'roll-skill|rolagem pessoal confirmada': [45, 120],
    'tabletop-active-scene|leitura autorizada': [10, 50],
    'tabletop-drop|movimento confirmado': [30, 100],
    'roll-history|primeiro consumidor': [1, 5],
    'auth-reconnect|histórico com reinscrição simulada': [2, 10],
    'roll-receive|evento íntegro': [40, 200],
  },
  quente: {
    'library-open|quente/remontagem': [1, 5],
    'sheet-open|quente/remontagem': [6, 30],
    'tabletop-return-scene|retorno após revogar Object URL': [0, 10],
    'roll-skill|rolagem pessoal confirmada': [8, 25],
    'tabletop-drop|movimento confirmado': [12, 45],
    'roll-receive|evento íntegro': [20, 100],
  },
}

function projectSessions(actions) {
  return Object.fromEntries(
    Object.entries(suitePlans).map(([name, frequency]) => {
      const steps = Object.entries(frequency).flatMap(([key, counts]) => {
        const [id, scenario] = key.split('|')
        return counts.flatMap((times, i) => {
          if (!times) return []
          const role = i === 0 ? 'mestre' : 'jogador'
          const sample = actions.find(s => s.id === id && s.role === role && s.scenario === scenario)
          assert.ok(sample, signature({id, role, scenario}))
          return [{times, action: id, scenario, role, sample}]
        })
      })
      const frequencies = steps.map(({sample, ...step}) => step)
      const totals = {
        http: sum(steps, s => s.times * s.sample.http),
        rest: sum(steps, s => s.times * s.sample.rest),
        rpc: sum(steps, s => s.times * s.sample.rpc),
        edge: sum(steps, s => s.times * s.sample.edge),
        edgeInternal: sum(
          steps,
          s => s.times * (s.sample.edgeInternalRest + s.sample.edgeInternalRpc + s.sample.edgeInternalAuth)
        ),
        responseBodyBytes: sum(steps, s => s.times * s.sample.responseBodyBytes),
        imageBytes: sum(steps, s => s.times * s.sample.imageBytes),
        realtimeInjectedPayloadBytes: sum(steps, s => s.times * s.sample.realtimeInjectedPayloadBytes),
        realtimeDeliveries: sum(steps, s => s.times * (s.sample.realtime.dataReceived ?? 0)),
      }
      const services = {}
      for (const {sample, times} of steps)
        for (const event of sample.events) {
          if (event.kind === 'request' && event.hop === 'client') {
            services[event.service] = (services[event.service] ?? 0) + times * (event.outputBytes ?? 0)
          }
        }
      return [
        name,
        {
          durationVirtualHours: 4,
          participants: {mestre: 1, jogador: 5},
          frequencies,
          totals,
          responseBytesByService: services,
        },
      ]
    })
  )
}

const unobserved = new Set([
  'library-duplicar-personagem-se-disponivel',
  'admin-abrir-ferramentas-administrativas',
  'admin-alterar-permissoes',
  'admin-consultar-registros',
  'sheet-alterar-pd-quando-aplicavel',
  'combat-passar-turno',
  'combat-avancar-rodada',
])
const localControl =
  /^(abrir menu|fechar menu|alterar tema|alterar zoom|movimentar câmera|deselecionar token|copiar link do convite|baixar backup local|exportar rascunho|recolher equipe|expandir equipe|exibir toast)/i

function writeMatrix(actions, sql, idle) {
  const columns = [
    'modulo',
    'acao',
    'id',
    'papel',
    'cenario',
    'http_total',
    'get',
    'post',
    'patch',
    'put',
    'delete',
    'options',
    'http_200',
    'http_304',
    'erros',
    'retries',
    'canceladas',
    'tentativas_endpoint_repetido',
    'leituras_idempotentes_repetidas',
    'rest',
    'rpc',
    'auth_http',
    'sql_comandos_observados',
    'sql_scans_observados',
    'sql_linhas_inseridas',
    'sql_linhas_atualizadas',
    'sql_linhas_excluidas',
    'sql_linhas_retornadas',
    'edge_functions',
    'edge_rest_interno',
    'edge_rpc_interno',
    'edge_auth_interno',
    'storage_metadados_versao',
    'assinaturas_midia',
    'downloads_integrais',
    'downloads_parciais',
    'uploads',
    'rt_novas_inscricoes',
    'rt_encerramentos',
    'rt_reconexoes',
    'rt_enviadas',
    'rt_recebidas',
    'json_bytes',
    'imagem_bytes',
    'websocket_bytes',
    'rt_payload_injetado_bytes',
    'corpos_http_recebidos_bytes',
    'corpos_http_enviados_bytes',
    'sql_json_bytes',
    'transferencia_total_observavel_bytes',
    'latencia_ms',
    'cache',
    'operacoes_redundantes',
    'arquivos',
    'classificacao',
    'possivel_otimizacao',
    'nota',
  ]
  const metadata = new Map(inventory.map(item => [item.id, item]))
  const rows = []
  const add = (base, more) =>
    rows.push({modulo: base.module, acao: base.action, id: base.id, arquivos: base.files, ...more})
  for (const item of inventory) {
    const seen = actions.some(row => row.id === item.id) || sql.some(row => row.id === item.id)
    if (seen) continue
    if (unobserved.has(item.id)) {
      add(item, {
        papel: 'a confirmar',
        cenario: 'comportamento condicional ou sem fluxo identificado',
        classificacao: 'Indisponível',
        nota: 'Sem evidência para atribuir custo. Confirmar UI e contrato antes de medir.',
      })
      continue
    }
    if (localControl.test(item.action)) {
      add(item, {
        papel: 'papel com acesso à interface',
        cenario: 'dados disponíveis na interface',
        http_total: 0,
        classificacao: 'Estimado por análise de código',
        nota: 'Zero esperado de tráfego diretamente atribuível ao controle. Fundo e outros gatilhos ficam fora.',
      })
      continue
    }
    add(item, {
      papel: 'depende de papel e autorização do fluxo',
      cenario: 'rota/controle inventariado',
      classificacao: 'Estimado por análise de código',
      nota: 'Superfície de ' + item.scope + ' localizada. Contagens, bytes e cenário completo pendentes.',
    })
  }
  for (const a of actions) {
    const item = metadata.get(a.id)
    assert.ok(item, 'Identificador HTTP ausente no roteiro: ' + a.id)
    add(item, {
      papel: a.role,
      cenario: a.scenario,
      http_total: a.http,
      get: a.methods.GET ?? 0,
      post: a.methods.POST ?? 0,
      patch: a.methods.PATCH ?? 0,
      put: a.methods.PUT ?? 0,
      delete: a.methods.DELETE ?? 0,
      options: a.methods.OPTIONS ?? 0,
      http_200: a.statuses[200] ?? 0,
      http_304: a.statuses[304] ?? 0,
      erros: a.errors,
      retries: a.retries ?? 0,
      canceladas: a.cancelled,
      tentativas_endpoint_repetido: a.repeatedEndpointAttempts,
      leituras_idempotentes_repetidas: a.repeatedReadAttempts,
      rest: a.rest,
      rpc: a.rpc,
      auth_http: a.auth,
      edge_functions: a.edge,
      edge_rest_interno: a.edgeInternalRest,
      edge_rpc_interno: a.edgeInternalRpc,
      edge_auth_interno: a.edgeInternalAuth,
      storage_metadados_versao: a.metadata,
      assinaturas_midia: a.signatures,
      downloads_integrais: a.downloads,
      downloads_parciais: a.partialDownloads,
      uploads: a.uploads,
      rt_novas_inscricoes: a.realtime.join ?? 0,
      rt_encerramentos: a.realtime.leave ?? 0,
      rt_reconexoes: a.realtime.reconnect ?? 0,
      rt_recebidas: a.realtime.dataReceived ?? 0,
      json_bytes: a.jsonBytes,
      imagem_bytes: a.imageBytes,
      rt_payload_injetado_bytes: a.realtimeInjectedPayloadBytes,
      corpos_http_recebidos_bytes: a.responseBodyBytes,
      corpos_http_enviados_bytes: a.requestBodyBytes,
      latencia_ms: a.elapsedMs,
      cache: a.cache,
      operacoes_redundantes: a.sameFinalValue && a.http ? 'PATCH após retorno ao valor inicial' : '',
      possivel_otimizacao: a.sameFinalValue && a.http ? 'Suprimir diff vazio antes de enviar' : '',
      classificacao: 'Medido em ambiente local',
      nota: 'Cliente/handlers reais com transporte simulado. Latência da fixture e corpos decodificados, sem transferência HTTP ou WebSocket real.',
    })
  }
  for (const s of sql) {
    const item = metadata.get(s.id) ?? {
      id: s.id,
      action: s.scenario,
      module: 'Comparativo SQL',
      files: 'scripts/lib/action-audit-sql.mjs',
    }
    add(item, {
      papel: s.role,
      cenario: s.scenario,
      sql_comandos_observados: s.topLevelSql,
      sql_scans_observados: s.scans,
      sql_linhas_inseridas: s.rowsInserted,
      sql_linhas_atualizadas: s.rowsUpdated,
      sql_linhas_excluidas: s.rowsDeleted,
      sql_linhas_retornadas: s.rowsReturned,
      sql_json_bytes: s.rowJsonBytes,
      latencia_ms: s.elapsedMs,
      classificacao: 'Medido em ambiente local',
      nota: 'PGlite com migrations. Scans observados não equivalem a SELECTs. JSON das linhas SQL sem envelope HTTP.',
    })
  }
  const tabletop = metadata.get('tabletop-return-scene')
  for (const role of ['mestre', 'jogador'])
    add(tabletop, {
      papel: role,
      cenario: 'homologação manual anterior no Preview, Bar Bode Rouco',
      downloads_integrais: 1,
      imagem_bytes: 626000,
      cache: 'memória entre reentradas',
      classificacao: 'Medido parcialmente',
      nota: '626 KB aproximados por papel. Demais requisições ~1,1 KB por resposta. Evidência histórica do V2, sem nova coleta.',
    })
  const background = metadata.get('auth-idle')
  for (const {virtualMinutes, accountValidationsPerTab, heartbeatAttemptsPerConnectedSocket} of idle) {
    for (const view of ['dashboard', 'ficha', 'tabletop', 'combate']) {
      for (const role of ['mestre', 'jogador'])
        add(background, {
          papel: role,
          cenario: `repouso modelado / ${view} / ${virtualMinutes} min / primeiro plano`,
          classificacao: 'Estimado por análise de código',
          nota: `${accountValidationsPerTab} GET de conta esperados e ${heartbeatAttemptsPerConnectedSocket} tentativas de heartbeat se houver socket. Exclui boot, refresh e eventos externos.`,
        })
    }
  }
  add(background, {
    papel: 'mestre e jogador',
    cenario: 'repouso em segundo plano',
    classificacao: 'Indisponível',
    nota: 'Throttling de timers, visibilidade e reconexões dependem do navegador e não foram medidos.',
  })
  rows.sort(
    (a, b) =>
      a.modulo.localeCompare(b.modulo, 'pt') ||
      a.acao.localeCompare(b.acao, 'pt') ||
      a.papel.localeCompare(b.papel, 'pt')
  )
  const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"'
  return {
    rows: rows.length,
    text:
      columns.map(quote).join(',') +
      '\n' +
      rows.map(row => columns.map(column => quote(row[column])).join(',')).join('\n') +
      '\n',
  }
}

function regressionContract(rows) {
  return Object.fromEntries(
    rows.map(row => [
      signature(row),
      {
        methods: row.methods,
        statuses: row.statuses,
        requestBodyBytes: row.requestBodyBytes,
        responseBodyBytes: row.responseBodyBytes,
        realtime: row.realtime,
        realtimeInjectedPayloadBytes: row.realtimeInjectedPayloadBytes,
        endpoints: row.endpoints,
        repeatedReadAttempts: row.repeatedReadAttempts,
      },
    ])
  )
}

const option = process.argv[2]
if (!['--check', '--record'].includes(option))
  throw Error('Utilize --check para validar ou --record para atualizar os artefatos locais.')
const actions = (await captureLocalActions()).map(summarize)
const contracts = regressionContract(actions)
if (option === '--check') {
  const baseline = JSON.parse(await readFile(baselineFile, 'utf8'))
  const expected = {
    ...baseline.regressionContract,
    ...baseline.phase1Comparison?.regressionOverrides,
    ...baseline.phase4Comparison?.regressionOverrides,
  }
  assert.deepEqual(
    contracts,
    expected,
    'Custos da fixture mudaram. Investigue a diferença antes de registrar nova linha de base.'
  )
  console.log(`${actions.length} cenários determinísticos conferidos.`)
} else if (option === '--record') {
  const sql = await captureLocalSql()
  sql.samples = sql.samples.map(sqlSummary)
  const sessions = projectSessions(actions)
  const idle = [5, 30, 60].map(minutes => ({
    virtualMinutes: minutes,
    accountValidationsPerTab: minutes,
    heartbeatAttemptsPerConnectedSocket: Math.floor((minutes * 60) / 25),
    accountValidationsSixTabs: minutes * 6,
    heartbeatAttemptsSixConnectedSockets: Math.floor((minutes * 60) / 25) * 6,
  }))
  const matrix = writeMatrix(actions, sql.samples, idle)
  const unique = new Set([...actions, ...sql.samples].map(row => row.id).filter(id => inventory.some(a => a.id === id)))
  const baseline = {
    schemaVersion: 1,
    referenceRelease: 'e7de81a',
    policyRevision: '67fafd9',
    mode: 'only local synthetic fixtures and PGlite, no production transport',
    knownLimits: [
      'Corpos medidos no adaptador, sem cabeçalhos e compressão.',
      'Payload Realtime injetado sem protocolo WebSocket.',
      'Latência do fixture e PGlite local, sem medida hospedada.',
      'Janela em repouso modelada e anexada separadamente.',
      'CSV vazio indica indisponível. Zero só se a medição ou análise descrita permitir.',
    ],
    coverage: {
      inventory: inventory.length,
      measuredActions: unique.size,
      httpScenarios: actions.length,
      sqlScenarios: sql.samples.length,
      matrixRows: matrix.rows,
    },
    idle,
    previousImageBenchmarkBytes: {
      productionFlagOffFixture: 9400000,
      persistentHotFixture: 2410000,
      reference: 'docs/arquivo/RELATORIO_EGRESS_MESA_V2.md',
    },
    regressionContract: contracts,
    actions,
    sql,
    sessions,
  }
  const previous = await readFile(baselineFile, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '{}'
    throw error
  })
  const comparisons = JSON.parse(previous)
  let matrixText = matrix.text
  const phases = [
    ['phase1Comparison', 'Fase 1 / '],
    ['phase2Comparison', 'Fase 2 / '],
    ['phase3Comparison', 'Fase 3 / '],
    ['phase4Comparison', 'Fase 4 / '],
    ['phase5Consolidation', 'Fase 5 / '],
  ]
  if (phases.some(([key]) => comparisons[key])) {
    const rows = (await readFile(matrixFile, 'utf8')).trimEnd().split(/\r?\n/)
    assert.equal(rows[0], matrixText.split('\n', 1)[0], 'Colunas incompatíveis com a evidência comparativa.')
    for (const [key, prefix] of phases) {
      if (!comparisons[key]) continue
      const phaseRows = rows.slice(1).filter(line => line.includes(prefix))
      assert.equal(phaseRows.length, comparisons[key].matrixRowsAdded)
      matrixText += phaseRows.join('\n') + '\n'
      baseline[key] = comparisons[key]
    }
  }
  await writeFile(matrixFile, matrixText)
  await writeFile(baselineFile, JSON.stringify(baseline, null, 2) + '\n')
  console.log(JSON.stringify(baseline.coverage))
}
