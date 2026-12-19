// Endereço, flag e a janela separada do navegador (uma por campanha). Carregado pelo Tabletop
// e pela Central: não importa nada do mural.
export const muralEnabled = import.meta.env?.VITE_MURAL_INVESTIGACAO === 'true'
export const muralPath = campaignId => `/campanhas/${campaignId}/mural`

// A Central dentro do Tabletop pede a janela do mural por este evento.
export const OPEN_MURAL = 'mesa:abrir-mural'

const windows = new Map()
const channelName = campaignId => 'mesa-mural:' + campaignId

// Chame direto do clique. Devolve 'opened', 'focused' ou 'blocked'.
export function openMural(campaignId, host = window) {
  const known = windows.get(campaignId)
  if (known && !known.closed) {
    known.focus()
    return 'focused'
  }
  const screen = host.screen ?? {}
  const width = Math.min(1440, Math.round((screen.availWidth || 1280) * 0.86)),
    height = Math.min(920, Math.round((screen.availHeight || 800) * 0.88))
  const left = Math.round((screen.availLeft ?? 0) + ((screen.availWidth || width) - width) / 2),
    top = Math.round((screen.availTop ?? 0) + ((screen.availHeight || height) - height) / 2)
  // Endereço vazio: se a janela já existe (o Tabletop foi recarregado), ela volta para a
  // frente sem recarregar.
  const opened = host.open(
    '',
    'mesa-mural-' + campaignId,
    `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=no`
  )
  if (!opened || opened.closed) return 'blocked'
  windows.set(campaignId, opened)
  let path = ''
  try {
    path = opened.location.pathname
  } catch {
    /* Janela navegou para outro site. */
  }
  const target = muralPath(campaignId)
  const fresh = path !== target
  // O endereço leva só o id da campanha. A sessão vem do armazenamento do próprio site.
  if (fresh) opened.location.replace(target)
  opened.focus()
  return fresh ? 'opened' : 'focused'
}

// Conversa entre as janelas do mesmo navegador, isolada por campanha e sem dados de pista.
export function muralLink(campaignId, onMessage) {
  let channel
  try {
    channel = new BroadcastChannel(channelName(campaignId))
    channel.onmessage = event => onMessage?.(event.data ?? {})
  } catch {
    /* Sem BroadcastChannel as janelas só não trocam avisos. */
  }
  return {
    send: message => channel?.postMessage(message),
    close: () => channel?.close(),
  }
}
