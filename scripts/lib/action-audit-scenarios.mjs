import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {createActionRecorder} from './action-network-recorder.mjs'
import {createAuditFixture, fixtureFunctions, fixtureId, fixtureRpcs, fixtureTables} from './action-audit-fixture.mjs'
import {fetchCached, queryClient, setQueryIdentity} from '../../src/lib/query-cache.js'
import {createPrivateImageMemory} from '../../src/lib/private-image-memory.js'
import {uploadCreationImage} from '../../src/lib/creation-images.js'
import {
  campaignEntitiesQuery,
  campaignQuery,
  campaignRosterSummaryQuery,
  catalogQuery,
  contentModelsQuery,
  libraryQuery,
  sheetQuery,
} from '../../src/lib/mesa-queries.js'
import {createCharacterRepository, persistCharacterCreation} from '../../src/lib/character-repository.js'
import {SheetWriteCoordinator} from '../../src/lib/sheet-write-coordinator.js'
import {
  persistTokenMove,
  persistTokenTransform,
  tokenGesturePatch,
  tokenTransform,
} from '../../src/lib/tabletop-token-motion.js'
import {readActiveScene, subscribeSceneChanges} from '../../src/lib/tabletop-scene-sync.js'
import {listenRollHistory} from '../../src/lib/roll-history.js'
import {encounterCatalogQuery, encounterListQuery} from '../../src/lib/encounters.js'

async function checked(result) {
  const {data, error} = await result
  if (error) throw error
  return data
}

export async function captureLocalActions() {
  const recorder = createActionRecorder({tables: fixtureTables, rpcs: fixtureRpcs, functions: fixtureFunctions})
  const samples = []
  for (const role of ['mestre', 'jogador']) {
    const f = createAuditFixture(recorder, {role, users: 6})
    const {actor, campaign, character, client, master, token} = f
    const scope = 'fixture-' + role
    setQueryIdentity(scope)
    queryClient.setDefaultOptions({queries: {gcTime: 600_000, retry: 1, retryDelay: 0}})
    const repo = createCharacterRepository(client)
    const record = async (id, scenario, run, cache = 'n/a', extra = {}) => {
      try {
        samples.push(await recorder.measure({id, role, scenario, cache, ...extra}, run))
      } catch (error) {
        throw new Error(`${id} / ${role} / ${scenario} falhou (${error.context?.status ?? error.name})`, {cause: error})
      }
    }
    const cached = async (id, options) => {
      await record(id, 'frio', () => fetchCached(options), 'MISS')
      await record(id, 'quente/remontagem', () => fetchCached(options), 'HIT TanStack')
      if (!master) {
        const old = queryClient.getQueryData(options.queryKey)
        queryClient.setQueryData(options.queryKey, old, {updatedAt: Date.now() - options.staleTime - 1000})
        await record(id, 'expirado', () => fetchCached(options), 'stale')
      }
    }
    const invoke = (name, body) =>
      checked(client.functions.invoke(name, {body, headers: {Authorization: 'Bearer synthetic'}}))
    const lib = libraryQuery(client, scope, actor, role)
    const sheet = sheetQuery(client, scope, 'characters', character.id)
    try {
      await record('auth-login', 'preflight explícito', async () => assert.equal((await f.preflight()).status, 204))
      await record('auth-login', 'handler de login', async () => {
        const result = await invoke('private-auth', {action: 'login', username: 'fixture.audit', password: 'synthetic'})
        assert.ok(result.access_token)
      })
      await record('auth-validate', 'conta autenticada', () =>
        checked(client.from('managed_accounts').select('*').eq('user_id', actor).single())
      )
      await record('auth-trocar-senha-obrigatoria', 'troca sintética autorizada', async () => {
        const data = await invoke('private-auth', {
          action: 'change-password',
          password: 'different-synthetic',
          current_password: 'original-synthetic',
        })
        assert.equal(data.ok, true)
      })
      await record('auth-restore', 'sessão vazia da fixture', () => checked(client.auth.getSession()), 'cache SDK')
      await record('auth-refresh-de-sessao-auth', 'refresh SDK com sessão sintética', () =>
        checked(client.auth.refreshSession({refresh_token: 'synthetic-refresh'}))
      )
      await record(
        'auth-restore',
        'sessão SDK já em memória',
        async () => {
          assert.ok((await checked(client.auth.getSession())).session)
        },
        'cache SDK'
      )
      await record('auth-logout', 'logout SDK com sessão sintética', () =>
        checked(client.auth.signOut({scope: 'local'}))
      )
      await cached('library-open', lib)
      await cached('sheet-open', sheet)
      await record(
        'sheet-open',
        'F5 simulado por cache limpo',
        async () => {
          queryClient.removeQueries({queryKey: sheet.queryKey, exact: true})
          await fetchCached(sheet)
        },
        'MISS'
      )
      await record(
        'sheet-open',
        'erro HTTP e retry TanStack',
        async () => {
          f.injectError('characters')
          await fetchCached(sheet, {fresh: true})
        },
        'revalidado',
        {retries: 1}
      )
      await record(
        'sheet-open',
        'duas montagens concorrentes',
        async () => {
          queryClient.removeQueries({queryKey: sheet.queryKey, exact: true})
          await Promise.all([fetchCached(sheet), fetchCached(sheet)])
        },
        'MISS deduplicado'
      )
      await record('sheet-open', 'GET abortado no adaptador', async () => {
        const controller = new AbortController()
        controller.abort()
        const result = await client.from('characters').select('id').abortSignal(controller.signal)
        assert.ok(result.error)
      })
      await record('inventory-open', 'frio', () => repo.list('content_instances', 'character_id', character.id), 'MISS')
      await record(
        'inventory-open',
        'quente',
        () => repo.list('content_instances', 'character_id', character.id),
        'HIT TanStack'
      )
      await cached('campaign-open', campaignQuery(client, scope, campaign))
      await cached('campaign-roster', campaignRosterSummaryQuery(client, scope, campaign))
      await cached('campaign-entities', campaignEntitiesQuery(client, scope, campaign))
      await cached('creation-models', contentModelsQuery(client, scope, campaign))
      for (const [id, key] of [
        ['inventory-catalog', 'official_items'],
        ['inventory-modification-catalog', 'official_item_supplements_modification'],
        ['ritual-catalog', 'official_rituals'],
        ['ability-catalog', 'official_abilities'],
        ['origin-catalog', 'official_origins'],
      ]) {
        await cached(id, catalogQuery(client, scope, key))
      }
      const snapshot = () => structuredClone(character)
      const adapt = row => ({name: row.name, concept: row.concept, sheet_data: structuredClone(row.sheet_data)})
      const writer = new SheetWriteCoordinator({
        row: snapshot(),
        draft: adapt(character),
        prepare: value => value,
        save: (row, payload) => repo.save('characters', row, payload),
        load: () => repo.load('characters', character.id),
        act: op =>
          invoke('game-action', {
            command_id: op.command_id,
            character_id: character.id,
            resource: op.key,
            delta: op.delta,
            reason: op.reason,
          }),
        adapt,
        onChange() {},
      })
      try {
        await record(
          'sheet-autosave',
          'três alterações antes de flush',
          async () => {
            for (const name of ['A', 'Ag', 'Agente'])
              writer.edit(draft => {
                draft.name = name
              })
            await writer.flush()
          },
          'atualiza cache da ficha',
          {sameFinalValue: true}
        )
        for (const [id, key] of [
          ['sheet-pv', 'pv'],
          ['sheet-pe', 'pe'],
          ['sheet-san', 'sanidade'],
        ]) {
          await record(id, 'alteração confirmada', async () => {
            writer.enqueueResource(key, -1, 'Fixture')
            await writer.flush()
          })
        }
      } finally {
        writer.dispose()
      }
      await record('library-create', 'criação em fixture', () => persistCharacterCreation(client, actor, character))
      await record('inventory-add', 'inserção em fixture', () =>
        repo.insert('content_instances', {character_id: character.id, data: {}, revision: 1})
      )
      await record('inventory-remove', 'remoção em fixture', () =>
        repo.remove('content_instances', {id: fixtureId(81), character_id: character.id, revision: 1})
      )
      await record('tabletop-active-scene', 'leitura autorizada', () => readActiveScene(client, campaign))
      await record('tabletop-drag', '60 amostras locais de ponteiro', () => {
        const start = {
          mode: 'move',
          startX: 0,
          startY: 0,
          origin: tokenTransform(token),
          bounds: {width: 1000, height: 800},
        }
        for (let i = 0; i < 60; i++) tokenGesturePatch(start, i, i)
      })
      await record('tabletop-drop', 'movimento confirmado', () =>
        persistTokenMove(client, token, tokenTransform(token), {x: 0.45, y: 0.6}, fixtureId(270))
      )
      for (const [id, patch] of [
        ['tabletop-rotate', {rotation: 90}],
        ['tabletop-resize', {size: 1.2}],
        ['tabletop-flip', {flipped: true}],
      ]) {
        await record(id, 'transformação confirmada', () =>
          persistTokenTransform(client, token, tokenTransform(token), patch)
        )
      }
      let stopScene,
        pending = []
      try {
        await record('tabletop-open', 'inscrição de cenas isolada', () => {
          stopScene = subscribeSceneChanges(client, {
            campaignId: campaign,
            userId: actor,
            master,
            onChange: () => pending.push(readActiveScene(client, campaign)),
            onStatus() {},
          })
        })
        await record(
          'tabletop-scene-change',
          'evento recebido e consulta autorizada',
          async () => {
            f.emit('tabletop_scenes', 'UPDATE', f.scene)
            await Promise.all(pending)
          },
          'sinal exige revalidação'
        )
        await record('tabletop-close', 'limpeza do canal de cenas', () => stopScene())
      } finally {
        stopScene?.()
      }
      if (master) {
        await cached('combat-plan-list', encounterListQuery(client, scope, campaign))
        await cached('combat-plan-catalog', encounterCatalogQuery(client, scope, campaign))
      }
      for (const [id, body] of [
        ['roll-manual', {type: 'manual', expression: '2d6+3'}],
        ['roll-skill', {type: 'skill', character_id: character.id, skill_id: 'luta'}],
      ]) {
        await record(id, 'rolagem pessoal confirmada', async () => {
          const roll = await invoke('dice-roll', {
            ...body,
            command_id: fixtureId(id === 'roll-manual' ? 310 : 311),
            visibility: 'personal',
          })
          assert.ok(Number.isFinite(Number(roll.result.total)))
        })
      }
      const access = {scope, userId: actor, campaignId: campaign, master}
      let listener, consumer
      try {
        await record('roll-history', 'primeiro consumidor', async () => {
          listener = listenRollHistory(client, access, () => {})
          f.simulateStatus('history')
          await listener.refresh()
        })
        await record(
          'roll-history',
          'segundo consumidor',
          () => {
            consumer = listenRollHistory(client, access, () => {})
          },
          'canal compartilhado'
        )
        await record('roll-receive', 'evento íntegro', () =>
          f.emit('dice_rolls', 'INSERT', {
            id: fixtureId(81),
            actor_id: actor,
            command_id: fixtureId(82),
            campaign_id: campaign,
            visibility: 'campaign',
            created_at: '2026-12-02T12:00:00.000Z',
            result: {name: 'Fixture', total: 10},
          })
        )
        await record('auth-reconnect', 'histórico com reinscrição simulada', async () => {
          recorder.realtime('reconnect', 'history')
          f.simulateStatus('history')
          await delay(180)
        })
        await record('roll-history-close', 'libera os dois consumidores', () => {
          consumer.release()
          listener.release()
        })
      } finally {
        consumer?.release()
        listener?.release()
      }
      if (!master) {
        const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])], {type: 'image/png'})
        const thumbnail = new Blob([new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80])], {type: 'image/webp'})
        await record('creation-enviar-imagem', 'reserva, upload e miniatura sintéticos', async () => {
          const image = await uploadCreationImage(client, fixtureId(400), {blob: png, thumbnail}, {prepared: true})
          assert.ok(image.thumbnail_data)
        })
        const origin = 'https://synthetic-storage.test'
        const path = origin + '/storage/v1/object'
        const fetchStorage = recorder.observeFetch(
          async request => {
            const href = new URL(request.url).pathname
            if (href.endsWith('/info'))
              return Response.json({id: 'map', version: '1', size: 1024, etag: '1', contentType: 'image/webp'})
            if (href.endsWith('/sign')) return Response.json({url: path + '/download'})
            return new Response(new Uint8Array(1024), {headers: {'content-type': 'image/webp', etag: '"1"'}})
          },
          'client',
          origin
        )
        const pool = createPrivateImageMemory({fetchImage: fetchStorage})
        const open = async () => {
          const result = await pool.acquire({
            user: actor,
            context: 'fixture-scene',
            asset: {id: 'map', object_path: 'fixture.webp'},
            storage: {info: async () => ({data: await (await fetchStorage(path + '/info')).json()})},
            sign: async () => (await (await fetchStorage(path + '/sign', {method: 'POST'})).json()).url,
          })
          assert.ok(result.url.startsWith('blob:'))
          result.release()
        }
        try {
          await record('tabletop-map', 'binário sintético frio', open, 'MISS')
          await record('tabletop-map', 'binário sintético quente', open, 'HIT em memória')
          pool.invalidate(() => true, {retainBytes: true})
          await record('tabletop-return-scene', 'retorno após revogar Object URL', open, 'HIT bytes com revalidação')
        } finally {
          pool.invalidate(() => true)
        }
      }
    } finally {
      setQueryIdentity('')
      queryClient.clear()
    }
  }
  const profiles = Array.from({length: 6}, (_, i) =>
    createAuditFixture(recorder, {role: i ? 'jogador' : 'mestre', actorNumber: i + 1})
  )
  const bindings = []
  try {
    for (const [i, profile] of profiles.entries()) {
      const history = listenRollHistory(
        profile.client,
        {scope: 'parallel-' + i, userId: profile.actor, campaignId: profile.campaign, master: profile.master},
        () => {}
      )
      bindings.push(history)
      profile.simulateStatus('history')
      await history.refresh()
    }
    const event = {
      id: fixtureId(380),
      actor_id: fixtureId(1),
      command_id: fixtureId(381),
      campaign_id: profiles[0].campaign,
      visibility: 'campaign',
      created_at: '2026-12-02T12:00:00.000Z',
      result: {name: 'Fixture', total: 10},
    }
    samples.push(
      await recorder.measure(
        {
          id: 'roll-receive',
          role: 'mestre + 5 jogadores',
          scenario: 'seis consumidores sintéticos',
          cache: 'histórico em memória',
        },
        () => {
          for (const profile of profiles) profile.emit('dice_rolls', 'INSERT', event)
        }
      )
    )
  } finally {
    for (const history of bindings) history.release()
  }
  return samples
}
