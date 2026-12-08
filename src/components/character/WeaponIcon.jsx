import {fallbackWeaponGlyphs, officialWeaponGlyphs} from './weapon-glyphs.js'
import {resolveWeaponIcon} from './weapon-icon.js'

export default function WeaponIcon({attack, snapshot}) {
  const icon = resolveWeaponIcon(attack, snapshot)
  const {d, transform} = officialWeaponGlyphs[icon] ?? fallbackWeaponGlyphs[icon]
  return (
    <svg
      className="weapon-icon"
      data-weapon-icon={icon}
      viewBox="0 0 48 48"
      width="44"
      height="44"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} transform={transform} />
    </svg>
  )
}
