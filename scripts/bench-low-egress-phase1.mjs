import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFile, writeFile} from 'node:fs/promises'
import {createActionRecorder} from './lib/action-network-recorder.mjs'
import {createAuditFixture, fixtureId, fixtureRpcs, fixtureTables} from './lib/action-audit-fixture.mjs'
import {captureLocalSql} from './lib/action-audit-sql.mjs'
import {SheetWriteCoordinator} from '../src/lib/sheet-write-coordinator.js'
import {createCharacterRepository} from '../src/lib/character-repository.js'
import {createManagedAccountCheck} from '../src/lib/managed-account-check.js'
import {encounterRpc} from '../src/lib/encounters.js'

const base = '67fafd9'
const baselinePath = new URL('../docs/performance/NETWORK_BASELINE.json', import.meta.url)
const matrixPath = new URL('../docs/performance/ACTION_NETWORK_COSTS.csv', import.meta.url)
const record = process.argv[2] === '--record'
const args = process.argv.slice(2)
if (args.length && !(args.length === 1 && record)) throw Error('Use sem argumentos ou passe --record.')
const sum = (items, fn) => items.reduce((total, item) => total + fn(item), 0)

function previous(relative) {
  const file = new URL('../' + relative, import.meta.url)
  const source = execFileSync('git', ['show', base + ':' + relative], {encoding: 'utf8'}).replace(
    /from '([^']+)'/g,
    (line, specifier) => (specifier.startsWith('.') ? 'from ' + JSON.stringify(new URL(specifier, file).href) : line)
  )
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
}

const oldCoordinator = (await previous('src/lib/sheet-write-coordinator.js')).SheetWriteCoordinator
const oldRepository = (await previous('src/lib/character-repository.js')).createCharacterRepository
const recorder = createActionRecorder({tables: fixtureTables, rpcs: fixtureRpcs})

function clientSummary({events, ...labels}) {
  const requests = events.filter(event => event.kind === 'request' && event.hop === 'client')
  const count = service => requests.filter(event => event.service === service).length
  const methods = Object.fromEntries(
    [...new Set(requests.map(event => event.method))].map(method => [
      method,
      requests.filter(event => event.method === method).length,
    ])
  )
  return {
    ...labels,
    http: requests.length,
    rest: count('rest'),
    rpc: count('rpc'),
    auth: count('auth'),
    methods,
    jsonBytes: sum(
      requests.filter(event => event.json),
      event => event.outputBytes ?? 0
    ),
    inputBytes: sum(requests, r => r.inputBytes ?? 0),
    outputBytes: sum(requests, r => r.outputBytes ?? 0),
    realtime: null,
  }
}

async function clientCases(version) {
  const before = version === 'antes'
  const Coordinator = before ? oldCoordinator : SheetWriteCoordinator
  const repository = before ? oldRepository : createCharacterRepository
  const measured = []
  for (const role of ['mestre', 'jogador']) {
    for (const id of ['auth-validate', 'auth-coincident']) {
      const {client, actor} = createAuditFixture(recorder, {role, users: 6})
      const check = createManagedAccountCheck(client, (_id, row) => assert.equal(row.user_id, actor))
      check.setSession({user: {id: actor}, access_token: 'fixture', expires_at: Math.floor(Date.now() / 1000) + 3600})
      const verify = async () => {
        if (!before) return check.verify()
        // A Fase 1 compara somente os gatilhos de foco e polling que já existiam.
        const signal = new AbortController().signal
        return client.from('managed_accounts').select('*').eq('user_id', actor).abortSignal(signal).single()
      }
      const scenario = id === 'auth-validate' ? 'validação isolada' : 'foco e polling simultâneos'
      measured.push(
        clientSummary(
          await recorder.measure({id, role, scenario}, () =>
            id === 'auth-validate' ? verify() : Promise.all([verify(), verify()])
          )
        )
      )
      if (!before && id === 'auth-coincident') {
        measured.push(
          clientSummary(
            await recorder.measure({id, role, scenario: 'foco, polling e online simultâneos'}, () =>
              Promise.all([verify(), verify(), verify()])
            )
          )
        )
      }
    }
    for (const id of ['sheet-autosave', 'sheet-autosave-legitimate']) {
      const {client, character} = createAuditFixture(recorder, {role, users: 6})
      if (id === 'sheet-autosave-legitimate') {
        character.created_at = '2026-12-02T12:00:00.000Z'
        character.updated_at = character.created_at
      }
      const repo = repository(client)
      const adapt = row => ({name: row.name, concept: row.concept, sheet_data: structuredClone(row.sheet_data)})
      const writer = new Coordinator({
        row: structuredClone(character),
        draft: adapt(character),
        prepare: value => value,
        save: (prior, payload) => repo.save('characters', prior, payload),
        adapt,
        onChange() {},
      })
      try {
        const scenario = id === 'sheet-autosave' ? 'rascunho retornou ao confirmado' : 'edição efetiva de nome'
        measured.push(
          clientSummary(
            await recorder.measure({id, role, scenario}, async () => {
              if (id === 'sheet-autosave')
                for (const name of ['A', 'Ag', 'Agente'])
                  writer.edit(draft => {
                    draft.name = name
                  })
              else
                writer.edit(draft => {
                  draft.name = 'Agente editado'
                })
              await writer.flush()
            })
          )
        )
      } finally {
        writer.dispose()
      }
    }
  }
  const {client, campaign} = createAuditFixture(recorder, {role: 'mestre', users: 6})
  const encounter = fixtureId(250)
  const teams = [0, 1].map(team => ({
    id: fixtureId(260 + team),
    name: 'Equipe ' + team,
    color: '#cba177',
    participants: Array.from({length: 8}, (_, i) => ({
      id: fixtureId(300 + team * 8 + i),
      campaign_character_id: fixtureId(20 + team * 8 + i),
      visibility: 'campaign',
      instance_number: null,
    })),
  }))
  measured.push(
    clientSummary(
      await recorder.measure(
        {id: 'combat-edit', role: 'mestre', scenario: 'RPC de título com 16 participantes'},
        async () => {
          const result = await encounterRpc(client, 'save_encounter_v2', {
            p_campaign: campaign,
            p_encounter: encounter,
            p_revision: 1,
            p_title: 'Novo título',
            p_teams: teams,
          })
          assert.equal(result, encounter)
        }
      )
    )
  )
  return measured
}

function sqlSummary({tableDeltas, ...sample}) {
  const counts = Object.values(tableDeltas)
  return {
    ...sample,
    scans: sum(counts, d => (d.seq_scan ?? 0) + (d.idx_scan ?? 0)),
    inserted: sum(counts, d => d.n_tup_ins ?? 0),
    updated: sum(counts, d => d.n_tup_upd ?? 0),
    deleted: sum(counts, d => d.n_tup_del ?? 0),
    realtime: null,
  }
}

const before = {
  client: await clientCases('antes'),
  sql: (await captureLocalSql({phase1: 'before'})).samples.map(sqlSummary),
}
const after = {
  client: await clientCases('depois'),
  sql: (await captureLocalSql({phase1: 'after'})).samples.map(sqlSummary),
}
for (const sample of before.client) {
  if (sample.id === 'auth-validate') assert.equal(sample.http, 1)
  if (sample.id === 'auth-coincident') assert.equal(sample.http, 2)
  if (sample.id === 'combat-edit') assert.equal(sample.rpc, 1)
}
for (const sample of after.client) {
  if (sample.id === 'sheet-autosave') assert.equal(sample.http, 0)
  if (['auth-validate', 'auth-coincident', 'sheet-autosave-legitimate'].includes(sample.id))
    assert.equal(sample.http, 1)
  if (sample.id === 'combat-edit') assert.equal(sample.rpc, 1)
}
const isTitle = sample => sample.id === 'combat-edit'
assert.deepEqual(
  [before.sql.find(isTitle).inserted, before.sql.find(isTitle).updated, before.sql.find(isTitle).deleted],
  [18, 1, 18]
)
assert.deepEqual(
  [after.sql.find(isTitle).inserted, after.sql.find(isTitle).updated, after.sql.find(isTitle).deleted],
  [0, 1, 0]
)

const regressionOverrides = {}
for (const {id, role, http} of after.client.filter(sample => sample.id === 'sheet-autosave')) {
  assert.equal(http, 0)
  regressionOverrides[[id, role, 'três alterações antes de flush'].join('|')] = {
    methods: {},
    statuses: {},
    requestBodyBytes: 0,
    responseBodyBytes: 0,
    realtime: {},
    realtimeInjectedPayloadBytes: 0,
    endpoints: {},
    repeatedReadAttempts: 0,
  }
}

if (record) {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'))
  const matrix = (await readFile(matrixPath, 'utf8')).trimEnd().split(/\r?\n/)
  const columns = matrix[0].split(',').map(field => field.slice(1, -1))
  const historical = matrix.slice(1).filter(line => !line.includes('Fase 1 / '))
  const labels = {
    'sheet-autosave': ['Ficha de personagem', 'Executar autosave', 'src/lib/sheet-write-coordinator.js'],
    'sheet-autosave-legitimate': [
      'Ficha de personagem',
      'Confirmar autosave com alteração',
      'src/lib/character-repository.js',
    ],
    'auth-validate': ['Autenticação e navegação', 'Validar conta', 'src/lib/managed-account-check.js'],
    'auth-coincident': ['Autenticação e navegação', 'Conciliar gatilhos de validação', 'src/context/AuthContext.jsx'],
    'combat-edit': ['Combate', 'Editar título', 'supabase/migrations/20261210121000_encounter_title_only_update.sql'],
    'combat-edit-noop': [
      'Combate',
      'Reenviar título e composição equivalentes',
      'supabase/migrations/20261210121000_encounter_title_only_update.sql',
    ],
    'combat-edit-composition': [
      'Combate',
      'Editar composição',
      'supabase/migrations/20261210121000_encounter_title_only_update.sql',
    ],
  }
  const rows = []
  const append = (sample, version, layer, fields) => {
    const [modulo, acao, arquivos] = labels[sample.id]
    rows.push({
      modulo,
      acao,
      id: sample.id,
      papel: sample.role,
      cenario: 'Fase 1 / ' + version + ' / ' + layer + ' / ' + sample.scenario,
      arquivos,
      latencia_ms: sample.elapsedMs,
      classificacao: 'Medido em ambiente local',
      ...fields,
    })
  }
  for (const [version, data] of [
    ['antes', before],
    ['depois', after],
  ]) {
    for (const s of data.client)
      append(s, version, 'adaptador', {
        http_total: s.http,
        rest: s.rest,
        rpc: s.rpc,
        auth_http: s.auth,
        get: s.methods.GET ?? 0,
        patch: s.methods.PATCH ?? 0,
        post: s.methods.POST ?? 0,
        json_bytes: s.jsonBytes,
        corpos_http_enviados_bytes: s.inputBytes,
        corpos_http_recebidos_bytes: s.outputBytes,
        nota: 'SDK real com transporte sintético. Corpos sem compressão e cabeçalhos.',
      })
    for (const s of data.sql)
      append(s, version, 'SQL', {
        sql_comandos_observados: s.topLevelSql,
        sql_scans_observados: s.scans,
        sql_linhas_retornadas: s.rowsReturned,
        sql_linhas_inseridas: s.inserted,
        sql_linhas_atualizadas: s.updated,
        sql_linhas_excluidas: s.deleted,
        sql_json_bytes: s.rowJsonBytes,
        nota: `PGlite local. ${s.publishedRowChanges} mutações em tabelas publicadas. Entregas Realtime indisponíveis.`,
      })
  }
  const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"'
  await writeFile(
    matrixPath,
    [matrix[0], ...historical, ...rows.map(row => columns.map(key => quote(row[key])).join(','))].join('\n') + '\n'
  )
  baseline.phase1Comparison = {
    referenceCommit: base,
    measurement: 'Fixtures locais. Realtime e Egress faturado indisponíveis.',
    before,
    after,
    regressionOverrides,
    matrixRowsAdded: rows.length,
  }
  await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + '\n')
}

console.log(JSON.stringify({before, after}, null, 2))
