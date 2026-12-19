import {useEffect, useState, useSyncExternalStore} from 'react'
import {imageThumbnail} from '../lib/private-image-cache.js'

// Imagens do mural, só em memória. Os arquivos são imutáveis (o bucket não aceita troca), então
// cada um é baixado no máximo uma vez por janela, com a sessão da pessoa e sem cache em disco.
// Três tamanhos: miniatura de 256 px no próprio catálogo, prévia de 800 px e leitura de 1600 px.
const LIMIT = (globalThis.navigator?.deviceMemory ?? 8) <= 4 ? 28e6 : 60e6

export class MuralImages {
  constructor(client) {
    this.client = client
    this.meta = new Map()
    this.files = new Map()
    this.wanted = new Map()
    this.queue = []
    this.running = 0
    this.bytes = 0
    this.listeners = new Set()
    this.stats = {downloads: 0, bytes: 0, catalog: 0, evicted: 0}
  }
  subscribe = listener => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  changed() {
    if (this.frame || this.closed) return
    this.frame = setTimeout(() => {
      this.frame = null
      for (const listener of this.listeners) listener()
    }, 30)
  }
  // Junta os pedidos dos cartões que entraram na tela em uma consulta só.
  describe(id, thumbnail) {
    const known = this.meta.get(id)
    if (known && (known.row || known.until > Date.now()) && (!thumbnail || known.thumbnail)) return known.row
    if (this.wanted.has(id)) {
      if (thumbnail) this.wanted.set(id, true)
      return null
    }
    this.wanted.set(id, thumbnail)
    this.timer ??= setTimeout(() => void this.fetchCatalog(), 50)
    return known?.row ?? null
  }
  async fetchCatalog() {
    this.timer = null
    const all = [...this.wanted]
    for (const thumbnail of [true, false]) {
      const ids = all.filter(entry => entry[1] === thumbnail).map(entry => entry[0])
      for (let n = 0; n < ids.length; n += 60) {
        const slice = ids.slice(n, n + 60)
        this.stats.catalog++
        const {data, error} = await this.client
          .from('media_assets')
          .select('id,object_path,byte_size' + (thumbnail ? ',thumbnail_data' : ''))
          .in('id', slice)
        if (this.closed) return
        const rows = new Map((data ?? []).map(row => [row.id, row]))
        for (const id of slice) {
          this.wanted.delete(id)
          this.meta.set(id, {
            row: rows.get(id) ?? this.meta.get(id)?.row ?? null,
            thumbnail,
            until: Date.now() + (error ? 4000 : 30_000),
          })
        }
        this.changed()
      }
    }
  }
  thumbnail(id) {
    return id ? imageThumbnail(this.describe(id, true), 'small') : ''
  }
  url(id) {
    const file = this.files.get(id)
    if (!file?.url) return ''
    file.used = Date.now()
    return file.url
  }
  // Mantém o arquivo vivo enquanto alguém mostra; depois vira candidato a sair.
  hold(id) {
    let file = this.files.get(id)
    if (!file) {
      file = {id, users: 0, url: '', used: Date.now()}
      this.files.set(id, file)
    }
    file.users++
    if (!file.url && !file.job) {
      file.job = true
      this.queue.push(file)
      this.pump()
    }
    return () => {
      file.users--
      file.used = Date.now()
      if (!file.users && !file.url) {
        file.controller?.abort()
        if (this.files.get(id) === file) this.files.delete(id)
      } else this.prune()
    }
  }
  pump() {
    while (this.running < 4 && this.queue.length) {
      const file = this.queue.pop() // o mais recente é o que está na tela agora
      if (!file.users) {
        file.job = false
        continue
      }
      this.running++
      void this.load(file).finally(() => {
        this.running--
        file.job = false
        this.pump()
      })
    }
  }
  async load(file) {
    file.controller = new AbortController()
    let row = this.describe(file.id, false)
    for (let n = 0; !row && n < 60 && file.users && !this.closed; n++) {
      await new Promise(resolve => setTimeout(resolve, 60))
      const known = this.meta.get(file.id)
      row = known?.row
      if (known && !row) break
    }
    if (!row || !file.users || this.closed) return
    let data, error
    try {
      ;({data, error} = await this.client.storage
        .from('mesa-images')
        .download(row.object_path, {}, {signal: file.controller.signal, cache: 'no-store'}))
    } catch (reason) {
      error = reason
    }
    if (error || !data || this.closed || this.files.get(file.id) !== file) {
      if (error && !file.controller.signal.aborted) file.failed = true
      this.changed()
      return
    }
    file.url = URL.createObjectURL(data)
    file.size = data.size
    this.bytes += data.size
    this.stats.downloads++
    this.stats.bytes += data.size
    this.prune()
    this.changed()
  }
  drop(file) {
    if (file.url) {
      URL.revokeObjectURL(file.url)
      this.bytes -= file.size
    }
    file.controller?.abort()
    this.files.delete(file.id)
  }
  prune() {
    if (this.bytes <= LIMIT) return
    for (const file of [...this.files.values()].filter(f => !f.users && f.url).sort((a, b) => a.used - b.used)) {
      if (this.bytes <= LIMIT) break
      this.drop(file)
      this.stats.evicted++
    }
  }
  // Acesso retirado: some da memória na mesma hora, mesmo que ainda esteja aberto.
  keepOnly(allowed) {
    for (const file of [...this.files.values()]) if (!allowed.has(file.id)) this.drop(file)
    for (const id of [...this.meta.keys()]) if (!allowed.has(id)) this.meta.delete(id)
    this.changed()
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    clearTimeout(this.frame)
    for (const file of [...this.files.values()]) this.drop(file)
    this.meta.clear()
    this.listeners.clear()
  }
}

// page: {asset, preview, w, h}. pixels: lado maior na tela, já com zoom e densidade.
export function usePageImage(images, page, pixels) {
  const small = page?.preview ?? page?.asset,
    big = page?.asset
  const want = !page?.asset ? null : pixels <= 280 ? null : pixels <= 900 || !page.preview ? small : big
  const [settled, setSettled] = useState(null)
  useEffect(() => {
    if (!want) return setSettled(null)
    // Espera o zoom parar antes de baixar um tamanho maior.
    const timer = setTimeout(() => setSettled(want), 220)
    return () => clearTimeout(timer)
  }, [want])
  useEffect(() => (settled ? images.hold(settled) : undefined), [images, settled])
  // O retorno é o próprio endereço: só redesenha o cartão cuja imagem mudou.
  return useSyncExternalStore(images.subscribe, () =>
    !page?.asset
      ? ''
      : images.url(want ?? small) || (want === big && images.url(small)) || images.url(big) || images.thumbnail(small)
  )
}
