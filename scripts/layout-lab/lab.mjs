// Bancada do editor de layout da ficha: a do redesign com inventário, habilidade, ritual e condição
// inventados, e com as Edge Functions `dice-roll` e `game-action` de verdade ligadas ao banco local.
// Só fala com 127.0.0.1 e não lê o .env do projeto.
import {openLab, uid, PEOPLE, SCENE, CASE} from '../redesign-lab/lab.mjs'
import {officialItemSnapshot} from '../../src/domain/rules/official-item.js'
import {ritualRollEffect} from '../../src/domain/creations.js'
import {createDiceHandler} from '../../supabase/functions/dice-roll/handler.js'
import {createGameActionHandler} from '../../supabase/functions/game-action/handler.js'

export {uid, PEOPLE, SCENE, CASE}
export const DANTE = uid(200)
export const LIA = uid(201)
export const DANTE_LINK = uid(20)

const rules = {system: 'mesa-manual', version: '1', modules: [], options: {}}
const own = (name, type, description, mechanics = {}, effects = [], extra = {}) => ({
  schema_version: 1,
  name,
  type,
  description,
  secondary_elements: [],
  rules,
  mechanics,
  effects,
  ...extra,
})
const instance = (snapshot, patch = {}) => ({
  schema_version: 1,
  snapshot,
  quantity: 1,
  equipped: false,
  state: {},
  modifications: [],
  curses: [],
  adjustments: [],
  notes: '',
  ...patch,
})

async function seedSheet(lab) {
  await lab.admin(async db => {
    const {rows: weapons} = await db.query(
      "select id,section,subgroup,name,data from public.official_items where section='Armas' and name='Katana'"
    )
    const items = [
      instance(officialItemSnapshot(weapons[0], rules), {equipped: true}),
      instance(own('Lanterna de campo', 'equipment', 'Ilumina um cone curto.', {weight: 1})),
      instance(own('Corda', 'equipment', 'Quinze metros.', {weight: 1})),
      instance(own('Kit de perícia', 'equipment', 'Ferramentas básicas.', {weight: 1})),
      instance(own('Reflexos Treinados', 'ability', 'Uma vez por cena, rola novamente um teste de Reflexos.')),
      instance(
        own(
          'Lâmina de Sangue',
          'ritual',
          'A arma do conjurador escorre sangue até o fim da cena.',
          {circle: 1, costs: {pe: 1}, execution: 'Padrão', range: 'Toque', duration: 'Cena'},
          [ritualRollEffect('Dano', {count: 1, sides: 6, modifier: 0})],
          {element: 'sangue'}
        )
      ),
    ]
    for (const [n, data] of items.entries())
      await db.query('insert into public.content_instances(id,character_id,data) values($1,$2,$3)', [
        uid(700 + n),
        DANTE,
        data,
      ])
    await db.exec('alter table public.characters disable trigger user')
    await db.query(
      "update public.characters set sheet_data=jsonb_set(sheet_data,'{conditions}',$2::jsonb) where id=$1",
      [DANTE, JSON.stringify([{id: 'condition_lab', version: 'manual-1', label: 'Abalado', source: 'Cena 2'}])]
    )
    await db.exec('alter table public.characters enable trigger user')
  })
}

// O cliente administrativo que as Edge Functions recebem, contra o Postgres em memória.
function adminClient(lab) {
  const asService = work =>
    lab.admin(async db => {
      await db.exec('set role service_role')
      try {
        return {data: await work(db), error: null}
      } catch (error) {
        return {data: null, error}
      } finally {
        await db.exec('reset role')
      }
    })
  const safe = value => {
    if (!/^[a-z_0-9]+$/.test(value)) throw new Error('Nome inválido')
    return '"' + value + '"'
  }
  const plain = value => JSON.parse(JSON.stringify(value ?? null))
  return {
    auth: {
      getUser: async token => ({
        data: {user: {id: JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub}},
        error: null,
      }),
    },
    rpc: (fn, params) =>
      asService(async db => {
        const names = Object.keys(params)
        const args = names.map((n, i) => safe(n) + ' => $' + (i + 1)).join(',')
        const {rows} = await db.query(
          'select to_json(f.x) r from (select public.' + safe(fn) + '(' + args + ') x) f',
          names.map(n => params[n])
        )
        return plain(rows[0].r)
      }),
    from(table) {
      const filters = []
      const read = one =>
        asService(async db => {
          const where = filters.map(([k], i) => safe(k) + '=$' + (i + 1)).join(' and ') || 'true'
          const {rows} = await db.query(
            'select * from public.' + safe(table) + ' where ' + where,
            filters.map(f => f[1])
          )
          return plain(one ? rows[0] : rows)
        })
      const query = {
        select: () => query,
        eq: (k, v) => {
          filters.push([k, v])
          return query
        },
        limit: () => query,
        order: () => query,
        single: () => read(true),
        maybeSingle: () => read(true),
        then: (a, b) => read(false).then(a, b),
      }
      return query
    },
  }
}

export async function openLayoutLab(options = {}) {
  const lab = await openLab({
    ...options,
    // As verificações do layout comparam rolagens diretas; a bandeja tem a própria bancada (scripts/tray-lab).
    defines: {
      'import.meta.env.VITE_LAYOUT_FICHA': JSON.stringify('true'),
      'import.meta.env.VITE_BANDEJA_3D': JSON.stringify('false'),
      ...options.defines,
    },
  })
  await seedSheet(lab)
  const admin = adminClient(lab)
  const origin = new URL(lab.url).origin
  // O dado sai sempre igual: assim dá para comparar a rolagem do layout com a da ficha original.
  const handlers = {
    'dice-roll': createDiceHandler({
      admin,
      allowedOrigins: [origin],
      die: options.die ?? (() => 3),
      loadContext: params => admin.rpc('load_dice_context_v1', params),
    }),
    'game-action': createGameActionHandler({admin, allowedOrigins: [origin]}),
  }
  const calls = []
  async function enter(key, path, config) {
    const page = await lab.enter(key, 'about:blank', config)
    await page.route(/\/functions\/v1\/(dice-roll|game-action)$/, async route => {
      const request = route.request(),
        name = request.url().split('/').at(-1),
        posting = request.method() === 'POST'
      const response = await handlers[name](
        new Request(request.url(), {
          method: request.method(),
          headers: {...request.headers(), origin},
          body: posting ? request.postData() : undefined,
        })
      )
      const text = await response.text()
      if (posting)
        calls.push({user: key, name, body: request.postDataJSON(), status: response.status, reply: JSON.parse(text)})
      // `answer` pode atrasar ou perder a resposta de um pedido que o servidor já concluiu.
      if (posting && (await options.answer?.({key, name, route, body: request.postDataJSON()})) === false) return
      await route.fulfill({status: response.status, headers: Object.fromEntries(response.headers), body: text})
    })
    if (path) await page.goto(lab.url + path)
    return page
  }
  return {...lab, calls, enter}
}
