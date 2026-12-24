// Os quatro modelos de fábrica e a composição editável da ficha original, na grade larga.
import {BLOCK_IDS} from './blocks.js'

// Cada pilha: coluna inicial, largura e [blocos, peso de altura] de cima para baixo.
const build = (prefix, stacks) => {
  const nodes = []
  for (const [x, w, rows] of stacks) {
    let y = 0
    for (const [ids, h] of rows) {
      const blockIds = ids.split(' '),
        id = `${prefix}${nodes.length + 1}`
      nodes.push(
        blockIds.length > 1
          ? {id, type: 'tabs', blockIds, initial: blockIds[0], x, y, w, h}
          : {id, type: 'block', blockId: blockIds[0], x, y, w, h}
      )
      y += h
    }
  }
  return nodes
}
const layout = (id, name, summary, nodes) => {
  const placed = nodes.flatMap(node => node.blockIds ?? [node.blockId])
  return {
    format: 1,
    id,
    name,
    summary,
    origin: id,
    revision: 1,
    wide: {nodes, hidden: BLOCK_IDS.filter(block => !placed.includes(block))},
    medium: null,
    narrow: null,
  }
}

export const PRESETS = [
  layout(
    'equilibrado',
    'Equilibrado',
    'Para quem alterna entre testes e ações durante a sessão.',
    build('e', [
      [
        0,
        4,
        [
          ['attributes', 4],
          ['skills', 6],
          ['abilities evolution', 3],
        ],
      ],
      [
        4,
        4,
        [
          ['resources', 3],
          ['attacks rituals', 4],
          ['inventory dice', 4],
          ['conditions', 2],
        ],
      ],
      [
        8,
        4,
        [
          ['portrait', 5],
          ['identity', 2],
          ['defenses resistances', 3],
          ['tokens notes', 3],
        ],
      ],
    ])
  ),
  layout(
    'combate',
    'Combate',
    'Para acompanhar dano, escolher um ataque e conferir a rolagem.',
    build('c', [
      [
        0,
        3,
        [
          ['resources', 3],
          ['defenses', 3],
          ['conditions resistances', 3],
          ['attributes', 4],
        ],
      ],
      [
        3,
        5,
        [
          ['attacks rituals', 6],
          ['dice', 3],
          ['inventory abilities', 4],
        ],
      ],
      [
        8,
        4,
        [
          ['identity portrait', 3],
          ['skills', 4],
          ['tokens', 3],
          ['notes evolution', 3],
        ],
      ],
    ])
  ),
  layout(
    'investigacao',
    'Investigação',
    'Para consultar pistas, equipamentos e perícias na mesma tela.',
    build('i', [
      [
        0,
        4,
        [
          ['inventory', 6],
          ['attributes', 4],
          ['resources', 3],
        ],
      ],
      [
        4,
        5,
        [
          ['skills', 6],
          ['notes dice', 4],
          ['abilities rituals', 3],
        ],
      ],
      [
        9,
        3,
        [
          ['portrait identity', 4],
          ['conditions', 3],
          ['defenses resistances', 3],
          ['attacks tokens evolution', 3],
        ],
      ],
    ])
  ),
  layout(
    'rituais',
    'Rituais',
    'Para ler descrições longas sem perder de vista PE e SAN.',
    build('r', [
      [
        0,
        3,
        [
          ['resources', 3],
          ['conditions', 3],
          ['attributes', 4],
          ['defenses resistances', 3],
        ],
      ],
      [
        3,
        6,
        [
          ['rituals', 7],
          ['abilities attacks', 3],
          ['dice', 3],
        ],
      ],
      [
        9,
        3,
        [
          ['portrait identity', 4],
          ['skills', 3],
          ['inventory tokens', 3],
          ['evolution notes', 3],
        ],
      ],
    ])
  ),
]
export const presetById = id => PRESETS.find(preset => preset.id === id) ?? null

// Mesma ordem e mesmos grupos da ficha atual. Condições não aparece nela, então começa oculto.
export const ORIGINAL = layout(
  'original',
  'Ficha original',
  'A ficha do MESA como sempre foi.',
  build('o', [
    [0, 1, [['portrait', 3]]],
    [1, 3, [['identity', 3]]],
    [4, 4, [['skills', 12]]],
    [8, 4, [['attacks abilities rituals inventory dice notes evolution tokens', 12]]],
  ]).concat([
    {id: 'o5', type: 'block', blockId: 'attributes', x: 0, y: 3, w: 4, h: 4},
    {id: 'o6', type: 'block', blockId: 'resources', x: 0, y: 7, w: 4, h: 3},
    {id: 'o7', type: 'tabs', blockIds: ['defenses', 'resistances'], initial: 'defenses', x: 0, y: 10, w: 4, h: 2},
  ])
)
export const BLANK = {...layout('blank', 'Meu layout', '', []), origin: 'blank'}
