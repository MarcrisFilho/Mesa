// O caso de teste "A Obsessão": pistas, fios e notas inventados para a bancada.
import {artwork, author, PEOPLE, uid} from './lab.mjs'

const item = (id, kind, v) => ({t: 'item', op: 'add', id, v: {kind, rot: 0, z: 1, ...v}})
const link = (id, from, to, v = {}) => ({
  t: 'link',
  op: 'add',
  id,
  v: {from, to, kind: 'observed', color: 'red', width: 2.5, ...v},
})

export async function story(L) {
  const art = await artwork(L.browser, [
    ['casa', 1, 1600, 1200],
    ['corredor', 2, 1600, 1200],
    ['retrato', 3, 1200, 1500],
    ['retrato', 4, 1200, 1500],
    ['chave', 5, 1600, 1200],
    ['simbolo', 6, 1600, 1200],
    ['mapa', 7, 1600, 1150],
    ['laudo', 8, 1200, 1600],
    ['laudo', 18, 1200, 1600],
    ['carta', 9, 1200, 1600],
    ['jornal', 10, 1200, 1600],
  ])
  const pic = key => art.get(key)
  const A = author(L.lab)
  const place = (n, x, y, w, h, rot) => ({id: uid(n), x, y, w, h, rot})
  const docs = {}
  const put = async (key, doc, spec) => {
    docs[key] = {doc: await A.document(doc)}
    if (spec) docs[key].delivery = await A.deliver(docs[key].doc, {title: doc.title, ...spec})
  }
  await put(
    'casa',
    {
      title: 'Casa da torre, vista da estrada',
      kind: 'photo',
      location: 'Torre',
      pages: [{art: pic('casa-1-1600-1200')}],
    },
    {place: place(1001, 40, 60, 290, 270, -2.5)}
  )
  await put(
    'corredor',
    {title: 'Corredor do segundo andar', kind: 'photo', location: 'Torre', pages: [{art: pic('corredor-2-1600-1200')}]},
    {place: place(1002, 420, 20, 260, 248, 2)}
  )
  await put(
    'otavio',
    {
      title: 'Otávio Brandt',
      kind: 'photo',
      pages: [{art: pic('retrato-3-1200-1500')}, {side: 'back', body: 'Para H. Verão de 41.'}],
    },
    {place: place(1003, 780, 40, 200, 290, -1.5)}
  )
  await put(
    'helena',
    {title: 'A irmã', kind: 'photo', pages: [{art: pic('retrato-4-1200-1500')}]},
    {place: place(1004, 1060, 90, 200, 290, 3)}
  )
  await put(
    'chave',
    {title: 'Chave achada no forro', kind: 'photo', location: 'Pensão', pages: [{art: pic('chave-5-1600-1200')}]},
    {place: place(1005, 1110, 470, 250, 240, -3)}
  )
  await put(
    'simbolo',
    {
      title: 'Marca no porão',
      kind: 'photo',
      location: 'Torre',
      category: 'Ritual',
      pages: [{art: pic('simbolo-6-1600-1200')}],
    },
    {place: place(1006, 60, 450, 260, 248, 1.5)}
  )
  await put(
    'mapa',
    {title: 'Vila Santa Bárbara', kind: 'map', pages: [{art: pic('mapa-7-1600-1150')}]},
    {place: place(1007, 400, 360, 380, 273, -1)}
  )
  await put(
    'laudo',
    {
      title: 'Laudo do legista',
      kind: 'medical',
      note: 'O legista mentiu sobre a hora.',
      pages: [
        {
          art: pic('laudo-8-1200-1600'),
          body: 'INSTITUTO MÉDICO-LEGAL. Relógio parado às três e dezessete. Marcas circulares no pulso.',
        },
        {art: pic('laudo-18-1200-1600'), body: 'Segunda página.'},
      ],
    },
    {place: place(1008, 860, 420, 200, 293, 2)}
  )
  await put(
    'carta',
    {
      title: 'Carta de Otávio',
      kind: 'letter',
      pages: [{art: pic('carta-9-1200-1600'), body: 'Minha querida Helena, se esta carta chegou às suas mãos'}],
    },
    {place: place(1009, 420, 710, 200, 293, -2)}
  )
  await put(
    'jornal',
    {title: 'Gazeta do Vale, 12 de agosto', kind: 'clipping', pages: [{art: pic('jornal-10-1200-1600')}]},
    {place: place(1010, 130, 770, 210, 306, 2.5)}
  )
  const testimony =
    'Pergunta: A senhora viu quem entrou na torre?\nResposta: Vi um homem de chapéu cinza. Não era daqui. Ele andava como quem conhece a casa.\n\nPergunta: Que horas eram?\nResposta: O relógio da igreja bateu três. Depois parou. Faz um mês que para sempre na mesma hora.\n\nPergunta: Otávio estava com ele?\nResposta: Otávio foi na frente. Levava a chave na mão. Não parecia obrigado.\n\nPergunta: E depois?\nResposta: Depois a luz do sótão acendeu. Não tem lâmpada no sótão, doutor. Nunca teve.'
  await put(
    'depoimento',
    {title: 'Depoimento de dona Celeste', kind: 'testimony', pages: [{body: testimony}]},
    {place: place(1011, 700, 780, 240, 260, 1)}
  )
  // Ficam só no acervo do mestre, ou com uma pessoa.
  await put('segredo', {
    title: 'Otávio é o assassino',
    kind: 'note',
    note: 'Revelar só no final.',
    pages: [{body: 'Ele nunca saiu da torre.'}],
  })
  await put(
    'bilhete',
    {title: 'Bilhete sob a porta', kind: 'note', pages: [{body: 'Ele sabe que você veio. Não conte aos outros.'}]},
    {audience: 'some', readers: [PEOPLE.helena.id], place: place(1012, 1400, 120, 230, 220, -2)}
  )

  await A.apply([
    item(uid(1101), 'region', {x: -20, y: -40, w: 740, h: 780, z: -5, data: {text: 'A torre', color: 'kraft'}}),
    item(uid(1105), 'timeline', {
      x: 1000,
      y: 800,
      w: 620,
      h: 180,
      z: 2,
      data: {
        title: 'Agosto de 1954',
        events: [
          {id: 'a', when: '3 de agosto', text: 'Some o primeiro morador'},
          {id: 'b', when: '9 de agosto', text: 'Otávio aluga a torre'},
          {id: 'c', when: '12 de agosto', text: 'Terceiro sumiço, sai na Gazeta'},
        ],
      },
    }),
    link(uid(1201), uid(1001), uid(1006), {title: 'mesmo porão'}),
    link(uid(1202), uid(1003), uid(1004), {title: 'irmãos'}),
    link(uid(1203), uid(1003), uid(1008), {kind: 'doubt', color: 'amber', title: 'mentiu?'}),
  ])
  await A.apply(
    [
      item(uid(1102), 'note', {
        x: 1400,
        y: 440,
        w: 210,
        h: 175,
        rot: 2,
        z: 5,
        data: {text: '3h17 de novo. No laudo e na carta.', color: 'kraft'},
      }),
      link(uid(1204), uid(1102), uid(1008), {title: '3h17'}),
      link(uid(1205), uid(1009), uid(1005), {kind: 'hypothesis', dashed: true, title: 'abre a torre?'}),
    ],
    PEOPLE.helena.id
  )
  await A.apply(
    [
      item(uid(1103), 'question', {
        x: 1400,
        y: 640,
        w: 220,
        h: 140,
        rot: -2,
        z: 6,
        data: {text: 'Quem é o homem do chapéu cinza?'},
      }),
      item(uid(1104), 'hypothesis', {
        x: 690,
        y: -190,
        w: 290,
        h: 165,
        rot: 1,
        z: 7,
        data: {text: 'Otávio abriu a porta por vontade própria.', state: 'strong'},
      }),
      link(uid(1206), uid(1104), uid(1003), {kind: 'hypothesis', dashed: true}),
      link(uid(1207), uid(1104), uid(1002), {kind: 'contradiction', color: 'blue', title: 'a tranca era por fora'}),
      {
        t: 'comment',
        op: 'add',
        id: uid(1301),
        v: {item: uid(1003), body: 'O chapéu bate com o depoimento da Celeste.', mentions: [PEOPLE.helena.id]},
      },
    ],
    PEOPLE.bento.id
  )
  return docs
}
