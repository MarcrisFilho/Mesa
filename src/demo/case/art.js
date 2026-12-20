import {ARRIVALS, MAP, SIZES} from './documents.js'

// Arte própria da demo, em SVG montado aqui. Dentro de <img> não há acesso às fontes da página,
// então o texto usa famílias do sistema.
const svg = (w, h, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`
const MONO = `font-family="'Courier New', monospace"`
const SERIF = `font-family="Georgia, 'Times New Roman', serif"`
const paper = (id, tone) =>
  `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".7 .5" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 ${tone} 0 0 0 0 ${tone * 0.8} 0 0 0 0 ${tone * 0.5} 0 0 0 .34 -.08"/></filter>`

// Código de barras decorativo, sempre igual.
function bars(x, y, width, height) {
  let out = '',
    at = x,
    seed = 17
  while (at < x + width) {
    seed = (seed * 73 + 41) % 101
    const thick = 2 + (seed % 5)
    out += `<rect x="${at}" y="${y}" width="${thick}" height="${height}"/>`
    at += thick + 3 + (seed % 4)
  }
  return out
}

export function ticketSvg() {
  const {w, h} = SIZES.ticket
  const shape = `M28 34 L852 22 L868 150 L846 172 L872 214 L838 262 L870 318 L832 372 L858 420 L816 498 L34 494 L22 360 L36 330 L20 250 Z`
  return svg(
    w,
    h,
    `<defs>${paper('p', 0.36)}<clipPath id="c"><path d="${shape}"/></clipPath></defs>
<path d="${shape}" fill="#cbb084"/>
<g clip-path="url(#c)">
<rect width="${w}" height="${h}" filter="url(#p)"/>
<path d="M0 180 L380 150 L900 210 M250 0 L300 280 L270 520 M620 0 L590 260 L660 520" stroke="#8f7546" stroke-width="3" opacity=".45" fill="none"/>
<path d="M0 183 L380 153 L900 213" stroke="#ecd9b4" stroke-width="2" opacity=".5" fill="none"/>
<ellipse cx="700" cy="420" rx="170" ry="70" fill="#4a3a22" opacity=".16"/>
</g>
<g fill="#2a2117" ${MONO} font-weight="700">
<text x="70" y="96" font-size="34" letter-spacing="10">FERROVIA NORTE</text>
<rect x="70" y="116" width="700" height="4"/>
<text x="70" y="176" font-size="24" letter-spacing="4">TREM</text>
<text x="70" y="274" font-size="104">06</text>
<text x="300" y="176" font-size="24" letter-spacing="4">EMBARQUE</text>
<text x="300" y="274" font-size="104">23:17</text>
<text x="70" y="342" font-size="24" letter-spacing="4">DESTINO</text>
</g>
<g fill="#2a2117" opacity=".75"><path d="M72 366 q40 -14 74 4 t86 -2 t70 6 t92 -4 t60 4 l0 26 q-50 12 -96 0 t-90 4 t-80 -4 t-116 2 Z" opacity=".75"/><path d="M110 372 l14 20 M170 366 l-8 28 M240 370 l20 18 M330 368 l-12 26" stroke="#cbb084" stroke-width="4"/></g>
<g fill="#2a2117">${bars(72, 424, 420, 46)}</g>
<g fill="none" stroke="#8f2929" stroke-width="5" opacity=".7" transform="rotate(-12 690 420)"><rect x="590" y="384" width="200" height="66" rx="6"/></g>
<text x="690" y="428" fill="#8f2929" opacity=".8" font-size="30" ${MONO} font-weight="700" text-anchor="middle" transform="rotate(-12 690 420)" letter-spacing="3">VALIDADO</text>`
  )
}

export function registerSvg() {
  const {w, h} = SIZES.register
  const rows = ARRIVALS.map((row, index) => {
    const y = 420 + index * 130
    return `<text x="90" y="${y}" font-size="52">${row.time}</text><text x="300" y="${y}" font-size="36">${row.train}</text><text x="410" y="${y}" font-size="36">Plataforma ${row.platform}</text><path d="M70 ${y + 36} H730" stroke="#6b5d45" stroke-width="2" opacity=".6"/>`
  }).join('')
  return svg(
    w,
    h,
    `<defs>${paper('p', 0.5)}</defs>
<rect x="14" y="14" width="${w - 28}" height="${h - 28}" fill="#e3d8bf"/>
<rect x="14" y="14" width="${w - 28}" height="${h - 28}" filter="url(#p)" opacity=".7"/>
<rect x="44" y="44" width="${w - 88}" height="${h - 88}" fill="none" stroke="#6b5d45" stroke-width="3"/>
<g fill="#2a2117" ${MONO} font-weight="700">
<text x="90" y="126" font-size="28" letter-spacing="8">ESTAÇÃO NORTE</text>
<text x="86" y="216" font-size="74" ${SERIF} letter-spacing="4">CHEGADAS</text>
<path d="M70 250 H730" stroke="#2a2117" stroke-width="5"/>
<g font-size="24" letter-spacing="3" opacity=".8"><text x="90" y="310">HORA</text><text x="300" y="310">TREM</text><text x="410" y="310">PARADA</text></g>
<path d="M70 334 H730" stroke="#6b5d45" stroke-width="2"/>
${rows}</g>
<g fill="none" stroke="#6b5d45" stroke-width="2" opacity=".5"><path d="M70 846 H730 M70 906 H730 M70 966 H500"/></g>
<text x="90" y="894" fill="#3a4a63" font-size="32" ${SERIF} font-style="italic" opacity=".85">Conferido no turno da noite.</text>
<circle cx="640" cy="936" r="60" fill="none" stroke="#8f2929" stroke-width="5" opacity=".6"/>
<text x="640" y="946" fill="#8f2929" opacity=".7" font-size="26" text-anchor="middle" ${MONO} font-weight="700">NORTE</text>`
  )
}

export function mapSvg() {
  const {width: w, height: h, square} = MAP
  let grid = ''
  for (let x = square; x < w; x += square) grid += `M${x} 60V${h - 60}`
  for (let y = square; y < h; y += square) grid += `M60 ${y}H${w - 60}`
  let boards = ''
  for (let y = 60; y < h - 60; y += 34) boards += `M60 ${y}H${w - 60}`
  const cabinet = y =>
    `<g transform="translate(92 ${y})"><rect width="92" height="118" rx="4" fill="#3d4540" stroke="#171a18" stroke-width="4"/><path d="M8 40H84M8 78H84" stroke="#171a18" stroke-width="3"/><path d="M36 20h20M36 58h20M36 96h20" stroke="#b6a78b" stroke-width="5" stroke-linecap="round"/></g>`
  return svg(
    w,
    h,
    `<defs><radialGradient id="l" cx=".72" cy=".34" r=".62"><stop offset="0" stop-color="#ffd891" stop-opacity=".34"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><radialGradient id="v" cx=".5" cy=".5" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="#12100e"/>
<rect x="60" y="60" width="${w - 120}" height="${h - 120}" fill="#4d3c2a"/>
<path d="${boards}" stroke="#2f2418" stroke-width="2" opacity=".75"/>
<path d="M260 60V94M540 94V128M420 196V230M760 230V264M340 366V400M620 468V502M900 536V570M480 638V672M820 672V706" stroke="#2f2418" stroke-width="3"/>
<rect x="440" y="300" width="300" height="230" fill="#5c2a25" stroke="#8c6a48" stroke-width="6"/><rect x="462" y="322" width="256" height="186" fill="none" stroke="#8c6a48" stroke-width="2"/>
<path d="${grid}" stroke="#e5dfd0" stroke-width="1.5" opacity=".2"/>
${cabinet(120)}${cabinet(252)}${cabinet(384)}
<g><rect x="760" y="196" width="300" height="140" rx="6" fill="#6b4a2c" stroke="#24180d" stroke-width="5"/><rect x="772" y="208" width="276" height="116" fill="none" stroke="#8a6440" stroke-width="3"/>
<rect x="806" y="336" width="104" height="30" rx="3" fill="#573b22" stroke="#24180d" stroke-width="4"/><circle cx="858" cy="351" r="6" fill="#d6b25e"/>
<rect x="800" y="222" width="66" height="86" fill="#e3d8bf" transform="rotate(-9 833 265)"/><path d="M812 244l40 -6M814 258l40 -6M816 272l30 -5" stroke="#6b5d45" stroke-width="3"/>
<g transform="translate(934 222)"><rect width="96" height="56" rx="6" fill="#2b2f2c" stroke="#111" stroke-width="3"/><circle cx="26" cy="28" r="15" fill="#151715" stroke="#b6a78b" stroke-width="2"/><rect x="50" y="14" width="36" height="14" fill="#c8a34f"/><path d="M52 42h30" stroke="#b6a78b" stroke-width="3"/><path d="M84 0L110 -34" stroke="#777" stroke-width="4"/></g></g>
<g><rect x="870" y="112" width="84" height="64" rx="12" fill="#3b2418" stroke="#170e08" stroke-width="4"/></g>
<rect x="500" y="46" width="220" height="22" fill="#7c94a0" stroke="#20262a" stroke-width="4"/><path d="M573 46v22M646 46v22" stroke="#20262a" stroke-width="4"/>
<g><rect x="230" y="${h - 74}" width="130" height="24" fill="#8a6440" stroke="#24180d" stroke-width="4"/><path d="M230 ${h - 74}A130 130 0 0 1 360 ${h - 204}" fill="none" stroke="#e5dfd0" stroke-width="2" stroke-dasharray="8 8" opacity=".5"/></g>
<g fill="#5b4126" stroke="#24180d" stroke-width="4"><rect x="1010" y="560" width="104" height="72"/><path d="M1010 560l104 72M1114 560l-104 72"/></g>
<rect x="60" y="60" width="${w - 120}" height="${h - 120}" fill="url(#l)"/><rect width="${w}" height="${h}" fill="url(#v)"/>
<rect x="60" y="60" width="${w - 120}" height="${h - 120}" fill="none" stroke="#1b1714" stroke-width="14"/>
<text x="600" y="${h - 22}" text-anchor="middle" fill="#b6a78b" font-size="24" letter-spacing="8" ${MONO}>SALA DO CHEFE</text>`
  )
}

export const svgBlob = text => new Blob([text], {type: 'image/svg+xml'})
export const svgUrl = text => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text)

// Retrato de Lia para o mapa: ficha redonda, casaco escuro e cachecol vermelho.
export const tokenSvg = () =>
  svg(
    200,
    200,
    `<defs><clipPath id="t"><circle cx="100" cy="100" r="88"/></clipPath></defs>
<circle cx="100" cy="100" r="98" fill="#17110d"/><circle cx="100" cy="100" r="93" fill="#c9a86a"/>
<g clip-path="url(#t)"><rect width="200" height="200" fill="#5f6f69"/><path d="M0 0 H200 V70 Q100 110 0 60 Z" fill="#7c8c83"/>
<path d="M18 200 Q24 146 72 138 L128 138 Q176 146 182 200 Z" fill="#26282c"/>
<path d="M100 200 L82 140 L118 140 Z" fill="#383b41"/>
<path d="M52 92 Q44 30 100 28 Q156 30 148 92 Q150 124 134 130 L66 130 Q50 124 52 92 Z" fill="#2c1b14"/>
<path d="M84 112 H116 V146 Q100 158 84 146 Z" fill="#a9714f"/>
<path d="M66 82 Q66 52 100 52 Q134 52 134 82 Q134 124 100 128 Q66 124 66 82 Z" fill="#c48a64"/>
<path d="M62 86 Q60 46 102 44 Q140 46 138 86 Q128 62 104 62 Q84 76 62 86 Z" fill="#2c1b14"/>
<path d="M78 84 h14 M108 84 h14" stroke="#23150f" stroke-width="4" stroke-linecap="round"/>
<circle cx="86" cy="91" r="3.6" fill="#1b100b"/><circle cx="115" cy="91" r="3.6" fill="#1b100b"/>
<path d="M100 92 l-4 14 h7 M90 115 q10 5 20 0" stroke="#7d4a33" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M64 134 Q100 160 136 134 L142 152 Q100 180 58 152 Z" fill="#a5302b"/><path d="M116 152 l16 34 l-16 6 l-12 -34 Z" fill="#8a2521"/></g>`
  )
