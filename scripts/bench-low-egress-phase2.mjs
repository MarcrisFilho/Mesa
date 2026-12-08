import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile, writeFile} from 'node:fs/promises'
import {createServer, request} from 'node:http'
import {gzipSync, gunzipSync} from 'node:zlib'
import {QueryClient} from '@tanstack/react-query'
import {captureLocalSql} from './lib/action-audit-sql.mjs'
import {fixtureId as id} from './lib/action-audit-fixture.mjs'
import {cacheTime} from '../src/lib/query-cache.js'
import {
  campaignCreatureFields,
  campaignRosterFields,
  entitySecretFields,
  narrativeNpcFields,
  officialItemFields,
} from '../src/lib/mesa-queries.js'
import {filterOfficialItems, officialItemDetails} from '../src/domain/rules/official-item.js'
import {orderInitiatives} from '../src/lib/encounters.js'

const referenceCommit = 'b5979b6'
const record = process.argv[2] === '--record'
if (process.argv.slice(2).length !== (record ? 1 : 0)) throw Error('Use sem argumentos ou passe --record.')
const json = value => Buffer.from(JSON.stringify(value))
const total = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0)
const rounded = ms => Number(ms.toFixed(2))
function median(rows, key) {
  const values = rows.map(row => row[key]).sort((a, b) => a - b)
  const middle = (values.length - 1) / 2
  return rounded((values[Math.floor(middle)] + values[Math.ceil(middle)]) / 2)
}
const base64 = value =>
  Array.isArray(value)
    ? value.reduce((sum, row) => sum + base64(row), 0)
    : value && typeof value === 'object'
      ? Object.entries(value).reduce(
          (sum, [key, data]) => sum + (key === 'thumbnail_data' ? (data?.length ?? 0) : base64(data)),
          0
        )
      : 0

function send(url, method, payload) {
  return new Promise((resolve, reject) => {
    const body = payload && json(payload)
    const headers = {
      'accept-encoding': 'gzip',
      ...(body && {'content-type': 'application/json', 'content-length': body.length}),
    }
    const req = request(url, {method, agent: false, headers}, res => {
      const socket = res.socket
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () => {
        const response = Buffer.concat(chunks)
        if (res.statusCode !== 200) return reject(new Error(response.toString()))
        const decoded = gunzipSync(response)
        resolve({
          value: JSON.parse(decoded),
          wireBytes: socket.bytesRead + socket.bytesWritten,
          sentBodyBytes: body?.length ?? 0,
          bodyBytes: response.length,
          jsonBytes: decoded.length,
          sqlMs: Number(res.headers['x-sql-ms']),
          sqlRows: Number(res.headers['x-sql-rows']),
          sqlStatements: 1,
        })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

const result = await captureLocalSql({
  phase2: async ({db, as, rpc, measure, samples, campaign, sheet, teams}) => {
    const creatureIds = Array.from({length: 6}, (_, i) => id(700 + i))
    const assetIds = Array.from({length: 8}, (_, i) => id(800 + i))
    const npcIds = Array.from({length: 4}, (_, i) => id(820 + i))
    const encounter = id(250)
    await as('authenticated', 1)
    await rpc('public.save_encounter_v2($1,$2,null,$3,$4::jsonb)', [
      campaign,
      encounter,
      'Fixture Fase 2',
      JSON.stringify(teams),
    ])
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub','',false)")
    await db.query("update public.campaign_encounters set status='waiting' where id=$1", [encounter])
    await db.query('update public.encounter_participants set initiative_total=24,turn_order=1 where id=$1', [id(305)])
    await db.query(
      "insert into public.characters(id,owner_id,name,sheet_data) values($1,$2,'Ficha pessoal do mestre',$3)",
      [id(89), id(1), sheet]
    )
    for (const [i, creature] of creatureIds.entries()) {
      await db.query(
        "insert into public.campaign_characters(id,campaign_id,kind,name,sheet_data) values($1,$2,'creature',$3,$4)",
        [creature, campaign, 'Criatura ' + i, sheet]
      )
      await db.query('insert into public.entity_secrets(campaign_character_id,notes) values($1,$2)', [
        creature,
        'Nota do mestre ' + i,
      ])
    }
    const thumbnails = assetIds.map((_, i) =>
      Buffer.concat(
        Array.from({length: 288}, (_unused, k) =>
          createHash('sha256')
            .update(i + ':' + k)
            .digest()
        )
      ).toString('base64')
    )
    for (const [i, asset] of assetIds.entries()) {
      await db.query(
        "insert into public.media_assets(id,uploaded_by,campaign_id,slot,mime_type,byte_size,thumbnail_data) values($1,$2,$3,$4,'image/webp',25000,$5)",
        [asset, id(1), campaign, i % 2 ? 'token' : 'portrait', thumbnails[i]]
      )
    }
    await as('authenticated', 1)
    await db.exec('reset role')
    for (const [i, npc] of npcIds.entries())
      await db.query(
        'insert into public.narrative_npcs(id,campaign_id,name,portrait_asset_id,token_asset_id) values($1,$2,$3,$4,$5)',
        [npc, campaign, 'NPC narrativo ' + i, assetIds[i * 2], assetIds[i * 2 + 1]]
      )
    const fromCatalog = ' from public.official_items order by name'
    const fromLinks = ' from public.campaign_characters where campaign_id=$1'
    const fromNpc = ' from public.narrative_npcs where campaign_id=$1'
    const linksFields =
      'id,campaign_id,owner_id,kind,name,notes,sheet_data,revision,link_state,source_character_id,source_creation_id,created_at,updated_at'
    const spec = {
      catalogOld: () => ['select *' + fromCatalog],
      catalog: () => ['select ' + officialItemFields + fromCatalog],
      catalogIndex: () => [
        "select id,section,subgroup,name,jsonb_strip_nulls(jsonb_build_object('categoria',data->'categoria','espacos',data->'espacos','dano',data->'dano','critico',data->'critico','alcance',data->'alcance','defesa_bonus',data->'defesa_bonus','maldicoes_equivalentes',data->'maldicoes_equivalentes')) as data" +
          fromCatalog,
      ],
      catalogDetails: (_actor, parameter) => [
        'select id,data from public.official_items where id=any($1::text[])',
        [parameter.split(',')],
      ],
      campaign: () => ['select * from public.campaigns where id=$1', [campaign]],
      overview: () => ['select ' + campaignRosterFields + fromLinks + ' order by created_at', [campaign]],
      members: () => ['select * from public.list_campaign_participants($1)', [campaign], 'list_campaign_participants'],
      links: () => ['select ' + linksFields + fromLinks + ' order by created_at', [campaign]],
      originals: (_actor, parameter) => [
        'select * from public.characters where id=any($1::uuid[])',
        [parameter.split(',')],
      ],
      creatures: () => [
        'select ' + campaignCreatureFields + fromLinks + " and kind in ('creature','other') order by created_at",
        [campaign],
      ],
      secretOld: (_actor, parameter) => [
        'select * from public.entity_secrets where campaign_character_id=$1',
        [parameter],
      ],
      secret: (_actor, parameter) => [
        'select ' + entitySecretFields + ' from public.entity_secrets where campaign_character_id=$1',
        [parameter],
      ],
      npcOld: () => ['select *' + fromNpc + ' order by created_at desc', [campaign]],
      npcTabletop: () => ['select ' + narrativeNpcFields + fromNpc, [campaign]],
      npc: () => ['select ' + narrativeNpcFields + fromNpc + ' order by created_at desc', [campaign]],
      media: (_actor, parameter) => [
        'select id,object_path,mime_type,byte_size,thumbnail_data from public.media_assets where id=any($1::uuid[])',
        [parameter.split(',')],
      ],
      personal: actor => ['select id,name from public.characters where owner_id=$1 order by name', [id(actor)]],
      library: actor => [
        "select id,name,concept,ruleset,created_at,revision,sheet_data->'modules'->'mesa_editor_v1'->>'portrait_asset_id' as portrait_asset_id from public.characters where owner_id=$1 order by created_at desc",
        [id(actor)],
      ],
      sheet: actor =>
        actor === 1
          ? ['select * from public.campaign_characters where id=$1', [creatureIds[0]]]
          : ['select * from public.characters where id=$1', [id(88 + actor)]],
      combat: () => ['select public.read_encounter_v2($1) as value', [campaign], 'read_encounter_v2'],
      copy: actor => [
        'select public.copy_personal_character_as_npc($1,$2,$3) as value',
        [campaign, id(89), id(890 + actor)],
        'copy_personal_character_as_npc',
        true,
      ],
    }
    let queue = Promise.resolve()
    const server = createServer((req, res) => {
      req.resume()
      const [, actorText, key, param] = new URL(req.url, 'http://localhost').pathname.split('/')
      const actor = Number(actorText)
      const run = async () => {
        const [sql, params, rpcName, rollback] = spec[key](actor, decodeURIComponent(param ?? ''))
        assert.equal(req.method, rpcName ? 'POST' : 'GET')
        const output = await measure(
          {id: key, scenario: 'loopback', actor, role: actor === 1 ? 'mestre' : 'jogador', rpcName, rollback},
          sql,
          params
        )
        const sample = samples.at(-1),
          rows = output.rows
        const body = gzipSync(
          json(rpcName && rows[0] && Object.keys(rows[0]).join() === 'value' ? rows[0].value : rows)
        )
        res.writeHead(200, {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'content-length': body.length,
          'x-sql-ms': sample.elapsedMs.toFixed(3).padStart(9, '0'),
          'x-sql-rows': String(sample.rowsReturned).padStart(4, '0'),
        })
        res.end(body)
      }
      queue = queue.then(run).catch(error => {
        res.writeHead(500)
        res.end(error.cause?.message ?? error.message)
      })
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const url = 'http://127.0.0.1:' + server.address().port
    const results = []
    const labels = {
      'inventory-mine-no-catalog': [
        'Inventário',
        'Meus Itens sem abrir catálogo',
        'src/components/character/ContentPanel.jsx',
      ],
      'inventory-catalog': [
        'Inventário',
        'Abrir Itens, buscar e abrir dez detalhes',
        'src/components/character/ContentPanel.jsx',
      ],
      'campaign-creatures': ['Campanha', 'Criaturas com segredos fechados', 'src/pages/CampaignPage.jsx'],
      'campaign-creature-secret': ['Campanha', 'Criaturas e abertura de um segredo', 'src/pages/CampaignPage.jsx'],
      'campaign-creature-secret-all': [
        'Campanha',
        'Criaturas e abertura dos seis segredos',
        'src/pages/CampaignPage.jsx',
      ],
      'campaign-creature-duplicate': [
        'Campanha',
        'Criaturas e leitura da origem para duplicar',
        'src/pages/CampaignPage.jsx',
      ],
      'campaign-roster': ['Campanha', 'Elenco hidratado e participantes', 'src/lib/campaign-character-links.js'],
      'npc-traverse': ['Tabletop', 'Tabletop → NPCs simples → retorno', 'src/components/npcs/NarrativeNpcPanel.jsx'],
      'npc-personal-closed': ['Campanha', 'NPCs com ficha, seletor fechado', 'src/components/npcs/FullNpcPanel.jsx'],
      'npc-personal-open': [
        'Campanha',
        'Seletor de ficha pessoal, Biblioteca fria',
        'src/components/npcs/FullNpcPanel.jsx',
      ],
      'npc-personal-reuse': [
        'Campanha',
        'Seletor com Biblioteca em cache e atribuição',
        'src/components/npcs/FullNpcPanel.jsx',
      ],
      'sheet-open': ['Ficha', 'Abrir ficha completa', 'src/lib/mesa-queries.js'],
      'combat-open': [
        'Combate',
        'Painel de combate e ordem de iniciativa',
        'src/components/encounters/useTabletopEncounter.js',
      ],
    }
    const masterOnly = new Set([
      'campaign-creatures',
      'campaign-creature-secret',
      'campaign-creature-secret-all',
      'campaign-creature-duplicate',
      'npc-personal-open',
      'npc-personal-closed',
      'npc-personal-reuse',
    ])
    try {
      for (const [population, actors] of [
        ['1 mestre', [1]],
        ['1 jogador', [2]],
        ['6 contas', [1, 2, 3, 4, 5, 6]],
      ]) {
        for (const action of Object.keys(labels)) {
          if (masterOnly.has(action) && !actors.includes(1)) continue
          for (const before of [true, false]) {
            const version = before ? 'antes' : 'depois'
            const sessions = actors.map(actor => ({
              actor,
              role: actor === 1 ? 'mestre' : 'jogador',
              cache: new QueryClient({defaultOptions: {queries: {gcTime: Infinity, retry: false}}}),
            }))
            async function execute(session, temperature) {
              const {actor, role, cache} = session
              const start = performance.now()
              const requests = [],
                seen = new Set()
              let hits = 0
              const get = async (key, {rpc = false, param = '', ttl = 0, fresh = false} = {}) => {
                const requestId = [key, param].join(':')
                const queryKey = [key, param]
                const load = async () => {
                  const duplicate = seen.has(requestId)
                  seen.add(requestId)
                  const payload =
                    key === 'copy'
                      ? {p_campaign_id: campaign, p_character_id: id(89), p_command_id: id(890 + actor)}
                      : rpc
                        ? {p_campaign: campaign}
                        : undefined
                  const response = await send(
                    url + '/' + actor + '/' + key + '/' + encodeURIComponent(param),
                    rpc ? 'POST' : 'GET',
                    payload
                  )
                  requests.push({
                    key,
                    method: rpc ? 'POST' : 'GET',
                    duplicate,
                    base64Bytes: base64(response.value),
                    ...response,
                  })
                  return response.value
                }
                if (!ttl) return load()
                if (!fresh && cache.getQueryData(queryKey) !== undefined) hits++
                return cache.fetchQuery({queryKey, queryFn: load, staleTime: fresh ? 0 : ttl})
              }
              const catalog = () => get(before ? 'catalogOld' : 'catalog', {ttl: cacheTime.catalog})
              const creatures = (fresh = false) => get(before ? 'links' : 'creatures', {ttl: cacheTime.sheet, fresh})
              const overview = (fresh = false) => get('overview', {ttl: cacheTime.sheet, fresh})
              const members = (fresh = false) => get('members', {rpc: true, ttl: cacheTime.campaign, fresh})
              const tabletopNpcs = () => get(before ? 'npcTabletop' : 'npc', {ttl: cacheTime.campaign})
              if (!masterOnly.has(action) || actor === 1) {
                if (action === 'inventory-mine-no-catalog' && before) await catalog()
                if (action === 'inventory-catalog') {
                  const items = await catalog()
                  assert.equal(items.length, 106)
                  assert.ok(filterOfficialItems(items, 'Armas', '', 'pistola').length)
                  for (const row of items.slice(0, 10)) assert.ok(officialItemDetails(row.data).length)
                }
                if (action.startsWith('campaign-creature')) {
                  await Promise.all([overview(), members()])
                  const entries = (await creatures()).filter(row => ['creature', 'other'].includes(row.kind))
                  assert.equal(entries.length, 6)
                  const count = before || action.endsWith('-all') ? 6 : action.endsWith('-secret') ? 1 : 0
                  const notes = await Promise.all(
                    entries.slice(0, count).map(row => get(before ? 'secretOld' : 'secret', {param: row.id}))
                  )
                  assert.ok(notes.every(records => records[0].notes.startsWith('Nota do mestre')))
                  if (action === 'campaign-creature-duplicate') {
                    const original = before ? entries.find(row => row.id === creatureIds[0]) : (await get('sheet'))[0]
                    assert.deepEqual(original.sheet_data, sheet)
                    // The unchanged INSERT is outside this read comparison. Account for the normal refresh.
                    await get('campaign')
                    await Promise.all([overview(true), members(true)])
                    await creatures(true)
                  }
                }
                if (action === 'campaign-roster') {
                  const [links] = await Promise.all([get('links', {ttl: cacheTime.sheet}), members()])
                  const ids = [...new Set(links.map(row => row.source_character_id).filter(Boolean))]
                  if (ids.length) await get('originals', {param: ids.join(','), ttl: cacheTime.sheet})
                }
                if (action === 'npc-traverse') {
                  const first = await tabletopNpcs()
                  assert.equal(first.length, actor === 1 ? 4 : 0)
                  if (actor === 1) {
                    const rows = before ? await get('npcOld') : await tabletopNpcs()
                    assert.equal(rows.length, 4)
                    const ids = [...new Set(rows.flatMap(row => [row.portrait_asset_id, row.token_asset_id]))].sort()
                    await get('media', {param: ids.join(','), ttl: 60_000})
                  }
                  await tabletopNpcs()
                }
                if (action === 'npc-personal-closed' && before) await get('personal')
                if (action === 'npc-personal-open') assert.equal((await get('personal')).length, 1)
                if (action === 'npc-personal-reuse') {
                  if (temperature === 'frio') session.library = await get('library', {ttl: cacheTime.library})
                  if (!before) hits++
                  const options = before ? await get('personal') : session.library
                  assert.equal(options[0].id, id(89))
                  if (temperature === 'frio') assert.ok(await get('copy', {rpc: true}))
                }
                if (action === 'sheet-open') assert.equal((await get('sheet', {ttl: cacheTime.sheet})).length, 1)
                if (action === 'combat-open') {
                  const {encounter: active} = await get('combat', {rpc: true})
                  assert.ok(active.participants.length >= 5)
                  if (actor === 1) assert.equal(orderInitiatives(active.participants)[0].id, id(305))
                  else assert.ok(active.participants.every(row => !Object.hasOwn(row, 'initiative_total')))
                }
              }
              const row = {
                action,
                version,
                population,
                temperature,
                actor,
                role,
                applicable: !masterOnly.has(action) || actor === 1,
                http: requests.length,
                get: requests.filter(req => req.method === 'GET').length,
                rpc: requests.filter(req => req.method === 'POST').length,
                sql: total(requests, 'sqlStatements'),
                sqlRows: total(requests, 'sqlRows'),
                sqlMs: rounded(total(requests, 'sqlMs')),
                jsonBytes: total(requests, 'jsonBytes'),
                base64Bytes: total(requests, 'base64Bytes'),
                bodyBytes: total(requests, 'bodyBytes'),
                sentBodyBytes: total(requests, 'sentBodyBytes'),
                wireBytes: total(requests, 'wireBytes'),
                hits,
                refetches: requests.filter(req => req.duplicate || (temperature === 'quente' && req.key !== 'copy'))
                  .length,
                masterSecretQueries: requests.filter(req => req.key.startsWith('secret')).length,
                elapsedMs: rounded(performance.now() - start),
              }
              return row
            }
            try {
              for (const temperature of ['frio', 'quente'])
                results.push(...(await Promise.all(sessions.map(session => execute(session, temperature)))))
            } finally {
              for (const {cache} of sessions) cache.clear()
            }
          }
        }
      }
      const read = (key, param = '') => send(url + '/1/' + key + '/' + encodeURIComponent(param), 'GET')
      const profile = responses => ({
        http: responses.length,
        jsonBytes: total(responses, 'jsonBytes'),
        wireBytes: total(responses, 'wireBytes'),
        base64Bytes: responses.reduce((sum, response) => sum + base64(response.value), 0),
      })
      const catalog = await read('catalog')
      const index = await read('catalogIndex')
      const items = index.value.map(({id}) => id)
      const sequentialDetails = await Promise.all(items.slice(0, 10).map(item => read('catalogDetails', item)))
      const groupedDetails = await read('catalogDetails', items.slice(0, 10).join(','))
      const allDetails = await read('catalogDetails', items.join(','))
      const npc = await read('npc')
      const portraits = await read('media', assetIds.filter((_, i) => i % 2 === 0).join(','))
      const firstToken = await read('media', assetIds[1])
      const tokens = await read('media', assetIds.filter((_, i) => i % 2 === 1).join(','))
      const allMedia = await read('media', assetIds.join(','))
      const alternatives = {
        catalog: {
          included: profile([catalog]),
          indexOnly: profile([index]),
          tenSequential: profile([index, ...sequentialDetails]),
          tenGrouped: profile([index, groupedDetails]),
          allGrouped: profile([index, allDetails]),
        },
        narrativeNpcMedia: {
          included: profile([npc, allMedia]),
          portraitsOnly: profile([npc, portraits]),
          oneEditor: profile([npc, portraits, firstToken]),
          allEditorsGrouped: profile([npc, portraits, tokens]),
        },
      }
      assert.ok(alternatives.catalog.allGrouped.wireBytes > alternatives.catalog.included.wireBytes)
      assert.ok(
        alternatives.narrativeNpcMedia.allEditorsGrouped.wireBytes > alternatives.narrativeNpcMedia.included.wireBytes
      )
      const invisible = await send(url + '/2/secret/' + creatureIds[0], 'GET')
      assert.deepEqual(invisible.value, [])
      assert.deepEqual((await send(url + '/2/creatures', 'GET')).value, [])
      assert.deepEqual((await send(url + '/2/media/' + assetIds.join(','), 'GET')).value, [])

      const prior = new Map(
        results
          .filter(row => row.version === 'antes')
          .map(row => [JSON.stringify([row.action, row.population, row.temperature, row.actor]), row])
      )
      for (const row of results.filter(row => row.version === 'depois')) {
        const old = prior.get(JSON.stringify([row.action, row.population, row.temperature, row.actor]))
        for (const field of ['http', 'sql', 'jsonBytes', 'wireBytes', 'base64Bytes'])
          assert.ok(
            row[field] <= old[field],
            [row.action, row.population, row.temperature, field, old[field], row[field]].join(' ')
          )
      }
      const catalogOld = results.find(
        row => row.action === 'inventory-catalog' && row.version === 'antes' && row.temperature === 'frio'
      )
      assert.equal(catalogOld.sqlRows, 106)
      assert.equal(catalogOld.jsonBytes, 70859)
      const catalogNew = results.find(
        row => row.action === 'inventory-catalog' && row.version === 'depois' && row.temperature === 'frio'
      )
      assert.ok(catalogNew.jsonBytes < catalogOld.jsonBytes)
      assert.ok(
        results
          .filter(row => row.version === 'depois' && row.action === 'campaign-creatures')
          .every(row => !row.masterSecretQueries)
      )
      return {results, labels, alternatives}
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  },
})

const {results, labels, alternatives} = result
const groups = new Map()
for (const row of results) {
  const columns = ['action', 'population', 'temperature', 'version']
  const key = JSON.stringify(columns.map(column => row[column]))
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(row)
}
const fields = [
  'http',
  'get',
  'rpc',
  'sql',
  'sqlRows',
  'sqlMs',
  'jsonBytes',
  'base64Bytes',
  'bodyBytes',
  'sentBodyBytes',
  'wireBytes',
  'hits',
  'refetches',
  'masterSecretQueries',
]
const summaries = [...groups.values()].map(group => {
  const [{action, population, temperature, version}] = group
  return {
    action,
    population,
    temperature,
    version,
    users: group.length,
    ...Object.fromEntries(fields.map(key => [key, rounded(total(group, key))])),
    medianMs: median(
      group.filter(row => row.applicable),
      'elapsedMs'
    ),
  }
})
if (record) {
  const basePath = new URL('../docs/performance/NETWORK_BASELINE.json', import.meta.url)
  const matrixPath = new URL('../docs/performance/ACTION_NETWORK_COSTS.csv', import.meta.url)
  const baseline = JSON.parse(await readFile(basePath, 'utf8'))
  const [header, ...previous] = (await readFile(matrixPath, 'utf8')).trimEnd().split(/\r?\n/)
  const columns = header.split(',').map(key => key.slice(1, -1))
  const quote = value => '"' + String(value ?? '').replaceAll('"', '""') + '"'
  const rows = summaries.map(row => {
    const [modulo, acao, arquivos] = labels[row.action]
    const values = {
      modulo,
      acao,
      arquivos,
      id: row.action,
      papel: row.population,
      cenario: ['Fase 2', row.version, row.temperature].join(' / '),
      http_total: row.http,
      get: row.get,
      post: row.rpc,
      rest: row.get,
      rpc: row.rpc,
      http_200: row.http,
      erros: 0,
      sql_comandos_observados: row.sql,
      sql_linhas_retornadas: row.sqlRows,
      json_bytes: row.jsonBytes,
      corpos_http_recebidos_bytes: row.bodyBytes,
      corpos_http_enviados_bytes: row.sentBodyBytes,
      transferencia_total_observavel_bytes: row.wireBytes,
      latencia_ms: row.medianMs,
      cache: row.hits + ' reutilizações TanStack',
      operacoes_redundantes: row.refetches,
      classificacao: 'Medido em ambiente local',
      nota:
        'Fluxo dirigido em loopback HTTP com gzip e SQL PGlite sob RLS. Base64: ' +
        row.base64Bytes +
        ' B dentro do JSON. Latência mediana entre contas no ensaio, não hospedada. Vizinhança invariável do fluxo excluída.',
    }
    return columns.map(key => quote(values[key])).join(',')
  })
  await writeFile(
    matrixPath,
    [header, ...previous.filter(line => !line.includes('Fase 2 / ')), ...rows].join('\n') + '\n'
  )
  baseline.phase2Comparison = {
    referenceCommit,
    matrixRowsAdded: rows.length,
    actionScenarios: Object.keys(labels).length,
    measuredActionIds: Object.keys(labels),
    measurement: 'HTTP loopback com gzip, RLS de PGlite, caches TanStack independentes. Sem tráfego remoto.',
    boundaries: [
      'Fluxos dirigidos com os mesmos fixtures antes e depois. RPC de atribuição revertida na fixture. A vizinhança invariável fica fora da comparação.',
      'Bytes de socket incluem cabeçalhos e corpos HTTP nos dois sentidos, em loopback sem TLS, sem WebSocket e sem Egress faturado.',
      'Latência local é descritiva, com uma passagem por papel e temperatura. Seis contas concorrentes têm SQL serializado no mesmo PGlite.',
      'Os comandos SQL contados são de nível superior. Retornos de RPC escalares contam como uma linha SQL.',
      'Revisita quente é retorno na mesma sessão antes dos TTLs; uma montagem nova é simulada. Sem perfil de foco, reconexão ou layout de navegador.',
    ],
    authorization: [
      'Jogador não leu segredos, criaturas nem oito imagens privadas no fixture.',
      'Atributos de ordem de iniciativa exclusivos do mestre não constaram da projeção do jogador.',
    ],
    summaries,
    byActor: results,
    alternatives,
  }
  await writeFile(basePath, JSON.stringify(baseline, null, 2) + '\n')
}
console.table(
  summaries
    .filter(row => row.temperature === 'frio' && row.population === '6 contas')
    .map(({action, version, http, sql, jsonBytes, base64Bytes, wireBytes, medianMs}) => ({
      action,
      version,
      http,
      sql,
      jsonBytes,
      base64Bytes,
      wireBytes,
      medianMs,
    }))
)
console.log(JSON.stringify(alternatives))
