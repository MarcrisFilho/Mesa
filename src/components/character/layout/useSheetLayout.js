import {useLayoutEffect, useMemo, useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {bandFor} from '../../../domain/sheet-layout/blocks.js'
import {
  EMPTY_PREFERENCES,
  deleteLayout,
  duplicateLayout,
  findEntry,
  isShared,
  readPreferences,
  renameLayout,
  resolveActive,
  saveLayout,
  setActive,
} from '../../../domain/sheet-layout/document.js'
import {BLANK, ORIGINAL} from '../../../domain/sheet-layout/presets.js'
import {currentQueryIdentity, queryClient} from '../../../lib/query-cache.js'
import {layoutDrafts} from '../../../lib/sheet-layout-drafts.js'
import {saveSheetLayouts, sheetLayoutQuery, sheetLayoutsEnabled} from '../../../lib/sheet-layout-preferences.js'

const PROBLEMS = {
  future: 'Este layout foi salvo por uma versão mais nova do MESA. Ele continua guardado; aqui aparece a original.',
  invalid: 'Este layout não pôde ser lido. Ele continua guardado; aqui aparece a original.',
  missing: 'O layout escolhido não existe mais. Aqui aparece a original.',
}
const UNREADABLE = 'Seus layouts foram salvos por uma versão mais nova do MESA. Atualize a página para usá-los.'
const newId = () => crypto.randomUUID()

export class LayoutConflict extends Error {}

// Preferência, rascunho e largura útil da ficha. Sem `context` (demo, painel do mestre) nada é consultado.
export default function useSheetLayout({client, target, context}) {
  const enabled = Boolean(context) && sheetLayoutsEnabled
  const [scope] = useState(currentQueryIdentity)
  const [column, id] = Object.entries(target)[0]
  const options = sheetLayoutQuery(client, scope, column, id)
  const query = useQuery({...options, enabled, refetchOnReconnect: false}, queryClient)
  const prefs = useMemo(() => readPreferences(query.data?.document), [query.data])
  const revision = query.data?.revision ?? 0

  // Layout que chegou depois de a original já estar na tela espera um clique, para não trocar sob a mão.
  const [accepted, setAccepted] = useState(Boolean(query.data))
  const resolved = resolveActive(prefs, context ?? 'full')
  const late = enabled && !accepted && Boolean(resolved.layout)
  const active = late ? {...resolved, ref: 'original', layout: null} : resolved

  const draftKey = JSON.stringify([scope, column, id, context])
  const [draft, setDraftState] = useState(() => (enabled ? (layoutDrafts.get(draftKey) ?? null) : null))
  const [resumed, setResumed] = useState(Boolean(draft))
  const [gallery, setGallery] = useState(false)
  const setDraft = next => {
    if (next) layoutDrafts.set(draftKey, next)
    else layoutDrafts.delete(draftKey)
    setDraftState(next)
  }

  const root = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = root.current
    if (!enabled || !element) return
    const measure = () => {
      const style = getComputedStyle(element)
      setWidth(Math.floor(element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [enabled])

  async function persist(change, current = {prefs, revision}) {
    if (!query.data && !current.fresh) throw new Error('Seus layouts ainda não carregaram. Tente novamente.')
    if (!current.prefs.readable) throw new Error(UNREADABLE)
    const result = change(current.prefs)
    const next = result.prefs ?? result
    try {
      await saveSheetLayouts(client, {scope, column, id, revision: current.revision, prefs: next})
    } catch (cause) {
      if (cause?.code !== '40001') throw cause
      throw new LayoutConflict('Seus layouts mudaram em outra aba ou aparelho.')
    }
    setAccepted(true)
    return result
  }
  async function reload() {
    const {data} = await query.refetch({throwOnError: true})
    return {prefs: readPreferences(data.document), revision: data.revision, fresh: true}
  }
  // Uma edição por vez; o editor guarda a composição inteira para desfazer.
  function open(layout, {name, untouched = true} = {}) {
    setGallery(false)
    setResumed(false)
    setDraft({layout, name, band: null, past: [], future: [], dirty: !untouched})
  }
  return {
    enabled,
    context,
    client,
    root,
    width,
    band: bandFor(width),
    prefs: query.data ? prefs : EMPTY_PREFERENCES,
    ready: Boolean(query.data),
    active,
    problem: late ? '' : (PROBLEMS[active.problem] ?? ''),
    unreadable: enabled && !prefs.readable ? UNREADABLE : '',
    failed: enabled && query.isError && !query.data,
    retry: () => query.refetch(),
    late,
    accept: () => setAccepted(true),
    gallery,
    openGallery: () => setGallery(true),
    closeGallery: () => setGallery(false),
    draft,
    resumed,
    setDraft,
    discard: () => setDraft(null),
    shared: layoutId => isShared(prefs, layoutId, context),
    owned: layoutId => Boolean(findEntry(prefs, layoutId)),
    use: ref => persist(current => setActive(current, context, ref)),
    duplicate: layoutId => persist(current => duplicateLayout(current, layoutId, newId())),
    rename: (layoutId, name) => persist(current => renameLayout(current, layoutId, name)),
    remove: layoutId => persist(current => deleteLayout(current, layoutId)),
    reload,
    edit(layout) {
      const own = findEntry(prefs, layout.id)
      open(layout, {name: own ? layout.name : layout === ORIGINAL ? 'Minha ficha' : `Meu ${layout.name}`})
    },
    editActive() {
      const layout = active.layout ?? ORIGINAL
      this.edit(layout)
    },
    editBlank: () => open(BLANK, {name: 'Meu layout'}),
    // `fresh`: salva por cima do que está no servidor agora, sempre como layout novo (saída do conflito).
    async save({layout, name, copy = false, fresh = false}) {
      const saved = await persist(
        current => saveLayout(current, {context, layout, name, copy: copy || fresh, newId: newId()}),
        fresh ? await reload() : undefined
      )
      setDraft(null)
      return saved
    },
  }
}
