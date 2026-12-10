const profile = d => ({d, transform: 'rotate(-24 24 24)'})
const outline = d => ({d})
const diagonal = d => ({d, transform: 'rotate(-45 24 24)'})

// Desenhos próprios, em uma prancheta de 48 × 48, com margens para o traço.
export const officialWeaponGlyphs = {
  // Armas simples e ataque alternativo.
  coronhada: profile('M6 18h23l6 3h5v5h-9l-5 5H15l-7 4H5l2-12z M16 22h9l-5 5h-6z M8 16l-2-2m5 0 2-3 M5 29l-2 2'),
  faca: outline('M13 31 29 12c5-6 11-6 12-5-1 9-9 20-23 27z M13 31l-7 8a3 3 0 0 0 4 4l8-9 M9 36l4 4'),
  martelo: outline('M18 14l9-8 7 7 4-1 5 5-4 6-5-3-6 4z M23 20 8 36a3 3 0 0 0 4 4l16-16'),
  punhal: outline('M12 29 24 15 41 7l-8 17-14 12z M12 29l-4-2m11 9 2 4 M14 32l-7 7 3 3 7-7 M16 32 35 13'),
  bastao: outline('M8 32 29 7q5-5 10-1t1 9L19 39l-8 5-5-4z M11 30l8 7 M8 35l6 5'),
  machete: diagonal('M15 21H5a3 3 0 0 0 0 6h10z M15 19v10 M15 21H39l8 3q-1 6-9 6L15 27 M18 25H37 M8 22.5v3 M11 22.5v3'),
  lanca: outline('M6 42l24-26 M27 13l15-8-6 16-5-2z M5 41l3 3 M25 19l5 5'),
  cajado: outline('M7 41 38 7a3 3 0 0 1 4 4L11 45z M32 14l4 4 M35 11l4 4 M11 37l4 4 M14 34l4 4'),
  arco: diagonal(
    'M22 4C30 10 33 16 33 24S30 38 22 44 M22 4q-3 0-4 2 M22 44q-3 0-4-2 M19 6 11 24l8 18 M11 24H42 M38 20l5 4-5 4 M13 24l-4-3m4 3-4 3'
  ),
  besta: outline('M12 33h22v5l-8 4-6-5h-8z M24 8v25 M20 12l4-4 4 4 M8 18q8 8 16 7t16-7 M8 18l16 13 16-13'),
  pistola: profile('M7 16h34v8H25l-2 13H12l2-14H7z M8 20h30 M25 24h5l-2 5h-4 M15 30h5'),
  revolver: profile('M7 18h14l5-4h16v6H30l-2 6h-8l-2 11H8l4-14H7z M21 18h7v6h-7z M20 26h7l-2 5h-6'),
  fuzil_de_caca: profile('M3 23 17 21H46v2.5H34v2H23l-3 1-8 2-8 3z M23 25.5q0 4 4 4v-4 M26 21l2.5-3.2 M20 21v5.5'),

  // Armas táticas.
  machadinha: diagonal('M35 22H12a2 2 0 0 0 0 4h23 M35 28h6v-8l5-9q-8-3-16 0l5 9z'),
  nunchaku: outline('M14 17 7 36l6 3 8-20z M28 19l7 20 6-2-7-20z M16 17v-5l3-4 5-1 5 3 2 7 M10 30l6 2 M32 31l6-2'),
  corrente: outline(
    'M7 30l6-6a5 5 0 0 1 7 7l-6 6a5 5 0 0 1-7-7z M19 20l6-6a5 5 0 0 1 7 7l-6 6a5 5 0 0 1-7-7z M31 10l4-4a5 5 0 0 1 7 7l-4 4 M15 29l8-8 M28 18l8-8'
  ),
  espada: outline('M15 28 34 8l8-2-2 9-19 19z M10 23l16 16 M16 30 7 39l4 4 9-9 M20 29 37 11'),
  florete: outline('M19 27 41 5l2 2-22 22 M15 24q-4 1-5 5t6 9q7 1 10-4l-7-7 M13 33l-7 7 3 3 7-7'),
  machado: diagonal(
    'M33 22H7a2 2 0 0 0 0 4h26 M33 29h6v-9q2-5 6-10-10-4-18 0 4 5 6 10z M29 13q7-3 14 0 M33 26l3 7 3-7'
  ),
  maca: outline('M26 11l1-5 5 3 5-2 2 5 5 2-2 5 1 5-5 1-4 4-4-3-5-1 1-5-3-4z M28 25 8 41l3 4 21-18 M31 14l6 5'),
  acha: diagonal('M30 22H5a2 2 0 0 0 0 4h25 M30 22v-5l-4-7q8-4 16 0l-4 7v5 M30 26v5l-4 7q8 4 16 0l-4-7v-5 M38 24h6'),
  gadanho: outline('M7 41 31 13l4 4-24 28z M35 17Q25 7 6 15 19 2 35 9l5 4z M29 20l4 4'),
  katana: diagonal(
    'M14 22H4a2 2 0 0 0 0 4h10z M6 22l2 4 2-4 2 4 M15.5 19a1.6 5 0 0 1 0 10 1.6 5 0 0 1 0-10z M17 22C27 22 38 20 46 15.5L44.5 19.5C37 24 27 26 17 26z'
  ),
  marreta: outline('M16 12 24 5l17 15-8 8z M17 12l16 14 M22 18 7 36l5 5 16-18 M11 32l5 5'),
  montante: outline(
    'M24 3l7 9-2 15-3 3h-4l-3-3-2-15z M24 11v14 M12 26l5 5h14l5-5 1 4-4 5H15l-4-5z M21 35v8l3 2 3-2v-8 M21 39h6'
  ),
  motosserra: profile(
    'M5 23l3-8h13l4 4h15q5 0 5 4t-5 5H24l-4 4H7z M9 15v-5h11l3 6 M27 23h12 M28 28l2 3 3-3 3 3 3-3 M10 25h7'
  ),
  arco_composto: outline(
    'M18 10l10 6 3 8-3 8-10 6 M18 10v28 M14 24h27 M36 19l5 5-5 5 M14 9a4 4 0 1 0 8 0 4 4 0 1 0-8 0z M14 39a4 4 0 1 0 8 0 4 4 0 1 0-8 0z'
  ),
  balestra: outline(
    'M16 33h16l4 5-4 4h-8l-8-6z M24 6v27 M20 10l4-4 4 4 M5 16l5-4q14 13 28 0l5 4-6 5H11z M10 18l14 12 14-12 M20 32h8'
  ),
  submetralhadora: profile('M5 17h25l5 3h8v5H26l-2 14h-7l4-14h-5l-1 8H9l2-9H5z M9 16v-4h13v5 M32 21h6'),
  espingarda: profile(
    'M16 19.5H46v2H16 M22 21.5v2h6 M37 23.5h5v-2 M28 21.5h9v5h-9z M31 22.5v3 M34 22.5v3 M16 19.5 3 22v7.5l10-2 4-2h5v-4 M17 25.5q0 3.5 3.5 3.5v-3.5'
  ),
  fuzil_de_assalto: profile(
    'M15 19H40v5H15z M40 20.5h6v1.5h-6 M15 19.5 4 19v8l11-3 M18 24l-2 7h4l2-7 M24 24q1 5 3 8h4q-2-4-2-8 M18 19v-2h10v2 M41 20.5V17.5 M30 19v5'
  ),
  fuzil_de_precisao: profile(
    'M15 21H26v4H15z M26 21.5H44v1.5H26 M44 20.5h3v3.5h-3z M15 21 4 20v9l7-2.5 4-1.5 M18 25l-1 5h3l1-5 M18 15.5h10v3H18z M18 15.5l-3-1.5v6l3-1.5 M28 15.5l3-1.5v6l-3-1.5 M20 18.5V21 M26 18.5V21 M36 23l-3 8 M36 23l3 8'
  ),

  // Armas pesadas.
  bazuca: profile('M5 17h5l2 2h23l2-3h7v13h-7l-2-3H12l-2 2H5z M19 26l-2 10h6l3-10 M30 26v6 M7 21h3m28 1h3'),
  lanca_chamas: outline(
    'M8 13h3v-3h6v3h2l2 4v18l-3 3H8l-3-3V18z M10 17v16 M16 17v16 M19 31c4 10 11 9 12 0l1-7 M25 21l13-10 4 4-14 10z M35 17l2 4 M41 9l3-4m-2 9 3-1'
  ),
  metralhadora: profile(
    'M4 20h18l4-4h8v4h10v4H30l-4 3H12l-8 4z M13 24h10v10H12z M28 27l-1 7h-4 M35 24v6m0 0-5 7m5-7 5 7 M34 18h7'
  ),

  // Equipamentos de ataque e armas especiais do mesmo catálogo.
  pistola_de_dardos: profile('M8 17h19l4-4h7v10H24l-2 12h-9l2-13H8z M31 17h6 M39 18h6m-3-3 3 3-3 3 M25 23h4l-2 5h-4'),
  pistola_sinalizadora: profile('M9 15h29v10H23l-4 10H9l4-11H9z M30 15v10 M25 25l-3 5h-3 M41 14l3-3m-3 9h4m-4 5 3 3'),
  taser: profile('M8 16h23l5 4v7H20l-3 9H8l3-12H8z M16 20h12v3H16z M39 17l4-4-1 7h4l-5 6 1-6h-3z'),
  coletora: outline(
    'M14 30c5-11 15-17 28-24-2 12-8 23-21 29z M10 28l14 10 M15 33l-7 6a3 3 0 1 0 4 4l7-7 M25 24q6-1 3-5t-6 2c-2 5 4 7 8 2'
  ),
  arcabuz_dos_moretti: profile(
    'M4 23q6 0 11-5h11v-2h13l4-2v9h-6l-3 4H22l-6 4q-7 3-12 0z M20 18l3-6h7 M20 23l3-3 2 3 3-3 M30 11l2-3m2 5 3-1'
  ),
  punhos_enraivecidos: outline(
    'M8 24 13 14l7-4 4 3 5-2 4 4 5 1 4 7-4 11-8 4-10-3-8 2-6-7z M13 26l10 4 7-4 6 2 M16 19l3 4 3-5 4 5 3-4 4 5 3-3'
  ),
  amarras_mortais: outline(
    'M9 32c-8-5 2-15 9-13s8 9 1 12-12-5-6-11l9-10c7-7 18-4 18 3 0 6-9 5-10 0s5-6 7-4 M9 32l-3 8 8 4 5-9z M27 30l7-9 7 5-6 9z M29 33l-3 4 5 4 4-6'
  ),
}

export const fallbackWeaponGlyphs = {
  arma_branca: outline('M14 31C20 16 28 11 42 8c-3 10-11 21-23 27z M10 28l13 10 M15 33l-9 8 4 4 9-9'),
  armamento_pesado: profile(
    'M6 15h32v13H6z M11 19h22m-22 5h15 M15 28l-3 9h5l4-9 M30 28l6 10 M30 28l-5 10 M39 19h5v5h-5'
  ),
  desarmado: outline(
    'M9 26v-9a4 4 0 0 1 7-2v-4a4 4 0 0 1 8 0v2a4 4 0 0 1 8 0v3a4 4 0 0 1 8 0v10q0 6-5 10v6H17v-5q-7-6-8-11z M16 15v7 M24 13v8 M32 16v6 M13 27l9-5 7 4-5 5'
  ),
  improvisada: outline('M24 19c-2-7 6-14 13-11l-5 6 3 4 7-3c0 8-7 13-14 11L12 42a4 4 0 0 1-6-6z M9 39h1m17-14 3 3'),
  armamento: outline('M24 5l16 9v20l-16 9-16-9V14z M15 31l17-15 2 2-16 16 M14 27l7 8 M15 33l-3 3'),
}
