import {AsyncLocalStorage} from 'node:async_hooks'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'

const bytes = text => Buffer.byteLength(text)
const methods = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS', 'HEAD'])
const isJson = headers => /(?:json|\+json)(?:;|$)/i.test(headers.get('content-type') ?? '')

export function createActionRecorder({tables = [], rpcs = [], functions = []} = {}) {
  const actions = new AsyncLocalStorage()
  const known = {rest: new Set(tables), rpc: new Set(rpcs), edge: new Set(functions)}

  function describe(url) {
    const segments = new URL(url).pathname.split('/').filter(Boolean)
    const [service, version, name, operation] = segments
    if (version !== 'v1') return ['other', 'other']
    if (service === 'storage') {
      if (name === 'object' && ['sign', 'info'].includes(operation)) return ['storage', operation]
      return ['storage', 'object']
    }
    if (service === 'auth') return ['auth', ['token', 'user', 'logout'].includes(name) ? name : 'other']
    if (service === 'rest') {
      const layer = name === 'rpc' ? 'rpc' : 'rest'
      const endpoint = layer === 'rpc' ? operation : name
      return [layer, known[layer].has(endpoint) ? endpoint : 'other']
    }
    if (service === 'functions') return ['edge', known.edge.has(name) ? name : 'other']
    return ['other', 'other']
  }

  function record(event) {
    actions.getStore()?.events.push(event)
  }

  async function measure(labels, execute) {
    if (actions.getStore()) throw new Error('Meça a ação filha fora da ação pai')
    const events = []
    const start = performance.now()
    await actions.run({events, reads: new Set()}, execute)
    return {...labels, elapsedMs: +(performance.now() - start).toFixed(3), events: [...events]}
  }

  function observeFetch(fetcher, hop, allowedOrigin) {
    return async (input, init) => {
      const request = new Request(input, init)
      if (new URL(request.url).origin !== allowedOrigin) throw new Error('Destino fora da fixture local')
      const method = methods.has(request.method) ? request.method : 'OTHER'
      const [service, endpoint] = describe(request.url)
      const reads = actions.getStore()?.reads
      let repeatedRead = false
      if (reads && method === 'GET') {
        const url = new URL(request.url)
        url.searchParams.sort()
        const key = createHash('sha256')
          .update(hop + ' ' + url)
          .digest('hex')
        repeatedRead = reads.has(key)
        reads.add(key)
      }
      const inputBytes = request.body ? (await request.clone().arrayBuffer()).byteLength : 0
      const expectedJson = isJson(request.headers)
      const start = performance.now()
      try {
        const response = await fetcher(request)
        record({
          kind: 'request',
          hop,
          method,
          service,
          endpoint,
          status: response.status,
          inputBytes,
          repeatedRead,
          inputJsonBytes: expectedJson ? inputBytes : 0,
          json: isJson(response.headers),
          media: /^image\//.test(response.headers.get('content-type') ?? ''),
          outputBytes: (await response.clone().arrayBuffer()).byteLength,
          elapsedMs: +(performance.now() - start).toFixed(3),
        })
        return response
      } catch (error) {
        record({
          kind: 'request',
          hop,
          method,
          service,
          endpoint,
          inputBytes,
          repeatedRead,
          result: request.signal.aborted || error.name === 'AbortError' ? 'cancelled' : 'error',
          elapsedMs: +(performance.now() - start).toFixed(3),
        })
        throw error
      }
    }
  }

  function realtime(kind, service, payload) {
    record({kind, service, ...(payload === undefined ? {} : {payloadBytes: bytes(JSON.stringify(payload))})})
  }

  return {measure, observeFetch, realtime}
}
