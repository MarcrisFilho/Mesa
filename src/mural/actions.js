import {alignBoxes, bounds, center, distributeBoxes, frameView, freePlace, round} from '../domain/mural-geometry.js'
import {canEdit} from '../domain/mural-state.js'
import {putOnTable, uploadToTable} from './publish.js'
import {cameraKey, loadCamera, saveCamera} from './prefs.js'
import {play} from './sound.js'
import {SYMBOLS, evidenceSize} from './looks.js'

const uuid = () => crypto.randomUUID()
const tilt = () => round((Math.random() - 0.5) * 5)

export const NEW_ITEM = {
  note: {w: 210, h: 170, data: {color: 'kraft'}},
  question: {w: 210, h: 150, data: {}},
  hypothesis: {w: 270, h: 170, data: {state: 'open'}},
  notebook: {kind: 'note', w: 150, h: 196, data: {folded: true, color: 'kraft'}},
  text: {w: 320, h: 70, data: {color: 'paper', size: 30}},
  chalktext: {kind: 'text', w: 340, h: 80, data: {chalk: true, size: 36}},
  timeline: {w: 620, h: 170, data: {title: 'Linha do tempo', events: []}},
}
// Formas que se desenham arrastando. Puxadas da barra, já vêm num tamanho pronto.
const DRAWN = {
  arrow: {w: 200, h: 110, data: {dir: [0.08, 0.86, 0.92, 0.14]}},
  circle: {w: 200, h: 150},
  rect: {w: 220, h: 150},
  region: {w: 520, h: 360},
}
const TEXT_KINDS = ['note', 'text', 'question', 'hypothesis', 'region']

// Tudo que a interface faz com o mural. `now` é um objeto vivo com o estado atual da janela:
// as funções são criadas uma vez só e os cartões não redesenham por causa delas.
export function createActions({store, client, channel, flow, board, now, set, user, campaignId, markSeen}) {
  const state = () => store.getState()
  const itemOf = id => state().items.get(id)
  const sound = name => play(name, now.prefs.sounds)
  const glide = duration => ({duration: now.prefs.animations ? duration : 0})
  const key = cameraKey(user.id, campaignId)
  let cameraTimer, ownCamera

  const withGroups = ids => {
    const groups = new Set([...ids].map(id => itemOf(id)?.group).filter(Boolean))
    if (!groups.size) return ids
    const all = new Set(ids)
    for (const item of state().items.values()) if (groups.has(item.group)) all.add(item.id)
    return all
  }
  const viewInfo = () => {
    const size = board.current?.size(),
      v = flow.getViewport()
    return size
      ? {
          x: round((size.width / 2 - v.x) / v.zoom),
          y: round((size.height / 2 - v.y) / v.zoom),
          z: round(v.zoom * 100) / 100,
          w: Math.round(size.width),
          h: Math.round(size.height),
        }
      : null
  }
  const top = () => Math.max(0, ...[...state().items.values()].map(item => item.z)) + 1

  const ui = {
    top,
    setLink: set.link,
    setEditing: set.editing,
    // Seleção que pode ser mostrada aos outros: nunca item pessoal nem pista reservada.
    openIds: ids => ids.filter(id => itemOf(id) && !itemOf(id).private && !itemOf(id).reserved),
    selected: () => now.selection,
    select(ids, {expand = false} = {}) {
      const next = expand ? withGroups(ids) : ids
      if (next.size === now.selection.size && [...next].every(id => now.selection.has(id))) return
      now.selection = next
      set.selection(next)
      if (next.size) set.link(null)
      channel.select(ui.openIds([...next]))
    },
    setTool(name, options = {}) {
      set.tool(old => {
        if (name === 'select') return {name, style: old.style, color: old.color, width: old.width}
        if (name === 'thread')
          return {
            ...old,
            name,
            place: false,
            symbol: undefined,
            connect: {from: options.from ?? null},
            style: options.style ?? old.style ?? {kind: 'observed', color: 'red', width: 2.5},
          }
        return {
          name,
          style: old.style,
          color: options.color ?? old.color ?? 'red',
          width: options.width ?? old.width ?? 4,
          symbol: name === 'symbol' ? (options.symbol ?? old.symbol ?? Object.keys(SYMBOLS)[0]) : undefined,
          place: Boolean(NEW_ITEM[name]) || name === 'symbol',
        }
      })
    },
    showDetails(tab = 'details') {
      set.tab(tab)
      set.panel(true)
    },

    // -------------------------------------------------------------- criar
    createItem(kind, v, {edit = false, quiet = false} = {}) {
      const id = uuid()
      void store.commit([store.add('item', {kind, rot: 0, z: top(), ...v}, id)])
      if (!quiet) ui.select(new Set([id]))
      if (edit) setTimeout(() => set.editing(id), 30)
      sound('pin')
      return id
    },
    // O papel que a ferramenta põe no mural, ainda sem lugar. Nulo para o que não vira papel.
    blank(name, {symbol, color = 'red', width = 4} = now.tool) {
      if (name === 'symbol') return {kind: 'shape', w: 72, h: 72, rot: 0, data: {shape: symbol, color}}
      if (DRAWN[name]) {
        const {data, ...size} = DRAWN[name]
        return name === 'region'
          ? {kind: name, ...size, rot: 0, z: -1, data: {}}
          : {kind: 'shape', ...size, rot: 0, data: {shape: name, color, width, ...data}}
      }
      const base = NEW_ITEM[name]
      if (!base) return null
      return {
        kind: base.kind ?? name,
        w: base.w,
        h: base.h,
        data: name === 'chalktext' ? {...base.data, color} : base.data,
        rot: ['note', 'notebook', 'question', 'hypothesis'].includes(name) ? tilt() : 0,
      }
    },
    placeAt(point, name = now.tool.name, item = ui.blank(name)) {
      const id = ui.createItem(
        item.kind,
        {...item, x: round(point.x - item.w / 2), y: round(point.y - item.h / 2)},
        {edit: TEXT_KINDS.includes(item.kind) && name !== 'notebook'}
      )
      ui.setTool('select')
      if (name === 'timeline') ui.showDetails()
      if (name === 'notebook') setTimeout(() => ui.openItem(id), 60)
    },
    // Ferramenta arrastada da barra e solta no mural.
    dropTool(name, item, point, {onto} = {}) {
      if (item) ui.placeAt(point, name, item)
      else if (name === 'file') ui.pickFiles(point)
      else if (name === 'ping') ui.ping(point)
      else if (name === 'thread') ui.setTool('thread', onto && {from: {id: onto, at: undefined}})
    },
    drawn(v) {
      const keep = v.kind === 'stroke'
      if (v.kind === 'view') {
        const count = [...state().items.values()].filter(item => item.kind === 'view').length + 1
        ui.createItem('view', {...v, data: {title: `Enquadramento ${count}`}}, {quiet: true})
        ui.showDetails('views')
      } else
        ui.createItem(v.kind, {...v, ...(v.kind === 'region' && {z: -1})}, {edit: v.kind === 'region', quiet: keep})
      // O lápis continua na mão; as outras ferramentas voltam ao cursor.
      if (!keep) ui.setTool('select')
    },
    // Documento do acervo ou arquivo do computador. Sem ponto, vai para o meio da tela.
    dropDocument: (doc, point) => void putOnTable(context, doc, point),
    dropFiles: (files, point) => void uploadToTable(context, files, point),
    pickFiles: point => set.picking(point),
    openArchive: first => set.archive({first}),
    // Cartão novo para uma entrega que já existe. Nenhum arquivo é copiado.
    pinDelivery(delivery, page, point) {
      const row = state().deliveries.get(delivery)
      if (!row) return null
      const size = evidenceSize(row.kind, row.pages.find(p => p.id === page) ?? row.pages[0]),
        at = point ?? board.current?.middle() ?? {x: 0, y: 0}
      return ui.createItem('evidence', {
        delivery,
        page: page ?? null,
        // Solto com o mouse fica onde caiu; pelo botão, procura uma vaga.
        ...(point
          ? {x: round(at.x - size.w / 2), y: round(at.y - size.h / 2)}
          : freePlace(state().items.values(), size, at)),
        rot: tilt(),
        ...size,
      })
    },

    // -------------------------------------------------------------- fios
    connectTo(id, at) {
      const {connect, style} = now.tool
      if (!connect) return
      if (!connect.from) set.tool(old => ({...old, connect: {from: {id, at}}}))
      else if (connect.from.id !== id) {
        ui.linkItems(connect.from.id, id, {from_at: connect.from.at, to_at: at, ...style})
        set.tool(old => ({...old, connect: {from: null}}))
      }
    },
    linkItems(from, to, v = {}) {
      const id = uuid()
      void store.commit([store.add('link', {from, to, kind: 'observed', color: 'red', width: 2.5, ...v}, id)])
      sound('thread')
      set.link(id)
      set.tab('details')
      return id
    },
    connectMany(ids) {
      const [first, ...rest] = [...ids]
      void store.commit(
        rest.map(to => store.add('link', {from: first, to, kind: 'observed', color: 'red', width: 2.5}))
      )
      sound('thread')
    },
    pickLink(id, event) {
      event.stopPropagation()
      ui.select(new Set())
      set.link(id)
      set.tab('details')
      if (event.type === 'contextmenu') {
        event.preventDefault()
        set.menu({x: event.clientX, y: event.clientY, link: id})
      }
    },
    removeLink(id) {
      void store.commit([{t: 'link', op: 'del', id}])
      set.link(null)
    },

    // -------------------------------------------------------------- mexer
    focusItem(id) {
      if (!now.selection.has(id)) ui.select(new Set([id]), {expand: true})
    },
    openDelivery(delivery, page, mark) {
      markSeen(delivery)
      set.reader({delivery, page, mark, focus: document.activeElement})
    },
    openItem(id) {
      const item = itemOf(id)
      if (!item) return
      if (item.delivery) {
        ui.openDelivery(item.delivery, item.page, item.data.rect ? {rect: item.data.rect, item: id} : {item: id})
      } else if (item.data.folded) set.notebook(id)
      else if (TEXT_KINDS.includes(item.kind) && canEdit(state(), item, 'edit')) set.editing(id)
      else ui.showDetails()
    },
    patch(ids, change) {
      return store.commit(
        [...ids].map(id => {
          const item = itemOf(id)
          return item && store.set_('item', id, typeof change === 'function' ? change(item) : change)
        })
      )
    },
    remove(ids) {
      const allowed = [...ids].filter(id => canEdit(state(), itemOf(id), 'delete'))
      if (!allowed.length) return store.notify('Você não pode apagar o que está travado ou é de outra pessoa.', 'warn')
      void store.commit(allowed.map(id => ({t: 'item', op: 'del', id})))
      const partial = allowed.length < ids.size
      ui.select(new Set())
      store.notify(
        partial
          ? 'Apagado só o que você pode apagar. Ctrl+Z desfaz.'
          : allowed.length > 1
            ? `${allowed.length} itens retirados do mural. Ctrl+Z desfaz.`
            : 'Item retirado do mural. Ctrl+Z desfaz.'
      )
    },
    duplicate(ids) {
      const copies = new Map(),
        groups = new Map(),
        base = top()
      const ops = [...ids].map((id, n) => {
        const item = itemOf(id)
        if (!item) return null
        copies.set(id, uuid())
        if (item.group && !groups.has(item.group)) groups.set(item.group, uuid())
        const {kind, w, h, rot, data, delivery, page} = item
        return store.add(
          'item',
          {
            kind,
            w,
            h,
            rot,
            data,
            x: round(item.x + 36),
            y: round(item.y + 36),
            z: base + n,
            private: item.private,
            ...(delivery && {delivery, page}),
            ...(item.group && {group: groups.get(item.group)}),
          },
          copies.get(id)
        )
      })
      for (const row of state().links.values())
        if (copies.has(row.from) && copies.has(row.to)) {
          const {kind, color, width, dashed, title, note, from_at, to_at} = row
          ops.push(
            store.add('link', {
              from: copies.get(row.from),
              to: copies.get(row.to),
              kind,
              color,
              width,
              dashed,
              title,
              note,
              from_at,
              to_at,
              private: row.private,
            })
          )
        }
      void store.commit(ops)
      ui.select(new Set(copies.values()))
    },
    group: ids => void ui.patch(ids, {group: uuid()}),
    ungroup: ids => void ui.patch(ids, {group: null}),
    layer(ids, where) {
      const all = [...state().items.values()].map(item => item.z),
        base = where === 'front' ? Math.max(...all) + 1 : Math.min(...all) - ids.size
      const ordered = [...ids].sort((a, b) => itemOf(a).z - itemOf(b).z)
      void store.commit(ordered.map((id, n) => store.set_('item', id, {z: base + n})))
    },
    arrange(ids, mode) {
      const list = [...ids].map(itemOf).filter(item => item && canEdit(state(), item, 'move'))
      const next = mode === 'x' || mode === 'y' ? distributeBoxes(list, mode) : alignBoxes(list, mode)
      void store.commit(next.map(({id, x, y}) => store.set_('item', id, {x: round(x), y: round(y)})))
    },
    nudge(ids, dx, dy) {
      const list = [...ids].filter(id => canEdit(state(), itemOf(id), 'move'))
      void ui.patch(list, item => ({x: round(item.x + dx), y: round(item.y + dy)}))
    },

    // -------------------------------------------------------------- câmera
    viewInfo,
    middle: () => board.current?.middle(),
    locate(ids, {mark = true, pad = 140} = {}) {
      const list = (Array.isArray(ids) ? ids : [ids]).map(itemOf).filter(Boolean),
        box = bounds(list)
      if (!box || !board.current) return
      ui.releaseCamera()
      const {width, height} = board.current.size()
      void flow.setViewport(frameView(box, width, height, {pad: Math.min(pad, width * 0.18), max: 1.15}), glide(420))
      if (mark && list.length === 1 && list[0].kind !== 'view') {
        set.found(list[0].id)
        setTimeout(() => set.found(id => (id === list[0].id ? null : id)), 1800)
      }
    },
    fitAll() {
      const ids = [...state().items.values()].filter(item => item.kind !== 'view').map(item => item.id)
      if (ids.length) ui.locate(ids, {mark: false, pad: innerWidth < 700 ? 20 : 70})
      else void flow.setViewport({x: 400, y: 260, zoom: 1}, glide(300))
    },
    goTo(point) {
      ui.releaseCamera()
      const {width, height} = board.current.size(),
        zoom = Math.max(0.5, Math.min(1.2, point.z || 1))
      void flow.setViewport({x: width / 2 - point.x * zoom, y: height / 2 - point.y * zoom, zoom}, glide(420))
    },
    startCamera(instance) {
      const saved = loadCamera(key)
      if (saved) void instance.setViewport(saved)
      else ui.fitAll()
    },
    cameraSettled(camera) {
      clearTimeout(cameraTimer)
      // A câmera de quem está sendo acompanhado não vira a sua.
      if (!channel.getState().following) cameraTimer = setTimeout(() => saveCamera(key, camera), 400)
    },
    // Mexer na própria câmera sempre encerra o acompanhamento.
    releaseCamera() {
      if (!channel.getState().following) return
      channel.follow(null)
      ownCamera = null
    },
    follow(id) {
      const current = channel.getState().following
      if (!id || current === id) {
        channel.follow(null)
        if (ownCamera) void flow.setViewport(ownCamera, glide(400))
        ownCamera = null
        return
      }
      if (!current) ownCamera = flow.getViewport()
      channel.follow(id)
    },
    followFrame(message) {
      const size = board.current?.size()
      if (!size || !message.w || !message.h) return
      const zoom = message.z * Math.min(1.4, size.width / message.w, size.height / message.h)
      void flow.setViewport(
        {x: size.width / 2 - message.x * zoom, y: size.height / 2 - message.y * zoom, zoom},
        glide(480)
      )
    },

    // -------------------------------------------------------------- sinais
    showPing(point) {
      sound('ping')
      const ping = {...point, key: uuid()}
      set.pings(old => [...old.slice(-5), ping])
      setTimeout(() => set.pings(old => old.filter(p => p.key !== ping.key)), 2000)
    },
    ping(point) {
      if (channel.ping({x: Math.round(point.x), y: Math.round(point.y)})) ui.showPing({...point, u: user.id})
      ui.setTool('select')
    },
    callOut() {
      const view = viewInfo(),
        only = itemOf([...now.selection][0])
      const open = only && !only.private && !only.reserved
      const point = open ? center(only) : view
      if (channel.call({x: Math.round(point.x), y: Math.round(point.y), z: view.z})) {
        ui.showPing({...point, u: user.id})
        store.notify('Quem está no mural recebeu o aviso com o caminho até aqui.')
      } else store.notify('Espere alguns segundos antes de chamar de novo.', 'warn')
    },
  }
  const context = {store, client, campaignId, ui}
  return ui
}
