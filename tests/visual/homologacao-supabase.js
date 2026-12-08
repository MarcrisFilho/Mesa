import {creationDraft, finishCreation} from '../../src/domain/character-creation.js'
import {fogCovers} from '../../src/lib/tabletop-fog.js'
import {manualCatalogInstance} from '../../src/domain/rules/manual-catalog-content.js'
import {prepareSurvivorTransition} from '../../src/domain/rules/survivor-transition.js'

const params = new URLSearchParams(location.search),
  master = params.get('role') !== 'player'
const storeKey = 'mesa-fixture-' + params.get('case')
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const principal = {
  user: {id: master ? id(1) : id(2)},
  account: {
    role: master ? 'master' : 'player',
    active: true,
    display_name: master ? 'Mestre da fixture' : 'Jogador da fixture',
  },
}
export const campaign = {id: id(10), owner_id: id(1), name: 'Campanha de homologação', status: 'active', revision: 1}
const link = id(21),
  original = id(22)
function canvasAsset(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'))
  return canvas.toDataURL('image/png')
}
function paintToken(ctx, color, trim) {
  ctx.lineJoin = 'round'
  ctx.lineWidth = 8
  ctx.fillStyle = color
  ctx.strokeStyle = trim
  ctx.beginPath()
  for (const [x, y] of [
    [36, 69],
    [68, 35],
    [110, 31],
    [144, 67],
    [147, 113],
    [122, 149],
    [58, 143],
    [33, 113],
  ])
    ctx.lineTo(x, y)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = trim
  ctx.beginPath()
  for (const [x, y] of [
    [58, 100],
    [77, 78],
    [102, 88],
    [121, 65],
    [123, 116],
    [107, 131],
    [64, 124],
  ])
    ctx.lineTo(x, y)
  ctx.closePath()
  ctx.fill()
}
function paintWarehouse(ctx) {
  ctx.fillStyle = '#171818'
  ctx.fillRect(0, 0, 1000, 620)
  const light = ctx.createRadialGradient(480, 280, 30, 480, 280, 620)
  light.addColorStop(0, '#4d4338')
  light.addColorStop(1, '#222121')
  ctx.fillStyle = light
  ctx.fillRect(34, 68, 932, 484)
  ctx.strokeStyle = '#423832'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 40; x <= 960; x += 38) {
    ctx.moveTo(x, 68)
    ctx.lineTo(x, 552)
  }
  for (let y = 74; y <= 550; y += 38) {
    ctx.moveTo(34, y)
    ctx.lineTo(966, y)
  }
  ctx.stroke()
  ctx.strokeStyle = '#817162'
  ctx.lineWidth = 11
  ctx.strokeRect(34, 68, 932, 484)
  for (const [x, y, w, h] of [
    [34, 180, 126, 0],
    [253, 180, 175, 0],
    [428, 68, 0, 230],
    [428, 391, 0, 161],
    [674, 68, 0, 126],
    [674, 194, 292, 0],
    [674, 320, 292, 0],
    [674, 320, 0, 232],
    [34, 448, 222, 0],
    [256, 448, 0, 104],
  ]) {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y + h)
    ctx.stroke()
  }
  ctx.lineWidth = 2
  ctx.strokeStyle = '#967e61'
  ctx.fillStyle = '#5a4838'
  for (const [ox, oy, columns, rows] of [
    [55, 88, 3, 2],
    [282, 88, 3, 2],
    [490, 89, 2, 2],
    [745, 364, 4, 3],
    [285, 466, 3, 2],
  ])
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const x = ox + i * 33,
          y = oy + j * 32
        ctx.fillRect(x, y, 29, 28)
        ctx.strokeRect(x, y, 29, 28)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + 29, y + 28)
        ctx.moveTo(x + 29, y)
        ctx.lineTo(x, y + 28)
        ctx.stroke()
      }
  ctx.font = '14px monospace'
  ctx.fillStyle = '#b0997b'
  ctx.fillText('ACESSO', 76, 423)
  ctx.fillText('DEPÓSITO', 471, 240)
  ctx.fillText('OFICINA', 739, 146)
}
const colors = [
  ['#a95a4b', '#ffd18d'],
  ['#525bb8', '#dfa9ef'],
  ['#14867c', '#ffe065'],
  ['#8b505a', '#8fcfd2'],
  ['#5d6e64', '#d3bf8e'],
]
const urls = [
  ...colors.map(([fill, stroke]) => canvasAsset(180, 180, ctx => paintToken(ctx, fill, stroke))),
  canvasAsset(1000, 620, paintWarehouse),
]
const binary = url => Uint8Array.from(atob(url.split(',')[1]), letter => letter.charCodeAt(0))
const media = urls.map((url, i) => ({
  id: id(90 + i),
  object_path: 'fixture/' + i,
  slot: i === 4 ? 'portrait' : i === 5 ? 'image' : 'token',
  visibility: 'private',
  campaign_id: campaign.id,
  created_at: '2026-12-01',
  mime_type: 'image/png',
  byte_size: binary(url).length,
  url,
}))
const portrait = document.createElement('canvas')
portrait.width = portrait.height = 80
const brush = portrait.getContext('2d')
brush.fillStyle = '#364641'
brush.fillRect(0, 0, 80, 80)
brush.fillStyle = '#b49977'
brush.beginPath()
brush.ellipse(40, 29, 15, 19, 0, 0, Math.PI * 2)
brush.fill()
brush.fillStyle = '#84838a'
brush.beginPath()
brush.ellipse(40, 80, 35, 34, 0, 0, Math.PI * 2)
brush.fill()
media[4].thumbnail_data = portrait.toDataURL('image/webp').split(',')[1]
const storageCalls = [],
  calls = [],
  channels = new Set(),
  wire = [],
  projections = [],
  mediaCalls = []
const initial = () => {
  const draft = creationDraft('Jogador da fixture'),
    sheet = draft.sheet_data
  Object.assign(draft, {name: 'Sobrevivente de teste'})
  Object.assign(sheet.identity, {
    class: {id: 'sobrevivente', version: 'manual-1', label: 'Sobrevivente'},
    origin: {id: 'fixture', version: 'manual-1', label: 'Origem local'},
  })
  Object.assign(sheet.modules.origin_v1, {
    description: 'Origem.',
    ability: 'Habilidade.',
    skill_1: 'acrobacia',
    skill_2: 'artes',
  })
  sheet.attributes.agility.base = 3
  sheet.attributes.vigor.base = 3
  sheet.modules.initial_training_v1.free_skills = '["sobrevivencia","tatica"]'
  sheet.modules.survivor_specialization_v1 = {id: 'durao'}
  const prepared = finishCreation(draft).sheet_data
  prepared.modules.token_state_v1 = {
    normal_asset_id: id(90),
    down_asset_id: id(91),
    armed_asset_id: id(92),
    gallery: [
      {id: 'normal', name: 'Base', asset_id: id(90)},
      {id: 'street', name: 'Traje da galeria', asset_id: id(93)},
    ],
    active_id: 'normal',
  }
  prepared.combat.attacks = Array.from({length: 7}, (_, i) => ({
    id: 'manual_' + i,
    name: 'Ataque de treinamento ' + (i + 1),
    damage: [{count: 1, sides: 6, modifier: 0}],
    critical: {threshold: 20, multiplier: 2},
  }))
  prepared.modules.attack_context_v1 = Object.fromEntries(prepared.combat.attacks.map(attack => [attack.id, 'melee']))
  prepared.modules.mesa_editor_v1 = {...prepared.modules.mesa_editor_v1, portrait_asset_id: id(94)}
  return {
    sheet: prepared,
    revision: 1,
    active: id(31),
    sceneRevisions: {[id(31)]: 1, [id(32)]: 1, [id(33)]: 1},
    fog: {},
    signals: {},
    stamps: {},
    legacy: {},
    variants: {player: true, master: false},
    tokens: [
      {
        id: id(41),
        scene_id: id(31),
        campaign_character_id: link,
        visibility: 'campaign',
        display_name: 'Sobrevivente de teste',
        name_visible: true,
        x: 0.22,
        y: 0.45,
        size: 1,
        rotation: 17,
        flipped: true,
        visual_state: 'normal',
        revision: 1,
        automatic_down: false,
        automatic_image_asset_id: id(90),
      },
    ],
  }
}
if (!localStorage.getItem(storeKey)) localStorage.setItem(storeKey, JSON.stringify({db: initial(), events: []}))
const read = () => JSON.parse(localStorage.getItem(storeKey)).db
function dispatch(events) {
  for (const [table, eventType, row] of events) {
    for (const channel of channels)
      for (const {data, callback} of channel.handlers) {
        if (data.table !== table || (data.event !== '*' && data.event !== eventType)) continue
        if (data.filter) {
          const [column, value] = data.filter.split('=eq.')
          if (String(row[column]) !== value) continue
        }
        if (
          table === 'tabletop_token_signals' &&
          (row.master !== master || (!master && row.scene_id !== read().active))
        )
          continue
        if (table === 'tabletop_token_signals') wire.push(row)
        callback({eventType, new: eventType === 'DELETE' ? {} : row, old: eventType === 'DELETE' ? row : {}})
      }
  }
}
window.addEventListener('storage', event => {
  if (event.key === storeKey && event.newValue) dispatch(JSON.parse(event.newValue).events)
})
const uncovered = (db, row) =>
  Boolean(row?.visibility === 'campaign' && !fogCovers(db.fog[row.scene_id]?.areas ?? {}, row))
function write(db, events) {
  const former = read(),
    published = []
  function signal(scene, gm, reset = false) {
    const key = scene + ':' + gm,
      old = db.signals[key] ?? {},
      revision = (old.revision ?? 0) + 1
    const row = (db.signals[key] = {
      scene_id: scene,
      master: gm,
      revision,
      reset_revision: reset ? revision : (old.reset_revision ?? 0),
    })
    published.push(['tabletop_token_signals', old.revision ? 'UPDATE' : 'INSERT', row])
    return revision
  }
  for (const e of events) {
    const [table, type, row] = e
    if (table === 'tabletop_tokens') {
      const old = former.tokens.find(token => token.id === row.id),
        key = row.scene_id
      const next = type === 'DELETE' ? null : row
      const gm = signal(key, true),
        shared = uncovered(former, old) || uncovered(db, next) ? signal(key, false) : 0
      if (next) db.stamps[row.id] = {true: gm, false: shared}
    } else {
      if (table === 'tabletop_scene_fog') signal(row.scene_id, false, true)
      published.push(e)
    }
  }
  localStorage.setItem(storeKey, JSON.stringify({db, events: published}))
  queueMicrotask(() => dispatch(published))
}
const sceneRows = db =>
  [
    ['Armazém', id(31)],
    ['Estação', id(32)],
    ['Mansão', id(33)],
  ].map(([name, key], sort_order) => ({
    id: key,
    campaign_id: campaign.id,
    name,
    sort_order,
    status: key === db.active ? 'active' : 'draft',
    visibility: 'campaign',
    revision: db.sceneRevisions[key],
    map_asset_id: id(95),
    width: 1000,
    height: 620,
    initial_zoom: 1,
  }))
const linkRow = {
  id: link,
  campaign_id: campaign.id,
  owner_id: id(2),
  kind: 'player_character',
  source_character_id: original,
  link_state: 'live',
  revision: 1,
  sheet_data: {},
  name: 'Sobrevivente de teste',
}
const npcRow = {
  ...linkRow,
  id: id(23),
  kind: 'npc',
  name: 'Helena Valença',
  source_character_id: null,
  link_state: 'instance',
  owner_id: id(1),
}
const occultistRow = {...npcRow, id: id(25), name: 'Lívia das Sombras'}
const creatureRow = {...npcRow, id: id(24), kind: 'creature', name: 'Espectro da Estação'}
const extras = Array.from({length: 12}, (_, i) => ({
  id: id(100 + i),
  name: 'Vulto ' + (i + 1),
  campaign_id: campaign.id,
  revision: 1,
}))
const character = db => ({
  id: original,
  name: 'Sobrevivente de teste',
  owner_id: id(2),
  ruleset: 'base',
  concept: 'Personagem sintético',
  revision: db.revision,
  sheet_data: db.sheet,
})
const abilities = [
  ['combatente', 'Ataque Especial'],
  ['especialista', 'Eclético'],
  ['especialista', 'Perito'],
  ['ocultista', 'Escolhido pelo Outro Lado'],
].map(([family, name], index) => ({
  family,
  name,
  group_name: 'classe',
  nex: 5,
  id: `class_ability_${index}`,
  data: {efeito: 'Efeito catalogado para homologação.'},
}))
const rituals = ['Sangue', 'Energia', 'Morte'].map((element, index) => ({
  id: 'ritual_' + index,
  name: 'Sinal de ' + element,
  element,
  circle: 1,
  data: {
    nome: 'Sinal de ' + element,
    elemento: element,
    circulo: 1,
    custo_pe_base: 1,
    descricao: 'O alvo sofre 2d6 pontos de dano.',
  },
}))
function rows(table) {
  const db = read(),
    r = db.sheet.resources
  const data = {
    campaigns: [campaign],
    campaign_characters: master
      ? [
          linkRow,
          {...npcRow, sheet_data: db.sheet},
          {
            ...occultistRow,
            sheet_data: {
              ...db.sheet,
              identity: {
                ...db.sheet.identity,
                nex: 5,
                class: {id: 'ocultista', label: 'Ocultista', version: 'manual-1'},
              },
            },
          },
          {
            ...creatureRow,
            sheet_data: {modules: {creature_v1: {name: creatureRow.name, hp: {current: 30, max: 30}, type: 'Ameaça'}}},
          },
        ]
      : [linkRow],
    characters: [character(db)],
    narrative_npcs: master ? extras : [],
    media_assets: media,
    content_instances: rituals.map((row, i) => ({
      id: id(180 + i),
      campaign_character_id: occultistRow.id,
      revision: 1,
      created_at: '2026-12-01',
      data: manualCatalogInstance(row, 'rituals', row.element, db.sheet.rules),
    })),
    tabletop_scenes: sceneRows(db).filter(row => master || row.status === 'active'),
    tabletop_tokens: db.tokens,
    tabletop_scene_fog: Object.values(db.fog),
    tabletop_team_status: [
      {
        link_id: link,
        campaign_id: campaign.id,
        owner_id: id(2),
        name: linkRow.name,
        portrait_asset_id: id(94),
        updated_at: new Date(Date.UTC(2026, 11, 1, 0, 0, db.revision)).toISOString(),
        conditions: [],
        pv_current: r.pv.current,
        pv_max: r.pv.max,
        san_current: r.sanidade.current,
        san_max: r.sanidade.max,
        pe_current: r.pe.current,
        pe_max: r.pe.max,
      },
    ],
    official_abilities: abilities,
    official_rituals: rituals,
  }
  return structuredClone(data[table] ?? [])
}
function query(table) {
  let filter = [],
    single = false,
    operation,
    payload
  const builder = {
    insert: value => {
      operation = 'insert'
      payload = value
      return builder
    },
    delete: () => {
      operation = 'delete'
      return builder
    },
    select: () => builder,
    order: () => builder,
    abortSignal: () => builder,
    limit: () => builder,
    range: () => builder,
    not: () => builder,
    eq: (column, value) => {
      filter.push(
        row =>
          (column === 'campaigns.owner_id' && table === 'tabletop_scenes' ? campaign.owner_id : row[column]) === value
      )
      return builder
    },
    in: (column, values) => {
      filter.push(row => values.includes(row[column]))
      return builder
    },
    is: (column, value) => {
      filter.push(row => (row[column] ?? null) === value)
      return builder
    },
    single: () => {
      single = true
      return builder
    },
    maybeSingle: () => {
      single = true
      return builder
    },
    then(resolve) {
      calls.push(operation ? table + ':' + operation : table)
      let result = rows(table).filter(row => filter.every(fn => fn(row)))
      if (operation && table === 'tabletop_tokens') {
        const db = read()
        if (operation === 'insert') {
          const row = {
            id: crypto.randomUUID(),
            x: 0.28,
            y: 0.57,
            size: 1,
            rotation: 0,
            flipped: false,
            visibility: 'campaign',
            name_visible: true,
            visual_state: 'normal',
            revision: 1,
            ...payload,
          }
          db.tokens.push(row)
          appearance(db)
          result = [row]
          write(db, [[table, 'INSERT', row]])
        } else {
          db.tokens = db.tokens.filter(row => !result.some(item => item.id === row.id))
          write(
            db,
            result.map(row => [table, 'DELETE', row])
          )
        }
      }
      return Promise.resolve({data: single ? (result[0] ?? null) : result}).then(resolve)
    },
  }
  return builder
}
const legacyAssets = {base: id(90), combat: id(92), down: id(91), 'gallery:street': id(93)}
const notice = () => [
  ['character_token_notices', 'UPDATE', {link_id: link, viewer_id: id(1)}],
  ['character_token_notices', 'UPDATE', {link_id: link, viewer_id: id(2)}],
]
function rpc(name, args) {
  calls.push(name)
  const db = read()
  if (name === 'read_tabletop_token_delta') {
    if (!master && args.p_scene !== db.active) return {error: {code: '42501', message: 'Cena indisponível'}}
    const signal = db.signals[args.p_scene + ':' + master] ?? {},
      revision = signal.revision ?? 0
    const reset = args.p_after === null || args.p_after < (signal.reset_revision ?? 0)
    const visible = db.tokens.filter(row => row.scene_id === args.p_scene && (master || uncovered(db, row)))
    const data = {
      revision,
      reset,
      rows: visible
        .filter(row => reset || db.stamps[row.id]?.[master] > args.p_after)
        .map(({manual_variant_id, ...row}) => row),
      removed: reset ? [] : args.p_known.filter(token => !visible.some(row => row.id === token)),
    }
    projections.push(data)
    return {data}
  }
  if (name === 'list_tabletop_master_characters')
    return {data: master ? [{id: link, name: linkRow.name, player: 'Jogador da fixture'}] : []}
  if (name === 'list_character_token_variants' || name === 'list_tabletop_token_appearances') {
    if (name === 'list_tabletop_token_appearances' && !master) return {data: []}
    const token = db.tokens.find(row => row.id === args.p_token),
      manual = Boolean(token?.manual_image_asset_id || token?.manual_variant_image_key)
    if (args.p_link === npcRow.id || args.p_link === creatureRow.id) {
      const names =
        args.p_link === npcRow.id ? ['Retrato civil', 'Máscara de ferro'] : ['Forma material', 'Manifestação']
      return {
        data: names.map((name, i) => ({
          link_id: args.p_link,
          legacy_key: i ? 'gallery:street' : 'base',
          kind: i ? 'gallery' : 'base',
          name,
          origin: 'sheet',
          available: true,
          manual,
          active: i ? token?.manual_image_asset_id === id(93) : !manual,
        })),
      }
    }
    const legacy = [
      ['base', 'Token base'],
      ['combat', 'Token de combate'],
      ['down', 'Token caído'],
      ['gallery:street', 'Traje da galeria'],
    ]
      .filter(([key]) => master || db.legacy[key] !== false)
      .map(([key, name]) => ({
        link_id: link,
        legacy_key: key,
        kind: key.split(':')[0],
        name,
        origin: 'sheet',
        available: db.legacy[key] !== false,
        configured: true,
        manual,
        active: manual
          ? token.manual_image_asset_id === legacyAssets[key]
          : !db.selectedVariant &&
            key === (db.sheet.resources.pv.current === 0 && db.legacy.down !== false ? 'down' : (db.chosen ?? 'base')),
      }))
    const variants = [
      ['player', 'Traje de campanha', id(51)],
      ['master', 'Transformação secreta', id(52)],
    ]
      .filter(([key]) => master || db.variants[key])
      .map(([key, name, variantId]) => ({
        link_id: link,
        id: variantId,
        kind: 'variant',
        name,
        available: db.variants[key],
        origin: key,
        editable: master,
        configured: true,
        manual,
        active: manual
          ? token.manual_variant_id === variantId
          : db.selectedVariant === variantId && db.sheet.resources.pv.current > 0,
      }))
    return {data: [...variants, ...legacy]}
  }
  if (name === 'set_tabletop_instance_appearance') {
    const token = master && db.tokens.find(row => row.id === args.p_token)
    if (!token) return {error: {message: 'Token indisponível'}}
    Object.assign(token, {
      manual_image_asset_id: legacyAssets[args.p_key] ?? null,
      manual_variant_id: args.p_variant,
      manual_variant_image_key: args.p_variant ? id(99) : null,
      revision: token.revision + 1,
    })
    write(db, [['tabletop_tokens', 'UPDATE', token]])
    return {data: token}
  }
  if (name === 'read_encounter_v2')
    return {data: {encounter: db.encounter ?? null, signal_revision: db.encounter ? 1 : 0}}
  if (name === 'advance_tabletop_encounter_turn') {
    db.encounter.revision++
    db.encounter.round_number++
    write(db, [['campaign_encounters', 'UPDATE', {...db.encounter, campaign_id: campaign.id}]])
    return {data: {revision: db.encounter.revision, round_number: db.encounter.round_number, turn_index: 0}}
  }
  if (name === 'list_encounters_v2') return {data: []}
  if (name === 'choose_master_tabletop_legacy_token') {
    db.chosen = args.p_key
    db.selectedVariant = null
    write(db, [...notice(), ...appearance(db)])
    return {data: null}
  }
  if (name === 'set_character_legacy_token_availability' || name === 'manage_character_token_variant') {
    if (name === 'set_character_legacy_token_availability') db.legacy[args.p_key] = args.p_available
    else if (args.p_action === 'availability')
      db.variants[args.p_variant === id(51) ? 'player' : 'master'] = args.p_available
    else {
      db.selectedVariant = args.p_action === 'reset' ? null : args.p_variant
      db.chosen = null
    }
    write(db, [...notice(), ...appearance(db)])
    return {data: null}
  }
  if (name === 'save_tabletop_fog_area') {
    const {p_scene_id, p_area_id, p_area, p_revision} = args
    const record = db.fog[p_scene_id] ?? {scene_id: p_scene_id, areas: {}, revision: 0}
    if (!master || record.revision !== p_revision) return {error: {message: 'Conflito de revisão', code: '40001'}}
    if (p_area) record.areas[p_area_id] = p_area
    else delete record.areas[p_area_id]
    record.revision++
    db.fog[p_scene_id] = record
    write(db, [['tabletop_scene_fog', 'UPDATE', record]])
    return {data: record}
  }
  if (name === 'move_tabletop_token') {
    const token = db.tokens.find(row => row.id === args.p_token)
    if (!token || token.revision !== args.p_revision) return {error: {message: 'Token revision changed'}}
    Object.assign(token, {x: args.p_x, y: args.p_y, revision: token.revision + 1})
    write(db, [['tabletop_tokens', 'UPDATE', token]])
    return {data: token}
  }
  if (name === 'activate_tabletop_scene') {
    db.sceneRevisions[db.active]++
    db.sceneRevisions[args.p_scene]++
    db.active = args.p_scene
    const active = sceneRows(db).find(row => row.id === db.active)
    write(db, [['tabletop_scenes', 'UPDATE', active]])
    return {data: active}
  }
  return {data: []}
}
function appearance(db) {
  const down = db.sheet.resources.pv.current === 0,
    fallback = db.chosen === 'gallery:street' && db.legacy['gallery:street'] !== false ? id(93) : id(90)
  const legacy = down && db.legacy.down !== false ? id(91) : fallback
  const variant = !down && db.selectedVariant ? id(99) : null
  return db.tokens
    .filter(token => token.campaign_character_id === link)
    .flatMap(token => {
      if (
        token.automatic_down === down &&
        token.automatic_image_asset_id === legacy &&
        (token.variant_image_key ?? null) === variant
      )
        return []
      Object.assign(token, {
        automatic_down: down,
        automatic_image_asset_id: legacy,
        variant_image_key: variant,
        revision: token.revision + 1,
      })
      return [['tabletop_tokens', 'UPDATE', token]]
    })
}
export const supabase = {
  from: query,
  rpc(name, args) {
    const response = Promise.resolve(rpc(name, args))
    response.abortSignal = () => response
    return response
  },
  channel() {
    const channel = {
      handlers: [],
      on(_type, data, callback) {
        this.handlers.push({data, callback})
        return this
      },
      subscribe(callback) {
        this.status = callback
        channels.add(this)
        queueMicrotask(() => callback?.('SUBSCRIBED'))
        return this
      },
    }
    return channel
  },
  removeChannel(channel) {
    channels.delete(channel)
    return Promise.resolve()
  },
  storage: {
    from(bucket) {
      storageCalls.push(bucket)
      return {
        info: async path => {
          const asset = media.find(item => item.object_path === path)
          mediaCalls.push(['info', path])
          return {
            data: asset ? {id: asset.id, version: '1', size: asset.byte_size, contentType: asset.mime_type} : null,
          }
        },
        createSignedUrl: async path => {
          mediaCalls.push(['sign', path])
          return {data: {signedUrl: media.find(asset => asset.object_path === path)?.url}}
        },
      }
    },
  },
  functions: {
    async invoke(name, {body}) {
      calls.push(name)
      const db = read()
      if (name === 'game-action') {
        if (!master) return {error: {message: 'Ação indisponível'}}
        const resource = db.sheet.resources[body.resource],
          before = resource.current
        resource.current = Math.max(0, Math.min(resource.max, before + body.delta))
        db.revision++
        write(db, [
          ['characters', 'UPDATE', character(db)],
          [
            'tabletop_team_status',
            'UPDATE',
            {
              ...rows('tabletop_team_status')[0],
              updated_at: new Date(Date.UTC(2026, 11, 1, 0, 0, db.revision)).toISOString(),
              pv_current: db.sheet.resources.pv.current,
              pe_current: db.sheet.resources.pe.current,
              san_current: db.sheet.resources.sanidade.current,
            },
          ],
          ...appearance(db),
          ...notice(),
        ])
        return {
          data: {
            id: body.command_id,
            before_value: before,
            after_value: resource.current,
            resulting_revision: db.revision,
          },
        }
      }
      if (name === 'dice-roll')
        return {
          data: {
            id: crypto.randomUUID(),
            type: body.type,
            result: {name: body.type, total: 18, rolls: [], details: {}},
          },
        }
      if (name === 'character-token-image')
        return {
          data: new Blob([binary(media[3].url)], {type: 'image/png'}),
          response: {headers: new Headers({'X-Mesa-Image-Version': '1', 'X-Mesa-Image-Type': 'image/png'})},
        }
      if (name !== 'character-progression') return {data: null}
      const result = prepareSurvivorTransition({
        sheet: db.sheet,
        choices: body.choices,
        abilities,
        rituals,
        instances: [],
      })
      db.sheet = result.sheet
      db.revision++
      write(db, [['characters', 'UPDATE', character(db)]])
      return {data: {id: crypto.randomUUID()}}
    },
  },
}
window.mesaFixture = {
  seedHidden() {
    if (!master) return
    const db = read()
    const records = ['NPC encoberto', 'Criatura encoberta', 'Objeto encoberto'].map((name, n) => ({
      id: id(201 + n),
      scene_id: db.active,
      display_name: name,
      name_visible: true,
      visibility: 'campaign',
      revision: 1,
      visual_state: 'normal',
      x: 0.1 + n * 0.02,
      y: 0.31 + n * 0.11,
      size: 1,
    }))
    db.tokens.push(...records)
    write(
      db,
      records.map(row => ['tabletop_tokens', 'INSERT', row])
    )
  },
  read,
  calls,
  storageCalls,
  mediaCalls,
  wire,
  projections,
  rejoin() {
    for (const channel of channels) channel.status?.('SUBSCRIBED')
  },
  channels: () => channels.size,
  startEncounter() {
    const db = read()
    db.encounter = {
      id: id(62),
      title: 'Emboscada no Armazém',
      status: 'active',
      revision: 1,
      round_number: 1,
      turn_index: 0,
      teams: [{id: id(63), name: 'Investigadores', color: '#bc946e'}],
      participants: [
        {
          id: id(64),
          team_id: id(63),
          campaign_character_id: link,
          player_link_id: link,
          kind: 'player_character',
          visibility: 'campaign',
          turn_order: 1,
          initiative_total: 18,
          card: {name: linkRow.name, conditions: []},
        },
      ],
    }
    write(db, [
      ['encounter_live_state', 'UPDATE', {encounter_id: db.encounter.id, revision: 1, campaign_id: campaign.id}],
    ])
  },
}
