const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const types = new Set(['image/png', 'image/webp', 'image/jpeg'])

export function createTokenImageHandler({admin, asUser, allowedOrigins = []}) {
  return async req => {
    const origin = req.headers.get('origin'),
      headers = {
        'Cache-Control': 'private, no-store',
        Vary: 'Origin',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Expose-Headers': 'X-Mesa-Image-Version, X-Mesa-Image-Type',
        'X-Content-Type-Options': 'nosniff',
      }
    if (origin && allowedOrigins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin
    const json = (status, value) =>
      new Response(JSON.stringify(value), {status, headers: {...headers, 'Content-Type': 'application/json'}})
    const unavailable = () => json(404, {error: 'Imagem indisponível.'})
    if (origin && !allowedOrigins.includes(origin)) return json(403, {error: 'Origem não autorizada.'})
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers})
    if (req.method !== 'POST') return json(405, {error: 'Método inválido.'})
    const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
    if (!token) return json(401, {error: 'Sessão necessária.'})
    try {
      const raw = await req.text()
      if (raw.length > 1024) return json(400, {error: 'Pedido inválido.'})
      const body = JSON.parse(raw)
      if (!body || Array.isArray(body) || typeof body !== 'object') return unavailable()
      const viewer = asUser(token)
      // PostgREST validates the caller's JWT and RLS scope before any service-role Storage call.
      if (body.action === 'cleanup') {
        if (body.abandon != null && !uuid.test(body.abandon)) return unavailable()
        const {data: files, error} = await viewer.rpc('claim_character_variant_cleanup', {
          p_abandon: body.abandon ?? null,
        })
        if (error || !files) return unavailable()
        if (files.length) {
          const removed = await admin.storage.from('mesa-token-variants').remove(files)
          if (removed.error) return json(503, {error: 'Limpeza pendente.'})
          const finished = await admin.rpc('finish_character_variant_cleanup', {p_files: files})
          if (finished.error) return json(503, {error: 'Limpeza pendente.'})
        }
        return json(200, {ok: true})
      }
      let file
      if (body.action === 'map' && uuid.test(body.scene) && uuid.test(body.file)) {
        const allowed = await viewer.rpc('can_render_character_variant', {p_scene: body.scene, p_file: body.file})
        if (allowed.error || allowed.data !== true) return unavailable()
        file = body.file
      } else if (body.action === 'preview' && uuid.test(body.variant)) {
        const resolved = await viewer.rpc('resolve_character_variant_preview', {p_variant: body.variant})
        if (resolved.error || !uuid.test(resolved.data)) return unavailable()
        file = resolved.data
      } else return unavailable()
      if (body.known === file) return json(200, {unchanged: true})
      const {data: blob, error} = await admin.storage.from('mesa-token-variants').download(file)
      if (error || !blob || !types.has(blob.type) || blob.size < 1 || blob.size > 5 * 1024 * 1024) return unavailable()
      return new Response(blob, {
        headers: {
          ...headers,
          'Content-Type': 'application/octet-stream',
          'X-Mesa-Image-Type': blob.type,
          'X-Mesa-Image-Version': file,
        },
      })
    } catch {
      return json(400, {error: 'Não foi possível processar a solicitação.'})
    }
  }
}
