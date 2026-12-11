// Camadas dos tokens e arrastar entidades para o mapa: funções puras, sem rede.

/** Tipo usado no dataTransfer quando o mestre arrasta uma entidade do painel para o mapa. */
export const TOKEN_DRAG_TYPE = 'application/x-mesa-token'

const layerOf = token => {
  const value = Number(token?.layer)
  return Number.isFinite(value) ? value : 0
}

/** Ordena do fundo para a frente. Empate mantém a ordem recebida (estável). */
export function byLayer(tokens = []) {
  return tokens
    .map((token, index) => ({token, index}))
    .sort((a, b) => layerOf(a.token) - layerOf(b.token) || a.index - b.index)
    .map(item => item.token)
}

/** A coluna `layer` só existe depois da migração das camadas. */
export function layersAvailable(tokens = []) {
  return tokens.length === 0 || tokens.some(token => token && 'layer' in token)
}

/**
 * Nova ordem (ids do fundo para a frente) depois de uma ação de camada.
 * Ações: front, back, forward, backward. Devolve null quando nada muda.
 */
export function moveLayer(tokens, tokenId, action) {
  const ids = byLayer(tokens).map(token => token.id)
  const from = ids.indexOf(tokenId)
  if (from < 0) return null
  const last = ids.length - 1
  const to =
    action === 'front'
      ? last
      : action === 'back'
        ? 0
        : action === 'forward'
          ? Math.min(last, from + 1)
          : action === 'backward'
            ? Math.max(0, from - 1)
            : from
  if (to === from) return null
  ids.splice(from, 1)
  ids.splice(to, 0, tokenId)
  return ids
}

/** Reordena uma lista de ids movendo `id` para a posição `index` (já sem ele). */
export function placeId(ids, id, index) {
  const rest = ids.filter(item => item !== id)
  const at = Math.max(0, Math.min(rest.length, index))
  rest.splice(at, 0, id)
  return rest.join() === ids.join() ? null : rest
}

/** Posição relativa (0 a 1) de um ponto da tela dentro do retângulo do mapa, com margem. */
export function dropPoint(rect, clientX, clientY, margin = 0.02) {
  if (!rect || !rect.width || !rect.height) return null
  const clamp = value => Math.round(Math.min(1 - margin, Math.max(margin, value)) * 10000) / 10000
  return {x: clamp((clientX - rect.left) / rect.width), y: clamp((clientY - rect.top) / rect.height)}
}

/** Membros do elenco que ainda não têm token nesta cena. */
export function missingCast(cast = [], tokens = []) {
  const present = new Set(
    tokens.flatMap(token => [token.campaign_character_id, token.narrative_npc_id]).filter(Boolean)
  )
  return cast.filter(entry => !present.has(entry.campaign_character_id ?? entry.narrative_npc_id))
}

/** Chave usada pelo painel do mestre ("character:id" ou "npc:id") para um membro do elenco. */
export function castKey(entry) {
  return entry.narrative_npc_id ? 'npc:' + entry.narrative_npc_id : 'character:' + entry.campaign_character_id
}
