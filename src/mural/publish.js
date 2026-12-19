import {deliveryOf, kindFrom, publicPages, titleFrom} from '../domain/mural-documents.js'
import {bounds, freePlace, round} from '../domain/mural-geometry.js'
import {readFile, savePages, sendPages, sweepImages, undoUploads} from './ingest.js'
import {evidenceSize} from './looks.js'

// Tudo que põe ou tira documento da mesa. Usado pelo mural, pela gaveta e pela Central.
export const check = ({data, error}) => {
  if (error) throw error
  return data
}
export const asPage = page =>
  page && {asset: page.asset_id, preview: page.preview_asset_id, w: page.width, h: page.height}
export const DOC_COLUMNS =
  'id,folder_id,author_id,kind,title,summary,master_note,location,characters,session_label,category,tags,status,version,preset,updated_at'
const PAGE_COLUMNS = 'id,version,position,side,origin,source_page_id,label,asset_id,preview_asset_id,width,height'
const DROP_LIMIT = 12
const uuid = () => crypto.randomUUID()

export const liveDeliveries = (state, doc) =>
  [...state.deliveries.values()].filter(d => d.master?.document === doc && !d.master.revoked)

export function audienceText(members, {audience, readers}) {
  if (audience === 'all') return 'Todos veem'
  const names = readers.map(id => members.find(m => m.id === id)?.name.split(' ')[0]).filter(Boolean)
  if (!names.length) return 'Só você vê'
  const last = names.pop()
  return names.length ? `Só ${names.join(', ')} e ${last} veem` : `Só ${last} vê`
}

// Solto com o mouse fica onde caiu. Pelo botão, procura vaga no meio da tela; na Central,
// onde não há tela do mural, fica ao lado das outras pistas.
function cardAt({store, ui}, size, point) {
  const items = [...store.getState().items.values()],
    middle = ui.middle?.(),
    cards = bounds(items.filter(item => item.kind === 'evidence'))
  let spot = {x: 0, y: 0}
  if (point) spot = {x: round(point.x - size.w / 2), y: round(point.y - size.h / 2)}
  else if (middle) spot = freePlace(items, size, middle)
  else if (cards) spot = freePlace(items, size, {x: cards.x + cards.w + size.w, y: cards.y + cards.h / 2})
  return {
    id: uuid(),
    ...spot,
    ...size,
    rot: round((Math.random() - 0.5) * 5),
    z: Math.max(0, ...items.map(item => item.z)) + 1,
  }
}
function pinAgain(context, delivery, point) {
  const {id, ...place} = cardAt(context, evidenceSize(delivery.kind, delivery.pages[0]), point)
  void context.store.commit([context.store.add('item', {kind: 'evidence', delivery: delivery.id, ...place}, id)])
  return id
}

// Entrega recolhida com as mesmas páginas: voltar por ela traz as marcações dos jogadores.
function recalled(state, doc, pages) {
  const key = entries => entries.sort().join()
  const want = key(pages.map(({page, text}) => page.id + Boolean(text)))
  return [...state.deliveries.values()]
    .filter(d => d.master?.document === doc && d.master.revoked && d.master.version === pages[0].page.version)
    .sort((a, b) => (a.master.revoked < b.master.revoked ? 1 : -1))
    .find(d => key(d.pages.map(page => page.source + Boolean(page.text))) === want)
}

// Põe o documento na mesa com o que já está configurado nele. Devolve o id do cartão.
export async function putOnTable(context, doc, point) {
  const {client, store} = context
  const open = liveDeliveries(store.getState(), doc.id)[0]
  if (open) {
    store.notify(`Outro cartão de “${open.title}” foi para a mesa.`)
    return pinAgain(context, open, point)
  }
  const id = uuid(),
    {movers, ...spec} = deliveryOf(doc)
  let card = null
  try {
    const rows = check(
      await client
        .from('case_pages')
        .select(PAGE_COLUMNS)
        .eq('document_id', doc.id)
        .eq('version', doc.version)
        .order('position')
    )
    const pages = publicPages(rows, doc.preset)
    if (!pages.length)
      throw new Error('Este documento está vazio. Abra as configurações e acrescente um arquivo ou texto.')
    const back = recalled(store.getState(), doc.id, pages)
    if (back) {
      const {readers, ...patch} = spec
      await store.rpc('case_update_delivery', {
        p_delivery: back.id,
        p_patch: {...patch, movers, revoked: false, ...(spec.audience === 'some' && {readers})},
      })
      await store.sync()
      card = pinAgain(context, back, point)
    } else {
      const first = pages[0].page
      const place = cardAt(
        context,
        evidenceSize(doc.kind, {asset: first.asset_id, w: first.width, h: first.height}),
        point
      )
      card = place.id
      await store.rpc('case_deliver', {
        p_document: doc.id,
        p_delivery: id,
        p_spec: {
          ...spec,
          ...(movers && {movers}),
          pages: pages.map(({page, text}) => ({page: page.id, text, label: page.label})),
          place,
        },
      })
      await store.sync()
    }
  } catch (error) {
    // A resposta pode ter se perdido depois de gravar: confere antes de dizer que falhou.
    await store.sync()
    if (!store.getState().deliveries.has(id)) {
      store.notify(error.message, 'error')
      return null
    }
  }
  store.notify(`“${spec.title}” está na mesa. ${audienceText(store.getState().members, spec)}.`, 'info', {
    label: 'Desfazer',
    run: () => takeBack(context, doc.id),
  })
  return card
}

// Recolhe: os jogadores perdem o acesso primeiro, depois os cartões saem da mesa.
export async function takeBack({store}, doc) {
  const ids = new Set(liveDeliveries(store.getState(), doc).map(d => d.id))
  try {
    for (const id of ids) await store.rpc('case_update_delivery', {p_delivery: id, p_patch: {revoked: true}})
    await store.commit(
      [...store.getState().items.values()]
        .filter(item => ids.has(item.delivery))
        .map(item => ({t: 'item', op: 'del', id: item.id})),
      {undoable: false}
    )
    return true
  } catch (error) {
    store.notify(error.message, 'error')
    return false
  } finally {
    await store.sync()
  }
}

// Um arquivo por vez, com o andamento na tela. Devolve quantos deram certo.
async function eachFile(store, files, work) {
  const list = [...files]
  if (!list.length) return 0
  if (list.length > DROP_LIMIT || store.getState().busy) {
    store.notify(
      list.length > DROP_LIMIT ? `No máximo ${DROP_LIMIT} arquivos por vez.` : 'Espere o envio atual terminar.',
      'warn'
    )
    return 0
  }
  let done = 0
  for (const [n, file] of list.entries()) {
    const say = text => store.set({busy: `${list.length > 1 ? `${n + 1} de ${list.length}: ` : ''}${text}`})
    let source
    try {
      say(`Lendo ${file.name}…`)
      source = await readFile(file)
      const kind = kindFrom(file.name, file.type.startsWith('image/'))
      await work({source, kind, title: titleFrom(file.name, kind), n}, (page, all) =>
        say(all > 1 ? `Enviando ${file.name}, página ${page} de ${all}` : `Enviando ${file.name}…`)
      )
      done++
    } catch (error) {
      store.notify(error.message, 'error')
    } finally {
      void source?.close()
    }
  }
  store.set({busy: ''})
  return done
}

// Arquivo do computador direto na mesa. Vale para o mestre e para os jogadores.
export async function uploadToTable(context, files, point) {
  const {client, campaignId, store} = context
  const {viewing, role, rights} = store.getState()
  if (viewing) return
  if (role !== 'master' && !rights.upload) {
    store.notify('O mestre não liberou o envio de arquivos para você.', 'warn')
    return
  }
  let last
  const done = await eachFile(store, files, async ({source, kind, title, n}, progress) => {
    const {rows, sent} = await sendPages(client, campaignId, source.pages, progress)
    const id = uuid(),
      at = point && {x: point.x + n * 56, y: point.y + n * 40}
    try {
      await store.rpc('case_upload', {
        p_campaign: campaignId,
        p_delivery: id,
        p_spec: {title, kind, pages: rows, place: cardAt(context, evidenceSize(kind, rows[0]), at)},
      })
      await store.sync()
    } catch (error) {
      await store.sync()
      if (!store.getState().deliveries.has(id)) {
        await undoUploads(client, campaignId, sent)
        throw error
      }
    }
    last = {id, title}
  })
  if (!done) return
  const doc = store.getState().deliveries.get(last.id)?.master?.document
  store.notify(
    done > 1 ? `${done} arquivos na mesa. Todos veem.` : `“${last.title}” está na mesa. Todos veem.`,
    'info',
    doc && done === 1 ? {label: 'Desfazer', run: () => takeBack(context, doc)} : undefined
  )
}

// Só guarda no acervo. Nada chega aos jogadores.
export async function importToArchive({client, campaignId, store}, files, folder, onSaved) {
  const done = await eachFile(store, files, async ({source, kind, title}, progress) => {
    const doc = check(
      await client
        .from('case_documents')
        .insert({campaign_id: campaignId, title, kind, ...(folder && {folder_id: folder})})
        .select(DOC_COLUMNS)
        .single()
    )
    try {
      await savePages(client, campaignId, doc.id, source.pages, {onProgress: progress})
    } catch (error) {
      // Documento criado pela metade não fica no acervo.
      await client.rpc('case_delete_document', {p_document: doc.id}).then(() => sweepImages(client))
      throw error
    }
  })
  if (!done) return
  await onSaved()
  store.notify(done > 1 ? `${done} documentos guardados no acervo.` : 'Guardado no acervo.')
}
