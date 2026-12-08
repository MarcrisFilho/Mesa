import {createHash} from 'node:crypto'
import {appendFile, readFile, writeFile} from 'node:fs/promises'
import {basename, join} from 'node:path'
import {assetFields, objectPath, uuid} from './media-inventory.mjs'
import {maxImageBytes} from './media-admin.mjs'

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
export const planDigest = plan => sha256(JSON.stringify(plan))
const fieldNames = assetFields.split(',')
const targetNames = ['character_id', 'campaign_character_id', 'campaign_id', 'creation_id']
const thumbLimit = 64 * 1024
const view = row => Object.fromEntries(fieldNames.map(name => [name, row[name] ?? null]))
const same = (expected, received) => fieldNames.every(name => (expected[name] ?? null) === (received[name] ?? null))
const sourceFields = ['id', 'version', 'etag', 'bytes', 'mime']
export const sameSourceVersion = (expected, current) => sourceFields.every(key => expected?.[key] === current?.[key])
const shapeAfter = plan => ({
  ...plan.asset,
  object_path: plan.replacement.path,
  mime_type: 'image/webp',
  byte_size: plan.replacement.bytes,
})

export function checkPlan(plan) {
  const {asset, original, replacement, thumbnail, decoded} = plan ?? {}
  if (
    plan?.version !== 1 ||
    !asset ||
    !uuid.test(asset.id) ||
    !uuid.test(asset.uploaded_by) ||
    !targetNames.every(name => asset[name] === null || uuid.test(asset[name])) ||
    targetNames.filter(name => asset[name]).length !== 1 ||
    !['private', 'target'].includes(asset.visibility) ||
    !['cover', 'scene_cover', 'portrait', 'token', 'image'].includes(asset.slot) ||
    !Number.isFinite(Date.parse(asset.created_at)) ||
    !objectPath.test(asset.object_path) ||
    !Number.isSafeInteger(asset.byte_size) ||
    asset.byte_size < 1 ||
    asset.byte_size > maxImageBytes ||
    !decoded ||
    typeof plan.hasThumbnail !== 'boolean' ||
    !Number.isInteger(decoded.width) ||
    !Number.isInteger(decoded.height) ||
    decoded.width < 1 ||
    decoded.height < 1 ||
    decoded.width * decoded.height > 24_000_000
  )
    throw Error('Plano ou metadado de origem inválido.')
  const ext = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'}[asset.mime_type]
  if (
    !ext ||
    asset.object_path !== `${asset.uploaded_by}/${asset.id}.${ext}` ||
    original?.bytes !== asset.byte_size ||
    original.file !== `original.${ext}`
  )
    throw Error('Arquivo original incompatível com o caminho gerado.')
  for (const part of [original, replacement, thumbnail].filter(Boolean))
    if (
      !/^[a-f0-9]{64}$/.test(part.sha256) ||
      !Number.isSafeInteger(part.bytes) ||
      part.bytes < 1 ||
      part.bytes > maxImageBytes ||
      basename(part.file) !== part.file
    )
      throw Error('Manifesto de integridade inválido.')
  if (
    replacement &&
    (ext === 'webp' ||
      replacement.file !== 'optimized.webp' ||
      replacement.path !== `${asset.uploaded_by}/${asset.id}.webp` ||
      replacement.bytes >
        original.bytes - Math.max(plan.category === 'map' ? 16 * 1024 : 8 * 1024, original.bytes * 0.15))
  )
    throw Error('Substituição incompatível com um caminho novo.')
  if (plan.sourceVersion) {
    const {id, version, etag, bytes, mime} = plan.sourceVersion
    if (
      ![id, version, etag].every(value => typeof value === 'string' && value.length > 0 && value.length <= 180) ||
      bytes !== asset.byte_size ||
      mime !== asset.mime_type
    )
      throw Error('Comprovante de versão da origem inválido.')
  }
  if (thumbnail && (plan.hasThumbnail || thumbnail.file !== 'thumbnail.webp' || thumbnail.bytes > thumbLimit))
    throw Error('Miniatura incompatível com o limite ou com a origem.')
  return plan
}

async function readProof(folder, part) {
  const file = await readFile(join(folder, part.file))
  if (file.byteLength !== part.bytes || sha256(file) !== part.sha256)
    throw Error('Hash divergente no acervo local do plano.')
  return file
}
const matchesProof = (bytes, proof) => Boolean(bytes && bytes.length === proof.bytes && sha256(bytes) === proof.sha256)
const completedFile = folder => join(folder, 'metadata-original.json')

async function ensureBackup(folder, row, thumbConfirmed) {
  const file = completedFile(folder),
    formatted = JSON.stringify({...view(row), thumbnail_data: row.thumbnail_data ?? null}, null, 2)
  try {
    await writeFile(file, formatted, {flag: 'wx', mode: 0o600, flush: true})
  } catch (cause) {
    if (cause.code !== 'EEXIST') throw cause
    const raw = await readFile(file, 'utf8')
    if (raw !== formatted) {
      const original = JSON.parse(raw)
      if (!thumbConfirmed || original.thumbnail_data !== null || !same(original, row))
        throw Error('Backup de metadados diverge do registro atual.')
    }
    return sha256(raw)
  }
  return sha256(formatted)
}

async function records(folder) {
  try {
    return (await readFile(join(folder, 'journal.jsonl'), 'utf8'))
      .split('\n')
      .filter(Boolean)
      .flatMap(line => {
        try {
          return [JSON.parse(line)]
        } catch {
          return []
        } // Um desligamento pode deixar a última linha incompleta.
      })
  } catch (cause) {
    if (cause.code === 'ENOENT') return []
    throw cause
  }
}

async function verifyBackup(folder, plan, history, digest) {
  const raw = await readFile(completedFile(folder), 'utf8')
  if (
    !history.some(entry => entry.digest === digest && entry.backupMetadataSha256 === sha256(raw)) ||
    !same(plan.asset, JSON.parse(raw))
  )
    throw Error('Backup de metadados ausente ou divergente.')
}

export async function executeMaintenance({adapter, plan, folder, change, rollback = false, verifyReferences}) {
  checkPlan(plan)
  const doFull = change === 'full' || change === 'both',
    doThumb = change === 'thumbnail' || change === 'both'
  if (
    (!doFull && !doThumb) ||
    (rollback && change !== 'full') ||
    (doFull && !plan.replacement) ||
    (doThumb && !plan.thumbnail)
  )
    throw Error('O plano não contém a alteração solicitada.')
  const digest = planDigest(plan),
    history = await records(folder)
  const note = (step, fields = {}) =>
    appendFile(
      join(folder, 'journal.jsonl'),
      JSON.stringify({at: new Date().toISOString(), digest, change, step, ...fields}) + '\n',
      {mode: 0o600, flush: true}
    )
  const thumbnailStarted = history.some(
    entry =>
      entry.digest === digest &&
      (entry.step === 'thumbnail-iniciado' || (entry.change === 'thumbnail' && entry.step === 'catalogo-iniciado'))
  )
  const fullStarted = history.some(entry => entry.digest === digest && entry.step === 'upload-iniciado')
  if (history.some(entry => entry.digest && entry.digest !== digest))
    throw Error('Este diretório já contém outro plano aprovado.')
  await adapter.assertPrivate()
  let current = await adapter.getAsset(plan.asset.id)
  const before = same(plan.asset, current),
    after = plan.replacement && same(shapeAfter(plan), current)
  if (!before && !after) throw Error('O catálogo mudou desde a simulação. Faça um novo plano.')
  const original = await readProof(folder, plan.original)
  const sourcePath = plan.asset.object_path
  const sourceReceipt =
    plan.sourceVersion ??
    history.findLast(
      entry =>
        entry.digest === digest && entry.step === 'origem-verificada' && entry.sourceSha256 === plan.original.sha256
    )?.sourceVersion
  const fresh = await adapter.describe(sourcePath)
  if (sourceReceipt) {
    if (!sameSourceVersion(sourceReceipt, fresh)) throw Error('A versão remota do original mudou. Refaça o plano.')
  } else {
    if (fresh.bytes !== plan.original.bytes || fresh.mime !== plan.asset.mime_type)
      throw Error('Metadados do original mudaram desde a simulação.')
    const source = await adapter.read(sourcePath)
    if (!source?.equals(original)) throw Error('O objeto original precisa estar disponível e com o hash aprovado.')
    const confirmed = await adapter.describe(sourcePath)
    if (!sameSourceVersion(fresh, confirmed)) throw Error('A versão remota mudou durante a conferência do original.')
    await note('origem-verificada', {sourceVersion: confirmed, sourceSha256: plan.original.sha256})
  }
  const optimized = doFull ? await readProof(folder, plan.replacement) : null
  const mini = plan.thumbnail && (doThumb || thumbnailStarted) ? await readProof(folder, plan.thumbnail) : null
  const encoded = mini?.toString('base64')
  if (rollback) {
    if (before) {
      await note('rollback-ja-restaurado')
      return {status: 'original ativo', path: plan.asset.object_path}
    }
    const references = await verifyReferences(current, plan.asset.object_path)
    await verifyBackup(folder, plan, history, digest)
    await note('rollback-iniciado', {references})
    const restored = await adapter.compareAndSet(
      view(current),
      {mime_type: plan.asset.mime_type, byte_size: plan.asset.byte_size},
      plan.asset.object_path
    )
    if (!same(plan.asset, restored)) throw Error('Restauro não confirmado. Execute status ou retome o rollback.')
    await note('rollback-confirmado')
    return {status: 'original restaurado', path: restored.object_path}
  }

  if (after) {
    if (!doFull) throw Error('Faça uma nova simulação para gerar miniatura do caminho ativo.')
    if (doThumb && (!thumbnailStarted || current.thumbnail_data !== encoded))
      throw Error('A miniatura do plano combinado mudou. Verifique o estado do catálogo.')
    await verifyBackup(folder, plan, history, digest)
    const destination = await adapter.read(plan.replacement.path, {missing: true})
    if (!matchesProof(destination, plan.replacement))
      throw Error('O destino ativo está divergente. Use rollback para retornar ao original verificado.')
    await note('substituicao-confirmada')
    return {status: 'WebP ativo', path: current.object_path}
  }

  const thumbConfirmed = thumbnailStarted && encoded === current.thumbnail_data
  if (doThumb && !thumbConfirmed && current.thumbnail_data !== null)
    throw Error('A ficha já possui miniatura. O valor existente será preservado.')
  if (!doFull && thumbConfirmed) {
    await note('miniatura-confirmada')
    return {status: 'miniatura presente', path: current.object_path}
  }
  const references = await verifyReferences(current, doFull ? plan.replacement.path : null)
  let staged = doFull ? await adapter.read(plan.replacement.path, {missing: true}) : null
  if (staged && !fullStarted) throw Error('O caminho de destino já existe fora deste plano. Nada será sobrescrito.')
  if (staged && !matchesProof(staged, plan.replacement))
    throw Error('Hash do WebP no Storage diverge. O ponteiro permanece no original.')

  const backupMetadataSha256 = await ensureBackup(folder, current, thumbConfirmed)
  await note('backup-verificado', {backupMetadataSha256, references})
  if (doThumb && !thumbConfirmed) {
    await note('thumbnail-iniciado')
    current = await adapter.compareAndSet({...view(current), thumbnail_data: null}, {thumbnail_data: encoded})
    if (!same(plan.asset, current) || current.thumbnail_data !== encoded)
      throw Error('Miniatura não confirmada. Retome o mesmo plano.')
    await note('miniatura-confirmada')
  }
  if (!doFull) return {status: 'miniatura aplicada', path: current.object_path}
  if (!staged) {
    await note('upload-iniciado')
    await adapter.upload(plan.replacement.path, optimized)
    staged = await adapter.read(plan.replacement.path)
  }
  if (!matchesProof(staged, plan.replacement))
    throw Error('Hash do WebP no Storage diverge. O ponteiro permanece no original.')
  await note('objeto-verificado')
  await note('catalogo-iniciado')
  const updated = await adapter.compareAndSet(
    view(current),
    {mime_type: 'image/webp', byte_size: plan.replacement.bytes},
    plan.replacement.path
  )
  if (!same(shapeAfter(plan), updated)) throw Error('Substituição não confirmada. Retome o mesmo plano.')
  await note('substituicao-confirmada')
  return {status: 'WebP ativo', path: updated.object_path}
}

export function coverageSql(plan) {
  checkPlan(plan)
  if (!plan.replacement) throw Error('A cobertura adicional se aplica à troca de caminho.')
  const escape = value => `'${String(value).replaceAll("'", "''")}'`
  const id = escape(plan.asset.id),
    original = escape(plan.asset.object_path),
    destination = escape(plan.replacement.path)
  return `begin read only;
select jsonb_build_object(
 'origin', ${escape(plan.origin)}, 'assetId', ${id}, 'originalPath', ${original}, 'destinationPath', ${destination},
 'observedAt', now(),
 'legacyPathHits', (select count(*) from public.legacy_character_backups b where strpos(to_jsonb(b)::text,${original})>0 or strpos(to_jsonb(b)::text,${destination})>0),
 'queuedPathHits', (select count(*) from private.tabletop_image_cleanup where object_path in (${original},${destination})),
 'teamLinks', coalesce((select jsonb_agg(link_id order by link_id) from public.tabletop_team_status where portrait_asset_id=${id}::uuid),'[]'::jsonb)
) as evidence;
commit;\n`
}

export async function thumbnailRollbackSql(plan, folder) {
  checkPlan(plan)
  if (!plan.thumbnail) throw Error('O plano não tem miniatura.')
  const thumb = await readProof(folder, plan.thumbnail),
    digest = sha256(thumb.toString('base64'))
  const {id, object_path, byte_size, uploaded_by, slot, visibility, mime_type} = plan.asset
  const versions = [{path: object_path, mime: mime_type, bytes: byte_size}]
  if (plan.replacement) versions.push({path: plan.replacement.path, mime: 'image/webp', bytes: plan.replacement.bytes})
  const versionMatch = versions
    .map(part => "(object_path='" + part.path + "' and byte_size=" + part.bytes + " and mime_type='" + part.mime + "')")
    .join(' or ')
  const targets = targetNames
    .map(name => `${name} is not distinct from ${plan.asset[name] ? `'${plan.asset[name]}'::uuid` : 'null'}`)
    .join('\n and ')
  return `begin;
update public.media_assets set thumbnail_data=null
 where id='${id}'::uuid and (${versionMatch})
 and uploaded_by='${uploaded_by}'::uuid and slot='${slot}' and visibility='${visibility}'
 and ${targets}
 and encode(sha256(convert_to(thumbnail_data,'UTF8')),'hex')='${digest}' returning id;
commit;\n`
}
