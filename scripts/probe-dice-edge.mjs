import {readFile} from 'node:fs/promises'
import {lookup} from 'node:dns/promises'
import {performance} from 'node:perf_hooks'

const lines = (await readFile(new URL('../.env.local', import.meta.url), 'utf8')).split(/\r?\n/)
const value = lines
  .find(line => /^VITE_SUPABASE_URL=/.test(line))
  ?.slice('VITE_SUPABASE_URL='.length)
  .trim()
  .replace(/^['"]|['"]$/g, '')
if (!value) throw Error('VITE_SUPABASE_URL não configurada.')
const endpoint = new URL('/functions/v1/dice-roll', value)
const dnsStarted = performance.now(),
  address = await lookup(endpoint.hostname)
console.log(
  JSON.stringify({probe: 'dns', ms: Number((performance.now() - dnsStarted).toFixed(1)), family: address.family})
)
for (let i = 0; i < 3; i++) {
  const started = performance.now()
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: '{}',
      signal: AbortSignal.timeout(10000),
    })
    await response.arrayBuffer()
    const ray = response.headers.get('cf-ray')
    console.log(
      JSON.stringify({
        probe: 'unauthenticated-edge',
        sample: i + 1,
        status: response.status,
        ms: Number((performance.now() - started).toFixed(1)),
        edgeRegion:
          response.headers.get('x-sb-edge-region') ??
          response.headers.get('x-supabase-region') ??
          ray?.split('-').at(-1) ??
          null,
        serverTiming: response.headers.get('server-timing'),
      })
    )
  } catch (error) {
    console.log(
      JSON.stringify({
        probe: 'unauthenticated-edge',
        sample: i + 1,
        error: error.name,
        ms: Number((performance.now() - started).toFixed(1)),
      })
    )
  }
}
