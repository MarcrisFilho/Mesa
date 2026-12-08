// Medidas do navegador, sem bloquear a rolagem ou transmitir dados adicionais.
const traces = new Map()
const now = () => performance.now()
function publish(trace) {
  if (typeof window === 'undefined') return
  const rows = (window.__mesaRollTimings ??= [])
  if (!rows.includes(trace)) rows.push(trace)
  if (rows.length > 20) rows.shift()
  window.__mesaRollTimings = rows
  try {
    if (window.localStorage?.getItem('mesaRollTrace') === '1') console.debug('[MESA rolagem]', trace)
  } catch {
    /* storage indisponível */
  }
}
export function beginRollTrace(commandId) {
  const started = now(),
    trace = {
      commandId,
      visualMs: null,
      visualFrameMs: null,
      requestStartMs: null,
      confirmedMs: null,
      resultRenderMs: null,
      resultFrameMs: null,
      realtimeMs: null,
      serverTiming: null,
    }
  traces.set(commandId, {started, trace})
  if (traces.size > 20) traces.delete(traces.keys().next().value)
  publish(trace)
  return {
    visual() {
      trace.visualMs = now() - started
      publish(trace)
      if (typeof requestAnimationFrame === 'function')
        requestAnimationFrame(() => {
          trace.visualFrameMs = now() - started
          publish(trace)
        })
    },
    request() {
      trace.requestStartMs = now() - started
      publish(trace)
    },
    confirmed(response) {
      trace.confirmedMs = now() - started
      trace.serverTiming = response?.headers?.get?.('server-timing') ?? null
      publish(trace)
    },
    rendered() {
      trace.resultRenderMs = now() - started
      publish(trace)
      if (typeof requestAnimationFrame === 'function')
        requestAnimationFrame(() => {
          trace.resultFrameMs = now() - started
          publish(trace)
        })
    },
  }
}
export function markRollRealtime(commandId) {
  const entry = traces.get(commandId)
  if (!entry) return
  entry.trace.realtimeMs = now() - entry.started
  publish(entry.trace)
  traces.delete(commandId)
}
