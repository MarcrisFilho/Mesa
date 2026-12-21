export const officialAccounts = [
  {username: 'mestre.marcris', display_name: 'Mestre Marcris', role: 'admin'},
  {username: 'mestre.carlos', display_name: 'Mestre Carlos', role: 'master'},
  {username: 'jogador.marcris', display_name: 'Jogador Marcris', role: 'player'},
  {username: 'jogador.carlos', display_name: 'Jogador Carlos', role: 'player'},
  {username: 'jogador.joao', display_name: 'Jogador João', role: 'player'},
  {username: 'jogador.scalabrine', display_name: 'Jogador Scalabrine', role: 'player'},
  {username: 'jogador.matheus', display_name: 'Jogador Matheus', role: 'player'},
  // Contas operadas pelo Claude para testes no site (pedido do proprietário em 08/12/2026).
  {username: 'mestre.claude', display_name: 'Mestre Claude', role: 'master'},
  {username: 'jogador.claude', display_name: 'Jogador Claude', role: 'player'},
]
export function normalizeUsername(value) {
  return typeof value === 'string'
    ? value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '.')
    : ''
}
export function validPassword(value) {
  return typeof value === 'string' && value.length >= 12 && new TextEncoder().encode(value).length <= 72
}
export function accountMode(account) {
  return ['master', 'admin'].includes(account?.role) ? 'mestre' : 'jogador'
}
export function safeNext(next, fallback) {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback
  try {
    const url = new URL(next, 'https://mesa.invalid')
    return url.origin === 'https://mesa.invalid' &&
      !['/', '/auth', '/trocar-senha', '/redefinir-senha'].includes(url.pathname)
      ? url.pathname + url.search
      : fallback
  } catch {
    return fallback
  }
}
