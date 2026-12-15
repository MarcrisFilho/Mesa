import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import {
  cacheKey,
  dropCampaignAccess,
  fetchCached,
  guardedQuery,
  queryClient,
  revisionedQuery,
  setQueryIdentity,
  setRevisionedRow,
} from '../src/lib/query-cache.js'
import {
  campaignCreatureFields,
  campaignCreaturesQuery,
  campaignEntitiesQuery,
  contentModelsQuery,
  entitySecretQuery,
  libraryQuery,
  narrativeNpcsQuery,
  personalCharacterOptionsQuery,
  sheetQuery,
} from '../src/lib/mesa-queries.js'
import {createCharacterRepository, RevisionConflict} from '../src/lib/character-repository.js'

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
queryClient.setDefaultOptions({queries: {gcTime: 0, retry: false}})
after(() => queryClient.clear())
test('consultas simultâneas e navegação repetida compartilham uma leitura; troca de conta limpa o cache', async () => {
  const scope = 'cache-user-a'
  setQueryIdentity(scope)
  let requests = 0
  const options = {
    queryKey: cacheKey.catalog(scope, 'official_items'),
    staleTime: 30_000,
    queryFn: guardedQuery(scope, async () => {
      requests++
      await delay(12)
      return [{id: 'item'}]
    }),
  }
  const [first, second] = await Promise.all([fetchCached(options), fetchCached(options)])
  assert.deepEqual(first, second)
  assert.equal(requests, 1)
  await fetchCached(options)
  assert.equal(requests, 1)
  setQueryIdentity('cache-user-b')
  assert.equal(queryClient.getQueryData(options.queryKey), undefined)
})

test('resposta pendente de outra conta não repovoa dados privados', async () => {
  const scope = 'old-account'
  setQueryIdentity(scope)
  const key = cacheKey.catalog(scope, 'official_rituals')
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const pending = fetchCached({
    queryKey: key,
    staleTime: 30_000,
    queryFn: guardedQuery(scope, async () => {
      await gate
      return [{id: 'private'}]
    }),
  })
  await delay(2)
  setQueryIdentity('new-account')
  release()
  await pending.catch(() => {})
  assert.equal(queryClient.getQueryData(key), undefined)
})

test('resposta antiga não substitui revisão recebida pelo Realtime', async () => {
  const scope = 'cache-concurrency'
  setQueryIdentity(scope)
  const key = cacheKey.sheet(scope, 'characters', 'sheet-a')
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const pending = fetchCached(
    revisionedQuery(scope, key, 0, async () => {
      await gate
      return {id: 'sheet-a', revision: 1, name: 'Antigo'}
    })
  )
  await delay(2)
  setRevisionedRow(key, {id: 'sheet-a', revision: 2, name: 'Novo'})
  release()
  await pending.catch(() => {})
  assert.deepEqual(queryClient.getQueryData(key), {id: 'sheet-a', revision: 2, name: 'Novo'})
})

test('carregamento de ficha usa o cache sem cancelar a própria consulta', async () => {
  const scope = 'cache-sheet'
  setQueryIdentity(scope)
  let requests = 0
  const row = {id: 'sheet-b', revision: 1, name: 'Agente'}
  const client = {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        abortSignal: () => query,
        single: async () => {
          requests++
          await delay(4)
          return {data: row, error: null}
        },
      }
      return query
    },
  }
  assert.deepEqual(await fetchCached(sheetQuery(client, scope, 'characters', row.id)), row)
  assert.deepEqual(await fetchCached(sheetQuery(client, scope, 'characters', row.id)), row)
  assert.equal(requests, 1)
})

test('confirmação reduzida mantém ficha autoritativa e metadados no cache sem GET', async () => {
  const scope = 'cache-save-projection'
  setQueryIdentity(scope)
  for (const [table, textField] of [
    ['characters', 'concept'],
    ['campaign_characters', 'notes'],
  ]) {
    const prior = {
      id: 'fixture',
      owner_id: 'owner',
      created_at: 'creation',
      revision: 9,
      [textField]: 'texto',
      sheet_data: {pv: 9},
    }
    const data = {
      id: prior.id,
      name: 'Nome confirmado',
      revision: 10,
      updated_at: 'server',
      [textField]: 'Texto confirmado',
      sheet_data: {pv: 8},
    }
    let response = data,
      writes = 0
    const client = {
      from(actual) {
        assert.equal(actual, table)
        const filters = []
        const query = {
          update(value) {
            assert.equal(value.name, 'Nome enviado')
            writes++
            return query
          },
          eq(column, value) {
            filters.push([column, value])
            return query
          },
          select(fields) {
            assert.equal(fields, `id,revision,updated_at,name,${textField},sheet_data`)
            return query
          },
          async maybeSingle() {
            assert.deepEqual(filters, [
              ['id', prior.id],
              ['revision', prior.revision],
            ])
            return {data: response, error: null}
          },
        }
        return query
      },
    }
    const repository = createCharacterRepository(client)
    const saved = await repository.save(table, prior, {name: 'Nome enviado'})
    const key = cacheKey.sheet(scope, table, prior.id)
    assert.deepEqual(saved, {...prior, ...data})
    assert.deepEqual(queryClient.getQueryData(key), saved)
    assert.equal(writes, 1)
    response = null
    await assert.rejects(repository.save(table, prior, {name: 'Nome enviado'}), RevisionConflict)
    assert.deepEqual(queryClient.getQueryData(key), saved)
  }
})

test('projeção da biblioteca preserva o retrato e nunca preenche o cache de edição', async () => {
  const scope = 'cache-cards'
  setQueryIdentity(scope)
  const card = {id: 'a', name: 'Agente', revision: 3, portrait_asset_id: 'portrait'}
  const full = {...card, owner_id: 'player', sheet_data: {identity: {nex: 5}, resources: {pv: {current: 12}}}}
  let fullReads = 0
  const client = {
    from(table) {
      const query = {
        select(fields) {
          if (table === 'characters' && fields !== '*') assert.match(fields, /portrait_asset_id:sheet_data/)
          return query
        },
        eq() {
          return query
        },
        order() {
          return query
        },
        abortSignal() {
          return query
        },
        single() {
          fullReads++
          return Promise.resolve({data: full, error: null})
        },
        then(resolve) {
          return Promise.resolve({data: table === 'characters' ? [card] : [], error: null}).then(resolve)
        },
      }
      return query
    },
  }
  const library = await fetchCached(libraryQuery(client, scope, 'player', 'jogador'))
  assert.equal(library.characters[0].portrait_asset_id, 'portrait')
  assert.equal(library.characters[0].sheet_data, undefined)
  assert.equal(queryClient.getQueryData(cacheKey.sheet(scope, 'characters', 'a')), undefined)
  assert.deepEqual(await fetchCached(sheetQuery(client, scope, 'characters', 'a')), full)
  assert.equal(fullReads, 1)
})

test('seletor de NPC reaproveita somente a biblioteca pessoal válida do mesmo escopo', async () => {
  const scope = 'cache-npc-options'
  setQueryIdentity(scope)
  const library = cacheKey.library(scope, 'jogador')
  const reads = []
  const client = {
    from(table) {
      const query = {
        select(fields) {
          reads.push([table, fields])
          return query
        },
        eq(column, id) {
          reads.push([column, id])
          return query
        },
        order() {
          return query
        },
        abortSignal() {
          return query
        },
        then(resolve) {
          return Promise.resolve({data: [{id: 'authorized', name: 'Ficha atual'}], error: null}).then(resolve)
        },
      }
      return query
    },
  }
  queryClient.setQueryData(library, {
    characters: [{id: 'cached', name: 'Ficha em memória', concept: 'fora do seletor'}],
  })
  const options = personalCharacterOptionsQuery(client, scope, 'campaign', 'user')
  assert.deepEqual(await fetchCached(options), [{id: 'cached', name: 'Ficha em memória'}])
  assert.deepEqual(reads, [])
  await queryClient.invalidateQueries({queryKey: library, exact: true})
  assert.deepEqual(await fetchCached(options), [{id: 'authorized', name: 'Ficha atual'}])
  assert.deepEqual(reads, [
    ['characters', 'id,name'],
    ['owner_id', 'user'],
  ])
})

test('projeções de criaturas e NPCs e consulta explícita de segredo têm escopo revogável', async () => {
  const scope = 'cache-master-lists'
  setQueryIdentity(scope)
  const reads = []
  const client = {
    from(table) {
      const fields = {}
      const query = {
        select(value) {
          fields.projection = value
          return query
        },
        eq(column, value) {
          fields[column] = value
          return query
        },
        in(column, value) {
          fields[column] = value
          return query
        },
        order() {
          return query
        },
        abortSignal() {
          return query
        },
        then(resolve) {
          reads.push([table, fields])
          return Promise.resolve({data: [], error: null}).then(resolve)
        },
        async maybeSingle() {
          reads.push([table, fields])
          return {data: {id: 'secret', notes: 'text', revision: 1}, error: null}
        },
      }
      return query
    },
  }
  const creatures = campaignCreaturesQuery(client, scope, 'campaign')
  // Os cartões leem só caminhos curtos da ficha, nunca sheet_data inteiro.
  assert.match(campaignCreatureFields, /^id,name,kind,source_creation_id,/)
  assert.ok(campaignCreatureFields.split(',').every(field => field !== 'sheet_data'))
  const npc = narrativeNpcsQuery(client, scope, 'campaign')
  const secret = entitySecretQuery(client, scope, 'campaign', 'creature')
  await Promise.all([fetchCached(creatures), fetchCached(npc), fetchCached(npc)])
  assert.deepEqual(reads, [
    ['campaign_characters', {projection: campaignCreatureFields, campaign_id: 'campaign', kind: ['creature', 'other']}],
    [
      'narrative_npcs',
      {projection: 'id,campaign_id,name,portrait_asset_id,token_asset_id,revision', campaign_id: 'campaign'},
    ],
  ])
  assert.deepEqual(await fetchCached(secret), {id: 'secret', notes: 'text', revision: 1})
  assert.deepEqual(reads.at(-1), [
    'entity_secrets',
    {projection: 'id,notes,revision', campaign_character_id: 'creature'},
  ])
  dropCampaignAccess(scope, 'campaign', 'user')
  for (const options of [creatures, npc, secret]) assert.equal(queryClient.getQueryData(options.queryKey), undefined)
})

test('três painéis compartilham modelos de conteúdo e recarga explícita consulta o servidor', async () => {
  const scope = 'cache-models'
  setQueryIdentity(scope)
  let requests = 0
  const client = {
    from: () => {
      const query = {
        select: () => query,
        order: () => query,
        eq: () => query,
        is: () => query,
        abortSignal: () => query,
        then(resolve, reject) {
          requests++
          return delay(4)
            .then(() => ({data: [{id: 'model'}], error: null}))
            .then(resolve, reject)
        },
      }
      return query
    },
  }
  const options = contentModelsQuery(client, scope, 'campaign-a')
  await Promise.all([fetchCached(options), fetchCached(options), fetchCached(options)])
  assert.equal(requests, 1)
  await fetchCached(options, {fresh: true})
  assert.equal(requests, 2)
})

test('hidratação do elenco agrupa originais, deduplica IDs e reutiliza o cache válido', async () => {
  const scope = 'cache-cast'
  setQueryIdentity(scope)
  const originals = Array.from({length: 5}, (_, index) => ({
    id: 'sheet-' + index,
    owner_id: 'player-' + index,
    name: 'Agente ' + index,
    revision: 2,
  }))
  const links = [...originals, originals[0]].map((row, index) => ({
    id: 'link-' + index,
    campaign_id: 'campaign-a',
    owner_id: row.owner_id,
    kind: 'player_character',
    link_state: 'live',
    source_character_id: row.id,
  }))
  const requests = []
  const client = {
    from(table) {
      const query = {
        select() {
          return query
        },
        eq() {
          return query
        },
        order() {
          return query
        },
        abortSignal() {
          return query
        },
        in(column, ids) {
          assert.equal(table, 'characters')
          assert.equal(column, 'id')
          assert.deepEqual(
            ids,
            originals.map(row => row.id)
          )
          return query
        },
        then(resolve, reject) {
          requests.push(table)
          const data = table === 'characters' ? originals : links
          return Promise.resolve({data, error: null}).then(resolve, reject)
        },
      }
      return query
    },
  }
  const options = campaignEntitiesQuery(client, scope, 'campaign-a')
  const [first, second] = await Promise.all([fetchCached(options), fetchCached(options)])
  assert.deepEqual(first, second)
  assert.deepEqual(
    first.map(row => row.name),
    [...originals, originals[0]].map(row => row.name)
  )
  assert.deepEqual(await fetchCached(options), first)
  assert.deepEqual(requests, ['campaign_characters', 'characters'])
})

test('perda de acesso remove campanha, partes e ficha vinculada de outro jogador', () => {
  const scope = 'cache-master'
  setQueryIdentity(scope)
  const link = {id: 'link-a', campaign_id: 'campaign-a', owner_id: 'other', source_character_id: 'sheet-a'}
  const otherCampaign = cacheKey.campaignPart(scope, 'campaign-b', 'entities')
  const catalog = cacheKey.catalog(scope, 'official_items')
  queryClient.setQueryData(cacheKey.campaign(scope, 'campaign-a'), {id: 'campaign-a', revision: 1})
  queryClient.setQueryData(cacheKey.campaignPart(scope, 'campaign-a', 'entities'), [link])
  queryClient.setQueryData(cacheKey.sheet(scope, 'campaign_characters', 'link-a'), link)
  queryClient.setQueryData(cacheKey.sheet(scope, 'characters', 'sheet-a'), {id: 'sheet-a', revision: 1})
  queryClient.setQueryData(cacheKey.inventory(scope, 'campaign_character_id', 'link-a'), [{id: 'instance-a'}])
  queryClient.setQueryData(cacheKey.inventory(scope, 'character_id', 'sheet-a'), [{id: 'instance-b'}])
  queryClient.setQueryData(cacheKey.models(scope, 'campaign-a'), [{id: 'model-a'}])
  queryClient.setQueryData(otherCampaign, [{id: 'link-b'}])
  queryClient.setQueryData(catalog, [{id: 'official-item'}])
  dropCampaignAccess(scope, 'campaign-a', 'master')
  assert.equal(queryClient.getQueryData(cacheKey.campaign(scope, 'campaign-a')), undefined)
  assert.equal(queryClient.getQueryData(cacheKey.campaignPart(scope, 'campaign-a', 'entities')), undefined)
  assert.equal(queryClient.getQueryData(cacheKey.sheet(scope, 'characters', 'sheet-a')), undefined)
  assert.equal(queryClient.getQueryData(cacheKey.inventory(scope, 'campaign_character_id', 'link-a')), undefined)
  assert.equal(queryClient.getQueryData(cacheKey.inventory(scope, 'character_id', 'sheet-a')), undefined)
  assert.equal(queryClient.getQueryData(cacheKey.models(scope, 'campaign-a')), undefined)
  assert.deepEqual(queryClient.getQueryData(otherCampaign), [{id: 'link-b'}])
  assert.deepEqual(queryClient.getQueryData(catalog), [{id: 'official-item'}])
  assert.equal(queryClient.getQueryState(otherCampaign)?.isInvalidated, false)
  assert.equal(queryClient.getQueryState(catalog)?.isInvalidated, false)
})
