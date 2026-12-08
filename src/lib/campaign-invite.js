const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function inviteCodeFromLink(value, origin) {
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.origin !== origin || url.username || url.password || url.search || url.hash) return null
  const match = /^\/convite\/([^/]+)\/?$/.exec(url.pathname)
  return match && UUID.test(match[1]) ? match[1] : null
}
