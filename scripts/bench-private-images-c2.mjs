import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {createPrivateImageMemory} from '../src/lib/private-image-memory.js'
import {privateImagePolicy} from '../src/lib/private-image-policy.js'

// Tamanhos dos dois primeiros mapas conforme o relatório. As demais mídias
// são arquivos sintéticos representativos, sem acesso ao Storage real.
const fixture = {
  bar: 625_516,
  hospital: 538_584,
  privateMap: 572_800,
  portrait: 170_000,
  token: 88_000,
  combatToken: 91_000,
  fallenToken: 83_000,
  npc: 119_000,
  equipment: 156_000,
  combatPortrait: 142_000,
  cover: 18_000,
}
const accounts = Array.from({length: 6}, (_, i) => ({user: 'profile-' + i, role: i === 0 ? 'master' : 'player'}))
const blank = () => ({
  downloads: 0,
  imageBytes: 0,
  metadataBytes: 0,
  authorizations: 0,
  versions: 0,
  signatures: 0,
  rest: 0,
  persistentHits: 0,
  memoryHits: 0,
  diskBytes: 0,
  evictions: 0,
})

function scene(name, master, shared) {
  return {name, context: 'campaign:fixture:scene:' + name, scene: {id: name, campaignId: 'fixture', master, shared}}
}
function itinerary(role) {
  const master = role === 'master'
  return [
    scene('bar', master, true),
    ...(master ? [scene('hospital', true, false), scene('privateMap', true, false)] : []),
    {name: 'portrait', context: 'personal', media: {kind: 'portrait', id: 'sheet'}},
    ...['token', 'combatToken', 'fallenToken'].map(name => ({
      name,
      context: 'personal',
      media: {kind: 'token', id: 'sheet'},
    })),
    {name: 'equipment', context: 'creation:item', media: {kind: 'equipment', id: 'item'}},
    {name: 'combatPortrait', context: 'campaign:fixture:encounter:active'},
    {
      name: 'npc',
      context: 'campaign:fixture:npc:subject',
      media: master ? {kind: 'npc', id: 'subject', campaignId: 'fixture', slot: 'portrait'} : undefined,
    },
    {name: 'cover', inline: true},
  ]
}

function profile(account, expanded) {
  const rows = new Map()
  let pool, metrics
  const reportSize = () => [...rows.values()].reduce((total, row) => total + row.blob.size, 0)
  const disk = {
    begin: async () => 0,
    async get(key, user, _epoch, version) {
      const row = rows.get(key)
      return row?.user === user && row.version === version.version ? row.blob : null
    },
    async put(key, identity, _epoch, version, blob) {
      rows.set(key, {...identity, version: version.version, blob})
    },
  }
  function newPool() {
    pool?.invalidate(() => true)
    pool = createPrivateImageMemory({
      disk,
      async fetchImage(url) {
        const name = new URL(url).pathname.slice(1),
          size = fixture[name]
        metrics.downloads++
        metrics.imageBytes += size
        return new Response(new Uint8Array(size), {headers: {'content-type': 'image/webp', etag: 'fixture-' + name}})
      },
    })
  }
  const count = (field, body) => {
    metrics[field]++
    metrics.rest++
    metrics.metadataBytes += Buffer.byteLength(JSON.stringify(body))
  }
  async function run(freshProcess) {
    if (!pool || freshProcess) newPool()
    const before = pool.stats()
    metrics = blank()
    for (const view of itinerary(account.role)) {
      if (view.inline) {
        metrics.rest++
        metrics.metadataBytes += Buffer.byteLength(
          JSON.stringify({thumbnail_data: 'a'.repeat(Math.ceil(fixture.cover / 3) * 4)})
        )
        continue
      }
      const asset = {id: view.name, object_path: view.name + '.webp'}
      const policy = privateImagePolicy({...account, ...view, asset, expanded})
      const stamp = {
        id: view.name,
        version: '1',
        size: fixture[view.name],
        contentType: 'image/webp',
        etag: 'fixture-' + view.name,
      }
      const args = {
        ...account,
        context: view.context,
        asset,
        policyKey: policy?.key,
        sharedDiskKey: policy?.sharedDiskKey,
        allowDisk: () => Boolean(policy),
        diskCategory: policy ? {category: policy.category, expanded: policy.expanded} : undefined,
        authorize: policy
          ? async () => {
              count('authorizations', {id: policy.expectedId})
              return true
            }
          : undefined,
        storage: {
          async info() {
            count('versions', stamp)
            return {data: stamp}
          },
        },
        sign: async () => {
          const url = 'https://fixture.invalid/' + view.name
          count('signatures', {signedURL: url})
          return url
        },
      }
      const [a, b] = await Promise.all([pool.acquire(args), pool.acquire(args)])
      assert.ok(a?.url.startsWith('blob:') && a.url === b?.url)
      a.release()
      b.release()
    }
    const after = pool.stats()
    return {
      ...metrics,
      diskBytes: reportSize(),
      persistentHits: after.persistentHits - before.persistentHits,
      memoryHits: after.hits - before.hits,
      evictions: after.evictions - before.evictions,
    }
  }
  return {run, close: () => pool?.invalidate(() => true)}
}

async function group(expanded) {
  const profiles = accounts.map(account => profile(account, expanded))
  const measurement = async fresh => {
    const start = performance.now()
    const results = await Promise.all(profiles.map(p => p.run(fresh)))
    const total = blank()
    for (const result of results) for (const key of Object.keys(total)) total[key] += result[key]
    return {...total, milliseconds: +(performance.now() - start).toFixed(1)}
  }
  try {
    return {
      cold: await measurement(true),
      sameTab: await measurement(false),
      secondSession: await measurement(true),
      reload: await measurement(true),
      reopen: await measurement(true),
    }
  } finally {
    profiles.forEach(p => p.close())
  }
}

const maps = await group(false),
  expanded = await group(true)
assert.equal(maps.cold.imageBytes, expanded.cold.imageBytes)
assert.ok(expanded.reopen.imageBytes < maps.reopen.imageBytes)
const savedImages = maps.reopen.imageBytes - expanded.reopen.imageBytes
const additionalMetadata = expanded.reopen.metadataBytes - maps.reopen.metadataBytes
console.log(
  JSON.stringify(
    {
      profiles: accounts.length,
      source: 'adaptador local, IndexedDB e quota exercitados separadamente',
      maps,
      expanded,
      reopenDelta: {savedImages, additionalMetadata, netBytes: savedImages - additionalMetadata},
    },
    null,
    2
  )
)
