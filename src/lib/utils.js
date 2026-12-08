export const shortDate = iso =>
  iso ? new Intl.DateTimeFormat('pt-BR', {dateStyle: 'medium'}).format(new Date(iso)) : '—'
export function errorMessage(error) {
  if (!error) return ''
  const message = error.message || String(error)
  if (/Invalid login credentials/i.test(message)) return 'E-mail ou senha incorretos.'
  if (/Email not confirmed/i.test(message)) return 'Confirme seu e-mail antes de entrar.'
  if (/User already registered/i.test(message)) return 'Este e-mail já possui uma conta.'
  if (/duplicate key/i.test(message)) return 'Este registro já existe.'
  if (/Convite inválido/i.test(message)) return message
  return message
}
export function inviteUrl(code) {
  return `${window.location.origin}/convite/${code}`
}
// JSON de fichas pode vir de clientes externos; nunca renderizar objetos como PV.
export function manualResource(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}
