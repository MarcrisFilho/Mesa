// Imagens de mentira do caso de teste, desenhadas em canvas dentro do navegador.
// Nenhum arquivo de campanha real e nenhuma foto de terceiros.
export function drawScene(kind, seed = 1, w = 1600, h = 1200) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d')
  let state = seed * 9301 + 49297
  const r = (a = 1, b) => {
    state = (state * 1103515245 + 12345) % 2147483648
    const v = state / 2147483648
    return b === undefined ? v * a : a + v * (b - a)
  }
  const grad = (x0, y0, x1, y1, ...stops) => {
    const g = c.createLinearGradient(x0, y0, x1, y1)
    stops.forEach(([at, color]) => g.addColorStop(at, color))
    return g
  }
  const glow = (x, y, radius, color) => {
    const g = c.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, color)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = g
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2)
  }
  const shape = (points, color) => {
    c.beginPath()
    points.forEach(([x, y], n) => (n ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)))
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  const tree = (x, base, size, lean = 0) => {
    c.strokeStyle = '#0c0b0a'
    const branch = (px, py, length, angle, width) => {
      if (length < 8) return
      const qx = px + Math.cos(angle) * length,
        qy = py + Math.sin(angle) * length
      c.lineWidth = width
      c.beginPath()
      c.moveTo(px, py)
      c.lineTo(qx, qy)
      c.stroke()
      const forks = r() > 0.4 ? 3 : 2
      for (let n = 0; n < forks; n++) branch(qx, qy, length * r(0.58, 0.8), angle + r(-0.62, 0.62), width * 0.62)
    }
    branch(x, base, size, -Math.PI / 2 + lean, size / 9)
  }
  const photo = () => {
    // Grão, vinheta e um banho sépia: parece revelação antiga, não ilustração limpa.
    c.fillStyle = 'rgba(120,88,48,.16)'
    c.fillRect(0, 0, w, h)
    const image = c.getImageData(0, 0, w, h)
    for (let n = 0; n < image.data.length; n += 4) {
      const g = (r() - 0.5) * 34
      image.data[n] += g
      image.data[n + 1] += g
      image.data[n + 2] += g
    }
    c.putImageData(image, 0, 0)
    const v = c.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.66)
    v.addColorStop(0, 'rgba(0,0,0,0)')
    v.addColorStop(1, 'rgba(0,0,0,.72)')
    c.fillStyle = v
    c.fillRect(0, 0, w, h)
  }
  const paper = (tone = '#d9cfb8') => {
    c.fillStyle = tone
    c.fillRect(0, 0, w, h)
    for (let n = 0; n < 9000; n++) {
      c.fillStyle = `rgba(90,66,32,${r(0.07)})`
      c.fillRect(r(w), r(h), r(1, 26), r(1, 2))
    }
    for (let n = 0; n < 7; n++) glow(r(w), r(h), r(90, 420), `rgba(112,76,30,${r(0.05, 0.2)})`)
  }
  const type = (lines, x, y, size, leading = 1.6, color = '#241f1a') => {
    c.fillStyle = color
    c.font = `${size}px "Special Elite","Courier New",monospace`
    lines.forEach((line, n) => {
      c.globalAlpha = r(0.78, 1)
      c.fillText(line, x + r(-1.5, 1.5), y + n * size * leading + r(-1.2, 1.2))
    })
    c.globalAlpha = 1
  }
  const stamp = (text, x, y, angle) => {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.globalAlpha = 0.72
    c.strokeStyle = c.fillStyle = '#8f2929'
    c.lineWidth = 7
    c.font = '58px "Special Elite","Courier New",monospace'
    const width = c.measureText(text).width
    c.strokeRect(-24, -62, width + 48, 92)
    c.fillText(text, 0, 2)
    c.restore()
  }

  const scenes = {
    casa() {
      c.fillStyle = grad(0, 0, 0, h, [0, '#4b4944'], [0.5, '#8b8475'], [1, '#2a2824'])
      c.fillRect(0, 0, w, h)
      glow(w * 0.72, h * 0.2, h * 0.5, 'rgba(226,214,184,.5)')
      shape(
        [
          [0, 0.74],
          [0.3, 0.62],
          [0.62, 0.6],
          [1, 0.7],
          [1, 1],
          [0, 1],
        ],
        '#1d1b18'
      )
      shape(
        [
          [0.36, 0.63],
          [0.36, 0.36],
          [0.68, 0.36],
          [0.68, 0.63],
        ],
        '#161412'
      )
      shape(
        [
          [0.33, 0.37],
          [0.43, 0.2],
          [0.62, 0.2],
          [0.71, 0.37],
        ],
        '#0f0e0d'
      )
      shape(
        [
          [0.39, 0.3],
          [0.39, 0.1],
          [0.44, 0.02],
          [0.49, 0.1],
          [0.49, 0.3],
        ],
        '#131110'
      )
      for (const [x, y, lit] of [
        [0.41, 0.43, 1],
        [0.48, 0.43, 0],
        [0.6, 0.43, 0],
        [0.43, 0.15, 1],
        [0.6, 0.53, 0],
      ]) {
        c.fillStyle = lit ? '#dcc07a' : '#34302a'
        c.fillRect(x * w, y * h, w * 0.026, h * 0.07)
        if (lit) glow((x + 0.013) * w, (y + 0.035) * h, 130, 'rgba(230,190,100,.4)')
      }
      c.fillStyle = '#070606'
      c.fillRect(w * 0.515, h * 0.5, w * 0.045, h * 0.13)
      for (let n = 0; n < 4; n++) tree(w * [0.1, 0.2, 0.84, 0.95][n], h * 0.8, r(130, 210), r(-0.1, 0.1))
      for (let n = 0; n < 10; n++) glow(r(w), h * r(0.6, 0.86), r(200, 420), 'rgba(180,172,152,.13)')
      photo()
    },
    corredor() {
      c.fillStyle = '#1b1916'
      c.fillRect(0, 0, w, h)
      shape(
        [
          [0, 0],
          [0.4, 0.34],
          [0.6, 0.34],
          [1, 0],
        ],
        '#2a2621'
      )
      shape(
        [
          [0, 0],
          [0.4, 0.34],
          [0.4, 0.66],
          [0, 1],
        ],
        '#3b352c'
      )
      shape(
        [
          [1, 0],
          [0.6, 0.34],
          [0.6, 0.66],
          [1, 1],
        ],
        '#332e27'
      )
      shape(
        [
          [0, 1],
          [0.4, 0.66],
          [0.6, 0.66],
          [1, 1],
        ],
        '#4a4236'
      )
      for (let n = 1; n < 9; n++) {
        const t = n / 9
        c.strokeStyle = 'rgba(0,0,0,.5)'
        c.lineWidth = 3
        c.beginPath()
        c.moveTo(w * t, h)
        c.lineTo(w * (0.4 + 0.2 * t), h * 0.66)
        c.stroke()
      }
      for (const [x, s] of [
        [0.1, 1],
        [0.27, 0.6],
      ]) {
        shape(
          [
            [x, 0.2 + (1 - s) * 0.2],
            [x + 0.1 * s, 0.27 + (1 - s) * 0.16],
            [x + 0.1 * s, 0.82 - (1 - s) * 0.16],
            [x, 0.94 - (1 - s) * 0.22],
          ],
          '#15120f'
        )
        shape(
          [
            [1 - x, 0.2 + (1 - s) * 0.2],
            [1 - x - 0.1 * s, 0.27 + (1 - s) * 0.16],
            [1 - x - 0.1 * s, 0.82 - (1 - s) * 0.16],
            [1 - x, 0.94 - (1 - s) * 0.22],
          ],
          '#120f0d'
        )
      }
      c.fillStyle = '#8a7d63'
      c.fillRect(w * 0.45, h * 0.4, w * 0.1, h * 0.26)
      glow(w * 0.5, h * 0.52, h * 0.36, 'rgba(236,220,170,.55)')
      c.fillStyle = '#090807'
      c.beginPath()
      c.ellipse(w * 0.5, h * 0.47, w * 0.011, h * 0.02, 0, 0, 7)
      c.fill()
      shape(
        [
          [0.485, 0.5],
          [0.515, 0.5],
          [0.52, 0.655],
          [0.48, 0.655],
        ],
        '#090807'
      )
      photo()
    },
    retrato() {
      c.fillStyle = grad(0, 0, w, h, [0, '#6d6657'], [1, '#26231f'])
      c.fillRect(0, 0, w, h)
      glow(w * 0.3, h * 0.25, h * 0.7, 'rgba(225,210,178,.45)')
      const dark = '#1a1714'
      shape(
        [
          [0.14, 1],
          [0.2, 0.8],
          [0.4, 0.7],
          [0.6, 0.7],
          [0.8, 0.8],
          [0.86, 1],
        ],
        dark
      )
      shape(
        [
          [0.44, 0.6],
          [0.56, 0.6],
          [0.58, 0.75],
          [0.42, 0.75],
        ],
        '#8d7c64'
      )
      c.fillStyle = '#a5937a'
      c.beginPath()
      c.ellipse(w / 2, h * 0.43, w * 0.105, h * 0.2, 0, 0, 7)
      c.fill()
      c.fillStyle = grad(w * 0.42, 0, w * 0.6, 0, [0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.72)'])
      c.beginPath()
      c.ellipse(w / 2, h * 0.43, w * 0.105, h * 0.2, 0, 0, 7)
      c.fill()
      if (seed % 2) {
        c.fillStyle = dark
        c.fillRect(w * 0.34, h * 0.27, w * 0.32, h * 0.035)
        shape(
          [
            [0.405, 0.28],
            [0.42, 0.12],
            [0.58, 0.12],
            [0.595, 0.28],
          ],
          dark
        )
      } else {
        c.fillStyle = '#120f0d'
        c.beginPath()
        c.ellipse(w / 2, h * 0.32, w * 0.13, h * 0.15, 0, Math.PI, 0)
        c.fill()
        c.fillRect(w * 0.37, h * 0.31, w * 0.04, h * 0.32)
        c.fillRect(w * 0.59, h * 0.31, w * 0.04, h * 0.32)
      }
      for (const x of [0.46, 0.54]) {
        c.fillStyle = '#191511'
        c.fillRect(w * (x - 0.018), h * 0.41, w * 0.036, h * 0.013)
        c.fillRect(w * (x - 0.024), h * 0.383, w * 0.048, h * 0.009)
      }
      c.fillRect(w * 0.47, h * 0.53, w * 0.06, h * 0.008)
      shape(
        [
          [0.5, 0.42],
          [0.515, 0.49],
          [0.495, 0.49],
        ],
        'rgba(40,28,18,.55)'
      )
      shape(
        [
          [0.44, 0.71],
          [0.5, 0.86],
          [0.56, 0.71],
        ],
        '#c6bba3'
      )
      shape(
        [
          [0.49, 0.74],
          [0.51, 0.74],
          [0.52, 0.9],
          [0.5, 0.95],
          [0.48, 0.9],
        ],
        '#4c1c1a'
      )
      photo()
    },
    chave() {
      c.fillStyle = '#5a5041'
      c.fillRect(0, 0, w, h)
      for (let n = 0; n < 90; n++) {
        c.strokeStyle = `rgba(20,14,8,${r(0.05, 0.32)})`
        c.lineWidth = r(1, 7)
        c.beginPath()
        const y = r(h)
        c.moveTo(0, y)
        c.bezierCurveTo(w * 0.3, y + r(-22, 22), w * 0.7, y + r(-22, 22), w, y + r(-12, 12))
        c.stroke()
      }
      c.save()
      c.translate(w * 0.5, h * 0.52)
      c.rotate(-0.5)
      for (const [shift, color] of [
        [16, 'rgba(0,0,0,.6)'],
        [0, '#9c8350'],
      ]) {
        c.strokeStyle = c.fillStyle = color
        c.lineWidth = 34
        c.beginPath()
        c.arc(-330 + shift, shift, 100, 0, 7)
        c.stroke()
        c.fillRect(-230 + shift, -18 + shift, 580, 36)
        c.fillRect(250 + shift, shift, 34, 105)
        c.fillRect(308 + shift, shift, 34, 78)
      }
      c.strokeStyle = 'rgba(255,232,170,.55)'
      c.lineWidth = 5
      c.beginPath()
      c.moveTo(-225, -10)
      c.lineTo(345, -10)
      c.stroke()
      c.restore()
      glow(w * 0.3, h * 0.2, h * 0.7, 'rgba(255,226,160,.3)')
      photo()
    },
    simbolo() {
      c.fillStyle = '#46413a'
      c.fillRect(0, 0, w, h)
      for (let y = 0; y < 9; y++)
        for (let x = -1; x < 7; x++) {
          const v = Math.round(r(44, 74))
          c.fillStyle = `rgb(${v + 8},${v + 2},${v - 6})`
          c.fillRect(x * 270 + (y % 2) * 135 + 5, y * 136 + 5, 260, 126)
        }
      c.strokeStyle = 'rgba(112,18,18,.92)'
      c.lineWidth = 26
      c.beginPath()
      c.arc(w / 2, h / 2, 330, 0.2, 6.3)
      c.stroke()
      c.beginPath()
      for (let n = 0; n <= 5; n++) {
        const a = -Math.PI / 2 + (n * 4 * Math.PI) / 5
        c.lineTo(w / 2 + Math.cos(a) * 320, h / 2 + Math.sin(a) * 320)
      }
      c.stroke()
      for (let n = 0; n < 16; n++) {
        const x = w / 2 + r(-320, 320)
        c.lineWidth = r(4, 12)
        c.beginPath()
        c.moveTo(x, h * 0.6)
        c.lineTo(x + r(-6, 6), h * r(0.7, 1))
        c.stroke()
      }
      photo()
    },
    mapa() {
      paper('#cdbf99')
      c.lineCap = 'round'
      c.strokeStyle = '#6f8584'
      c.lineWidth = 70
      c.beginPath()
      c.moveTo(0, h * 0.75)
      c.bezierCurveTo(w * 0.3, h * 0.6, w * 0.4, h, w * 0.62, h * 0.8)
      c.bezierCurveTo(w * 0.8, h * 0.65, w * 0.85, h * 0.4, w, h * 0.35)
      c.stroke()
      c.strokeStyle = '#4c3f2b'
      c.lineWidth = 9
      for (const y of [0.18, 0.34, 0.5, 0.64]) {
        c.beginPath()
        c.moveTo(w * 0.05, h * y)
        c.lineTo(w * 0.78, h * (y - 0.04))
        c.stroke()
      }
      for (const x of [0.16, 0.34, 0.52, 0.7]) {
        c.beginPath()
        c.moveTo(w * x, h * 0.08)
        c.lineTo(w * (x + 0.03), h * 0.68)
        c.stroke()
      }
      for (let n = 0; n < 70; n++) {
        c.fillStyle = `rgba(62,48,28,${r(0.3, 0.75)})`
        c.fillRect(w * r(0.07, 0.75), h * r(0.1, 0.6), r(18, 50), r(16, 40))
      }
      c.strokeStyle = '#8f2929'
      c.lineWidth = 13
      c.beginPath()
      c.ellipse(w * 0.55, h * 0.31, 105, 80, 0.2, 0.3, 6.8)
      c.stroke()
      type(['VILA SANTA BÁRBARA', 'Planta da prefeitura, 1954'], 90, h - 130, 40)
    },
    laudo() {
      paper()
      type(['INSTITUTO MÉDICO-LEGAL', 'Laudo nº 0417/54'], 120, 150, 44)
      c.fillStyle = '#241f1a'
      c.fillRect(120, 250, w - 240, 4)
      const words =
        'corpo encontrado às margens do rio sem sinais de afogamento relógio parado às três e dezessete marcas circulares no pulso esquerdo unhas com resíduo de tinta vermelha ausência de documentos casaco seco apesar da chuva a vítima teria sido vista na pensão horas antes'.split(
          ' '
        )
      const lines = []
      for (let n = 0; n < 24; n++) {
        let line = ''
        while (line.length < 48) line += words[Math.floor(r(words.length))] + ' '
        lines.push(line.trim().slice(0, 56))
      }
      type(lines, 120, 340, 34, 1.75)
      stamp('CONFIDENCIAL', w * 0.48, h * 0.84, -0.2)
    },
    carta() {
      paper('#dfd3b4')
      c.strokeStyle = 'rgba(60,70,110,.28)'
      c.lineWidth = 2
      for (let y = 190; y < h - 90; y += 74) {
        c.beginPath()
        c.moveTo(70, y)
        c.lineTo(w - 70, y)
        c.stroke()
      }
      c.fillStyle = '#232a45'
      c.font = '600 62px Caveat, cursive'
      ;[
        'Minha querida Helena,',
        'se esta carta chegou às suas mãos é',
        'porque não consegui voltar da torre.',
        'Não confie no homem do chapéu cinza.',
        'Ele perguntou por você três vezes e',
        'sabia o nome da nossa mãe.',
        'A chave está onde dormíamos no',
        'verão de 41. Não abra de noite.',
        'O relógio sempre para às 3h17.',
        'Queime isto depois de ler.',
        '',
        'Seu irmão, Otávio',
      ].forEach((line, n) => c.fillText(line, 90, 180 + n * 111 + r(-5, 5), w - 160))
    },
    jornal() {
      paper('#cfc6b0')
      type(['GAZETA DO VALE'], 80, 150, 108)
      c.fillStyle = '#241f1a'
      c.fillRect(70, 190, w - 140, 5)
      type(['Vila Santa Bárbara, 12 de agosto de 1954'], 80, 240, 30)
      type(['TERCEIRO MORADOR', 'SOME EM UM MÊS'], 80, 370, 92, 1.1)
      c.fillStyle = '#4b463d'
      c.fillRect(80, 570, w * 0.5, 420)
      c.fillStyle = '#1c1a17'
      c.fillRect(200, 700, 290, 290)
      shape(
        [
          [0.15, 700 / h],
          [0.29, 600 / h],
          [0.43, 700 / h],
        ],
        '#12100e'
      )
      for (let col = 0; col < 2; col++)
        for (let n = 0; n < 48; n++) {
          const x = col ? w * 0.59 : 80,
            y = (col ? 590 : 1040) + n * 24
          if (y > h - 60) break
          c.fillStyle = `rgba(30,26,20,${r(0.45, 0.8)})`
          c.fillRect(x, y, w * (col ? 0.34 : 0.48) * r(0.8, 1), 9)
        }
    },
  }
  ;(scenes[kind] ?? scenes.casa)()
  return canvas
}
