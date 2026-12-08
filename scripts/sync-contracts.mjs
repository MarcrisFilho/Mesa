// Deterministic embedded contract generation. --check never writes files.
import {readFile, writeFile} from 'node:fs/promises'
import {contracts} from '../src/domain/contracts.js'
const path = new URL('../supabase/migrations/20261105120000_character_creation_foundation.sql', import.meta.url)
const before = await readFile(path, 'utf8')
// Deduplicate repeated sub-schemas; references are internal constants, never remote URLs.
const nodes = new Map()
const entries = []
function intern(schema) {
  const serialized = JSON.stringify(schema)
  if (nodes.has(serialized)) return {$ref: nodes.get(serialized)}
  const name = `node_${nodes.size}`
  nodes.set(serialized, name)
  const compact = {...schema}
  if (schema.properties)
    compact.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, s]) => [k, intern(s)]))
  for (const k of ['items', 'not', 'additionalProperties'])
    if (typeof schema[k] === 'object') compact[k] = intern(schema[k])
  if (schema.oneOf) compact.oneOf = schema.oneOf.map(intern)
  entries.push([name, compact])
  return {$ref: name}
}
const roots = Object.entries(contracts).map(([name, schema]) => [name, intern(schema)])
const block = `-- BEGIN GENERATED CONTRACTS\ncreate function private.contract_schema(kind text) returns jsonb language sql immutable set search_path='' as $$\n select case kind\n${[...roots, ...entries].map(([k, v]) => ` when '${k}' then $contract$${JSON.stringify(v)}$contract$::jsonb`).join('\n')}\n else null end;\n$$;\n-- END GENERATED CONTRACTS`
const eol = before.includes('\r\n') ? '\r\n' : '\n'
const after = before.replace(/-- BEGIN GENERATED CONTRACTS[\s\S]*?-- END GENERATED CONTRACTS/, () =>
  block.replaceAll('\n', eol)
)
if (process.argv.includes('--check')) {
  if (after !== before) throw new Error('SQL contracts differ: run node scripts/sync-contracts.mjs')
  console.log('SQL/JavaScript contracts synchronized')
} else await writeFile(path, after)
