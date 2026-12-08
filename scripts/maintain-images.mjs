import {randomUUID} from 'node:crypto'
import {mkdir, open, readFile, realpath, stat, unlink, writeFile} from 'node:fs/promises'
import {basename, dirname, isAbsolute, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {adminFor, maxImageBytes, postgresThumbnailWriter, supabaseMediaAdapter} from './lib/media-admin.mjs'
import {collectInventory, objectPath, uuid} from './lib/media-inventory.mjs'
import {withImageBrowser} from './lib/media-browser.mjs'
import {
  checkPlan,
  coverageSql,
  executeMaintenance,
  planDigest,
  sameSourceVersion,
  sha256,
  thumbnailRollbackSql,
} from './lib/media-operation.mjs'

const repo = await realpath(fileURLToPath(new URL('../', import.meta.url)))
const readJson = async file => JSON.parse(await readFile(file, 'utf8'))
const report = (folder, name, object) =>
  writeFile(join(folder, name), JSON.stringify(object, null, 2) + '\n', {flag: 'wx', mode: 0o600, flush: true})
const many = new Set(['id', 'category', 'path'])
const validOptions = new Set([
  'work-dir',
  'inventory',
  'files',
  'file',
  'browser',
  'limit',
  'plan',
  'change',
  'confirm',
  'approve',
  'allow-hosted',
  'evidence',
  'max-read-bytes',
  'thumbnail-sql-cli',
  ...many,
])
const categories = new Set([
  'map',
  'portrait',
  'personal-without-thumbnail',
  'token',
  'cover',
  'sceneCover',
  'creation',
  'clue',
  'other',
  'unregistered',
])
const commands = [
  'inventory',
  'simulate',
  'hash',
  'status',
  'coverage-sql',
  'thumbnail-rollback-sql',
  'apply',
  'rollback',
]
const inside = (root, path) => {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + (process.platform === 'win32' ? '\\' : '/'))
}

function argumentsOf(args) {
  const mode = args[0]?.startsWith('--') ? 'simulate' : (args.shift() ?? 'help'),
    opts = {id: [], category: [], path: []}
  while (args.length) {
    const option = args.shift()
    if (option === '--download' && !opts.download) {
      opts.download = true
      continue
    }
    const key = option.startsWith('--') ? option.slice(2) : ''
    const value = args.shift()
    if (!validOptions.has(key) || !value || value.startsWith('--') || (!many.has(key) && opts[key] !== undefined))
      throw Error('Opção inválida. Consulte a seção de manutenção no relatório.')
    if (many.has(key)) opts[key].push(value)
    else opts[key] = value
  }
  return {mode, opts}
}

async function privatePath(input, {create = false} = {}) {
  if (!input) throw Error('Informe um diretório de trabalho fora do repositório.')
  let path = resolve(input),
    candidate = path
  const suffix = []
  while (true) {
    try {
      candidate = await realpath(candidate)
      break
    } catch (cause) {
      if (cause.code !== 'ENOENT' || dirname(candidate) === candidate) throw cause
      suffix.unshift(relative(dirname(candidate), candidate))
      candidate = dirname(candidate)
    }
  }
  path = join(candidate, ...suffix)
  if (inside(repo, path)) throw Error('Use um diretório privado fora do repositório para inventário, imagens e planos.')
  if (create) await mkdir(path, {recursive: true, mode: 0o700})
  return path
}

function selectFrom(inventory, opts, mode) {
  const limit = Number(opts.limit ?? 1)
  if (
    inventory.version !== 1 ||
    !Array.isArray(inventory.inventory) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 5
  )
    throw Error('Inventário inválido ou limite fora de 1 a 5 arquivos.')
  if (!opts.id.length && !opts.path.length && !opts.category.length)
    throw Error('Escolha explicitamente --id, --path ou --category.')
  if (
    opts.id.some(id => !uuid.test(id)) ||
    opts.path.some(path => !objectPath.test(path)) ||
    opts.category.some(name => !categories.has(name))
  )
    throw Error('ID, caminho ou categoria inválidos.')
  const group = (name, item) =>
    name === 'personal-without-thumbnail'
      ? item.category === 'portrait' && item.asset?.character_id && !item.hasThumbnail
      : item.category === name
  const candidates = inventory.inventory.filter(
    item => item.object && objectPath.test(item.path) && (mode === 'hash' || item.asset)
  )
  const selection = new Set()
  for (const id of opts.id) {
    const matches = candidates.filter(item => item.id === id)
    const item = matches.find(item => item.asset) ?? (matches.length === 1 ? matches[0] : null)
    if (!item) throw Error('ID ausente ou ambíguo. Use --path para selecionar um caminho específico.')
    selection.add(item)
  }
  for (const path of opts.path) {
    const item = candidates.find(item => item.path === path)
    if (!item) throw Error('Caminho indisponível no inventário informado.')
    selection.add(item)
  }
  if (selection.size > limit) throw Error('O limite é menor que a seleção explícita.')
  for (const item of candidates) {
    if (selection.size >= limit) break
    if (opts.category.some(name => group(name, item))) selection.add(item)
  }
  if (!selection.size) throw Error('A seleção não encontrou objetos elegíveis.')
  return [...selection]
}

async function inputFor(item, opts, adapter) {
  let bytes, sourceVersion
  if (adapter) {
    const before = await adapter.describe(item.path)
    if (before.bytes !== item.object.bytes || before.mime !== item.object.mime)
      throw Error('Metadados do original mudaram desde o inventário.')
    bytes = await adapter.read(item.path)
    sourceVersion = await adapter.describe(item.path)
    if (!sameSourceVersion(before, sourceVersion)) throw Error('A versão remota mudou durante a aquisição.')
  } else {
    const root = opts.files && (await realpath(opts.files))
    const file = await realpath(opts.file ?? resolve(root, item.path))
    if (root && !inside(root, file)) throw Error('A cópia local está fora do diretório selecionado.')
    const info = await stat(file)
    if (!info.isFile() || info.size > maxImageBytes) throw Error('O arquivo local deve ter no máximo 5 MiB.')
    bytes = await readFile(file)
  }
  if (bytes.length !== item.object.bytes) throw Error('Tamanho do arquivo difere do inventário. Confirme o original.')
  return {bytes, sourceVersion}
}

async function makePlan(inventory, item, bytes, result, destination, sourceVersion) {
  const folder = join(destination, `asset-${item.id}-${randomUUID()}`)
  await mkdir(folder, {mode: 0o700})
  const proof = (file, bytes) => ({file, bytes: bytes.length, sha256: sha256(bytes)})
  const ext = item.path.split('.').at(-1)
  const original = proof('original.' + ext, bytes)
  const replacement = Buffer.isBuffer(result.replacement)
    ? {...proof('optimized.webp', result.replacement), path: `${item.asset.uploaded_by}/${item.id}.webp`}
    : null
  const thumbnail = Buffer.isBuffer(result.thumbnail) ? proof('thumbnail.webp', result.thumbnail) : null
  const plan = checkPlan({
    version: 1,
    origin: inventory.origin,
    generatedAt: new Date().toISOString(),
    inventoryAt: inventory.observedAt,
    asset: item.asset,
    category: item.category,
    hasThumbnail: item.hasThumbnail,
    classification: item.classification,
    references: item.references,
    mapDimensions: item.mapDimensions,
    unavailable: inventory.unavailable,
    original,
    sourceVersion,
    decoded: {width: result.width, height: result.height},
    replacement,
    thumbnail,
    reason: result.reason,
    quality: result.quality,
    attempts: result.attempts,
  })
  for (const [part, data] of [
    [original, bytes],
    [replacement, result.replacement],
    [thumbnail, result.thumbnail],
  ])
    if (part) await writeFile(join(folder, part.file), data, {flag: 'wx', mode: 0o600, flush: true})
  await report(folder, 'plan.json', plan)
  return {
    plan: join(folder, 'plan.json'),
    approve: planDigest(plan),
    id: item.id,
    path: item.path,
    decoded: plan.decoded,
    format: item.asset.mime_type,
    before: bytes.length,
    after: replacement?.bytes ?? bytes.length,
    resultFormat: replacement ? 'image/webp' : item.asset.mime_type,
    thumbnailBytes: thumbnail?.bytes ?? 0,
    reason: result.reason,
    attempts: result.attempts,
  }
}

async function verifiedReferences(admin, plan, current, nextPath, evidenceFile) {
  const baseline = await collectInventory(admin.client)
  const item = baseline.inventory.find(row => row.asset?.id === current.id)
  if (!item || !item.object || !['ativo', 'reutilizável', 'histórico legítimo'].includes(item.classification))
    throw Error('A mídia requer revisão de referências ou há exclusão em andamento.')
  if (
    baseline.unavailable.some(
      name => !['tabletop_team_status', 'legacy_character_backups', 'private.tabletop_image_cleanup'].includes(name)
    )
  )
    throw Error('Uma fonte pública necessária está indisponível. Refaça o inventário antes de aplicar.')
  if (nextPath) {
    const destination = baseline.inventory.find(row => row.path === nextPath)
    if (
      item.references.some(ref => ref.match === 'path') ||
      destination?.references.some(ref => ref.match === 'path') ||
      destination?.classification === 'pendente de limpeza'
    )
      throw Error('Há referência literal ou fila no caminho de origem ou de destino. Exige revisão manual.')
    if (!evidenceFile) throw Error('Use coverage-sql e forneça o JSON de verificação com --evidence.')
    const evidence = await readJson(evidenceFile),
      age = Date.now() - Date.parse(evidence.observedAt)
    if (
      evidence.origin !== plan.origin ||
      evidence.assetId !== plan.asset.id ||
      evidence.originalPath !== plan.asset.object_path ||
      evidence.destinationPath !== plan.replacement.path ||
      !Number.isFinite(age) ||
      age > 30 * 60_000 ||
      age < -120_000 ||
      evidence.legacyPathHits !== 0 ||
      evidence.queuedPathHits !== 0 ||
      !Array.isArray(evidence.teamLinks) ||
      evidence.teamLinks.some(id => !uuid.test(id))
    )
      throw Error('Cobertura de fila e backups ausente, vencida ou com referência de caminho.')
    return {
      observedAt: baseline.observedAt,
      evidenceAt: evidence.observedAt,
      hits: item.references,
      teamLinks: evidence.teamLinks,
    }
  }
  return {observedAt: baseline.observedAt, hits: item.references}
}

async function withPlanLock(folder, work) {
  const lock = join(folder, 'running.lock')
  let handle
  try {
    handle = await open(lock, 'wx', 0o600)
  } catch (cause) {
    if (cause.code === 'EEXIST')
      throw Error('Plano em uso. Após confirmar o fim do processo, libere running.lock e retome.')
    throw cause
  }
  try {
    await handle.writeFile(String(process.pid))
    return await work()
  } finally {
    await handle.close()
    await unlink(lock)
  }
}

async function main() {
  const {mode, opts} = argumentsOf(process.argv.slice(2))
  const budget = opts['max-read-bytes'] === undefined ? undefined : Number(opts['max-read-bytes'])
  if (budget !== undefined && (!Number.isSafeInteger(budget) || budget < 1))
    throw Error('O limite de leitura deve ser um número inteiro positivo de bytes.')
  if (mode === 'help') {
    console.log(
      'MESA • manutenção local. Modos: ' +
        commands.join(', ') +
        '. Sem argumentos, nenhuma operação é executada. Simulação e instruções em docs/arquivo/RELATORIO_OTIMIZACAO_MESA.md.'
    )
    return
  }
  if (!commands.includes(mode)) throw Error('Modo desconhecido.')
  if (mode === 'inventory') {
    const folder = await privatePath(opts['work-dir'], {create: true}),
      {client, origin, stats} = adminFor({maxBytes: budget})
    const inventory = await collectInventory(client)
    const name = `inventory-${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.json`
    await report(folder, name, {...inventory, origin, network: stats})
    console.log(
      JSON.stringify(
        {file: join(folder, name), ...inventory.summary, unavailable: inventory.unavailable, network: stats},
        null,
        2
      )
    )
    return
  }
  if (['simulate', 'hash'].includes(mode)) {
    const folder = await privatePath(opts['work-dir'], {create: true}),
      inventory = await readJson(await privatePath(opts.inventory)),
      items = selectFrom(inventory, opts, mode)
    if (
      Number(Boolean(opts.download)) + Number(Boolean(opts.file)) + Number(Boolean(opts.files)) !== 1 ||
      (opts.file && items.length !== 1)
    )
      throw Error('Informe --files, --file para um único asset ou --download explicitamente.')
    let adapter, network
    if (opts.download) {
      const expected = items.reduce((total, item) => total + item.object.bytes, 0)
      if (budget !== undefined && expected >= budget)
        throw Error('Os originais selecionados ocupam todo o limite. Reserve espaço para metadados.')
      const admin = adminFor({
        maxRequests: items.length * 3 + 2,
        maxBytes: budget ?? items.length * maxImageBytes + 32_768,
      })
      if (admin.origin !== inventory.origin) throw Error('O ambiente não corresponde ao inventário.')
      if (!admin.local && (opts['allow-hosted'] !== admin.origin || budget === undefined))
        throw Error('Leitura de originais hospedados exige a origem explícita e --max-read-bytes aprovado.')
      network = admin.stats
      adapter = supabaseMediaAdapter(admin.client)
      await adapter.assertPrivate()
    }
    const results = []
    const processItems = async browser => {
      for (const item of items)
        try {
          const {bytes, sourceVersion} = await inputFor(item, opts, adapter)
          if (mode === 'hash') {
            results.push({
              path: item.path,
              bytes: bytes.length,
              sha256: sha256(bytes),
              context: item.asset && {
                owner: item.asset.uploaded_by,
                visibility: item.asset.visibility,
                slot: item.asset.slot,
                character: item.asset.character_id,
                campaignCharacter: item.asset.campaign_character_id,
                campaign: item.asset.campaign_id,
                creation: item.asset.creation_id,
              },
            })
            continue
          }
          const answer = await browser(bytes, {
            type: item.asset.mime_type,
            profile: item.category,
            thumbnailMissing: !item.hasThumbnail,
          })
          results.push(await makePlan(inventory, item, bytes, answer, folder, sourceVersion))
        } catch (cause) {
          results.push({
            path: item.path,
            error: cause.code ? `arquivo ou destino local indisponível (${cause.code})` : cause.message,
          })
          process.exitCode = 1
        }
    }
    if (mode === 'simulate') await withImageBrowser(opts.browser, processItems)
    else await processItems()
    const duplicates =
      mode === 'hash'
        ? [...new Set(results.filter(row => row.sha256).map(row => row.sha256))].flatMap(digest => {
            const group = results.filter(row => row.sha256 === digest)
            return group.length < 2
              ? []
              : [
                  {
                    sha256: digest,
                    paths: group.map(row => row.path),
                    sameContext:
                      group.every(row => row.context) &&
                      new Set(group.map(row => JSON.stringify(row.context))).size === 1,
                  },
                ]
          })
        : undefined
    const file = `${mode}-${randomUUID()}.json`
    await report(folder, file, {mode, results, duplicates, network})
    console.log(JSON.stringify({file: join(folder, file), results, duplicates, network}, null, 2))
    return
  }
  const file = await privatePath(opts.plan),
    folder = dirname(file),
    plan = checkPlan(await readJson(file)),
    digest = planDigest(plan)
  if (mode === 'coverage-sql') {
    console.log(coverageSql(plan))
    return
  }
  if (mode === 'thumbnail-rollback-sql') {
    console.log(await thumbnailRollbackSql(plan, folder))
    return
  }
  const admin = adminFor({maxRequests: 68, maxBytes: budget ?? 20 * 1024 * 1024})
  if (admin.origin !== plan.origin) throw Error('O ambiente não corresponde ao plano.')
  if (mode === 'status') {
    const row = await supabaseMediaAdapter(admin.client).getAsset(plan.asset.id)
    console.log(
      JSON.stringify(
        {
          id: row.id,
          origin: admin.origin,
          path: row.object_path,
          bytes: row.byte_size,
          mime: row.mime_type,
          hasThumbnail: Boolean(row.thumbnail_data),
          approve: digest,
          network: admin.stats,
        },
        null,
        2
      )
    )
    return
  }
  if (
    opts.confirm !== plan.asset.id ||
    opts.approve !== digest ||
    (!admin.local && opts['allow-hosted'] !== admin.origin)
  )
    throw Error('Execução exige o ID e o hash aprovados, além da origem explícita para ambiente hospedado.')
  let writeThumbnail
  if (opts['thumbnail-sql-cli']) {
    if (
      mode !== 'apply' ||
      admin.local ||
      budget === undefined ||
      !plan.thumbnail ||
      !['both', 'thumbnail'].includes(opts.change)
    )
      throw Error('O transporte SQL requer aplicação de miniatura em projeto hospedado e saldo explícito.')
    const executable = await realpath(opts['thumbnail-sql-cli'])
    if (!/^supabase(?:\.exe)?$/i.test(basename(executable))) throw Error('Informe o executável da Supabase CLI.')
    writeThumbnail = postgresThumbnailWriter({
      executable,
      folder,
      origin: admin.origin,
      stats: admin.stats,
      maxBytes: budget,
      assetId: plan.asset.id,
    })
  }
  const adapter = supabaseMediaAdapter(admin.client, {writeThumbnail})
  try {
    const outcome = await withPlanLock(folder, () =>
      executeMaintenance({
        adapter,
        plan,
        folder,
        change: opts.change,
        rollback: mode === 'rollback',
        verifyReferences: (row, path) => verifiedReferences(admin, plan, row, path, opts.evidence),
      })
    )
    console.log(JSON.stringify({...outcome, network: admin.stats}, null, 2))
  } catch (error) {
    console.error(JSON.stringify({network: admin.stats}))
    throw error
  }
}

main().catch(cause => {
  console.error(
    cause.code
      ? `Falha em arquivo ou destino local (${cause.code}).`
      : cause instanceof SyntaxError
        ? 'Arquivo JSON ou configuração inválida.'
        : cause.message
  )
  process.exitCode = 1
})
