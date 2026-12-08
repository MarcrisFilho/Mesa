import {catalogOf} from '../../domain/rules/combat-attacks.js'
import {officialWeaponGlyphs} from './weapon-glyphs.js'

const normalize = value =>
  typeof value === 'string'
    ? value
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
    : ''

const aliases = {
  ataque_desarmado: 'desarmado',
  golpe_desarmado: 'desarmado',
  desarmado: 'desarmado',
  unarmed: 'desarmado',
  soco: 'desarmado',
  adaga: 'punhal',
  facao: 'machete',
  foice: 'gadanho',
}
const catalogIcon = id => (Object.hasOwn(officialWeaponGlyphs, id) ? id : null)
const referenceIcon = id => catalogIcon(normalize(typeof id === 'string' ? id.replace(/^official-item:/i, '') : id))
const nameIcon = name => {
  const key = normalize(name).replace(/(?:_(?:modificad[ao]|amaldicoad[ao]))+$/, '')
  return catalogIcon(key) ?? (Object.hasOwn(aliases, key) ? aliases[key] : null)
}

function classificationIcon(value) {
  const type = normalize(value)
  const named = nameIcon(value)
  if (named) return named
  if (/(?:^|_)(?:improvisad[ao]|improvised)(?:_|$)/.test(type)) return 'improvisada'
  if (/(?:^|_)(?:pesad[ao]|heavy)(?:_|$)/.test(type) || type === 'distancia_duas_maos') return 'armamento_pesado'
  if (/^(?:(?:arma_de_)?fogo_(?:de_)?(?:duas_maos|long[ao])|arma_longa|rifle|long_gun)(?:_|$)/.test(type))
    return 'fuzil_de_caca'
  if (/^(?:(?:arma_de_)?fogo(?:_(?:de_)?(?:leve|curt[ao]|uma_mao))?|arma_curta|sidearm|handgun)$/.test(type))
    return 'pistola'
  if (/^(?:corpo_a_corpo|melee|arma_branca)(?:_|$)/.test(type)) return 'arma_branca'
  if (/^(?:disparo|arma_de_disparo|ranged|a_distancia|distancia)(?:_|$)/.test(type)) return 'arco'
  return null
}

export function resolveWeaponIcon(attack, snapshot) {
  if (attack.source === 'unarmed' || attack.id === 'unarmed') return 'desarmado'
  const mechanics = snapshot?.mechanics
  const properties = mechanics?.properties
  const catalogId = referenceIcon(properties?.catalog_id)
  if (catalogId) return catalogId

  // Snapshots antigos podem guardar o identificador apenas no registro serializado.
  const catalog = catalogOf(snapshot)
  const weapon =
    referenceIcon(catalog?.id) ??
    referenceIcon(snapshot?.origin?.id) ??
    nameIcon(snapshot?.origin?.label) ??
    nameIcon(catalog?.nome) ??
    referenceIcon(attack.id) ??
    nameIcon(attack.name)
  if (weapon) return weapon

  for (const classification of [
    catalog?.grupo,
    catalog?.subgrupo,
    properties?.catalog_subgroup,
    mechanics?.type,
    attack.kind,
  ]) {
    const fallback = classificationIcon(classification)
    if (fallback) return fallback
  }
  return 'armamento'
}
