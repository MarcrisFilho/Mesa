// Copiar e colar tokens (Ctrl+C / Ctrl+V do mestre): funções puras, sem rede.
import {normalizeRotation, tabletopTokenAppearance, tabletopVariantFile} from './tabletop-token-motion.js'

const NAME_LIMIT = 90
const clamp = value => Math.round(Math.min(0.98, Math.max(0.02, value)) * 10000) / 10000

/** "Zumbi" vira "Zumbi 2", depois "Zumbi 3", pulando os números já usados. */
export function nextCopyName(name, taken = []) {
  const used = new Set(
    [...taken].map(item =>
      String(item ?? '')
        .trim()
        .toLowerCase()
    )
  )
  const [, base, number] = /^(.*?)(?:\s+(\d{1,4}))?$/.exec(name.trim())
  for (let next = Number(number ?? 1) + 1; ; next++) {
    const suffix = ' ' + next
    const candidate = (base || name.trim()).slice(0, NAME_LIMIT - suffix.length).trimEnd() + suffix
    if (!used.has(candidate.toLowerCase())) return candidate
  }
}

/** Imagem que o token mostra agora. `reusable`: já é da campanha e outro token pode apontar para ela. */
export function copiedTokenImage(token, teamMember) {
  const variant = tabletopVariantFile(token) ?? null
  const assetId = variant ? null : (tabletopTokenAppearance(token, teamMember).assetId ?? null)
  return {variant, assetId, reusable: !variant && assetId === (token.image_asset_id ?? null)}
}

/** NPCs com ficha e criaturas ganham ficha própria na cópia; os demais viram token avulso. */
export const copiesSheet = entity => Boolean(entity && ['npc', 'creature', 'other'].includes(entity.kind))

/** A ficha de criatura guarda o próprio nome; sem isto, salvar a cópia voltaria ao nome do original. */
export function copiedSheet(sheet, name) {
  const creature = sheet?.modules?.creature_v1
  return creature ? {...sheet, modules: {...sheet.modules, creature_v1: {...creature, name}}} : sheet
}

/**
 * Onde colar: no mouse, se ele estiver sobre o mapa; senão, ao lado do original.
 * `step` afasta colagens repetidas no mesmo ponto, para uma não cobrir a outra.
 */
export function pasteSpot(token, pointer, step = 0) {
  const shift = 0.04 * (pointer ? step : step + 1)
  const move = value => clamp(value + shift > 0.98 ? value - shift : value + shift)
  const from = pointer ?? {x: Number(token.x), y: Number(token.y)}
  return {x: move(from.x), y: move(from.y)}
}

/** Campos aceitos no INSERT de tabletop_tokens. */
export function copiedTokenRow(token, {sceneId, spot, name, imageId = null, entityId = null}) {
  return {
    scene_id: sceneId,
    ...(entityId ? {campaign_character_id: entityId} : {}),
    // Nome escondido continua escondido: o banco exige "Desconhecido" nesse caso.
    display_name: token.name_visible ? name : token.display_name,
    name_visible: token.name_visible,
    visibility: token.visibility,
    visual_state: token.visual_state,
    image_asset_id: imageId,
    size: Number(token.size),
    x: spot.x,
    y: spot.y,
  }
}

/** Giro e espelho não entram no INSERT; devolve null quando não há o que aplicar. */
export function copiedTokenTransform(token) {
  const rotation = normalizeRotation(Number(token.rotation) || 0)
  return rotation || token.flipped ? {rotation, flipped: Boolean(token.flipped)} : null
}
