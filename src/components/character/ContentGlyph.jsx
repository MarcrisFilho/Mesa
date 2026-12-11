import {
  Backpack,
  Bomb,
  BookOpen,
  Boxes,
  Brain,
  Eye,
  Fingerprint,
  FlaskConical,
  Gem,
  Ghost,
  Droplet,
  Hourglass,
  Package,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Wrench,
  Zap,
} from 'lucide-react'
import {fallbackWeaponGlyphs, officialWeaponGlyphs} from './weapon-glyphs.js'
import {resolveWeaponIcon} from './weapon-icon.js'

// Ícone de cada conteúdo da ficha (inventário, habilidades e rituais), no catálogo e na lista.
const ELEMENT_ICONS = {sangue: Droplet, morte: Hourglass, conhecimento: Brain, energia: Zap, medo: Ghost}
const SECTION_ICONS = {Munições: Boxes, Proteções: Shield, 'Itens Amaldiçoados': Skull}
const SUBGROUP_ICONS = {Acessórios: Gem, Explosivos: Bomb, Operacionais: Backpack, Paranormais: Sparkles}
const FAMILY_ICONS = {combatente: Swords, especialista: Wrench, ocultista: Eye, origens: Fingerprint}

const elementKey = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

function WeaponGlyph({snapshot, attack, size}) {
  const icon = resolveWeaponIcon(attack ?? {}, snapshot)
  const glyph = officialWeaponGlyphs[icon] ?? fallbackWeaponGlyphs[icon]
  if (!glyph) return <Swords size={size} aria-hidden="true" />
  return (
    <svg
      className="weapon-icon"
      data-weapon-icon={icon}
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={glyph.d} transform={glyph.transform} />
    </svg>
  )
}

export function elementOf(value) {
  const key = elementKey(value)
  return ELEMENT_ICONS[key] ? key : null
}

export default function ContentGlyph({snapshot, attack, section, subgroup, family, element, homebrew, size = 22}) {
  const type = snapshot?.type
  const properties = snapshot?.mechanics?.properties ?? {}
  const sectionName = section ?? properties.catalog_section
  const subgroupName = subgroup ?? properties.catalog_subgroup
  const elementName = elementOf(element ?? snapshot?.element)
  if (type === 'weapon' || sectionName === 'Armas')
    return <WeaponGlyph snapshot={snapshot} attack={attack} size={size} />
  let Icon = null
  if (type === 'ritual') Icon = (elementName && ELEMENT_ICONS[elementName]) ?? BookOpen
  else if (SECTION_ICONS[sectionName]) Icon = SECTION_ICONS[sectionName]
  else if (SUBGROUP_ICONS[subgroupName]) Icon = SUBGROUP_ICONS[subgroupName]
  else if (family === 'paranormal' || (elementName && ['ability', 'power'].includes(type)))
    Icon = ELEMENT_ICONS[elementName] ?? Sparkles
  else if (FAMILY_ICONS[family]) Icon = FAMILY_ICONS[family]
  else if (type === 'power') Icon = Zap
  else if (type === 'ability') Icon = Sparkles
  else if (type === 'equipment') Icon = Backpack
  else if (homebrew) Icon = FlaskConical
  else Icon = Package
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
}
