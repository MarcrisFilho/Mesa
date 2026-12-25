// Pedido de rolagem com prazo e motivo. Sem resposta dentro do prazo o resultado é incerto, nunca "falhou":
// quem chama repete o mesmo `command_id`, e o servidor devolve o que já gravou.
export const ROLL_TIMEOUT = 12_000

export function createRollTransport(client, {timeout = ROLL_TIMEOUT} = {}) {
  // Servidor anterior à bandeja: recusa o campo da prévia antes de qualquer sorteio.
  let plain = false
  async function invoke(body) {
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('O servidor está demorando para responder.')), timeout)
    })
    try {
      const {data, error, response} = await Promise.race([client.functions.invoke('dice-roll', {body}), late])
      if (error) {
        const answer = response ?? error.context
        const payload = await answer?.json?.().catch(() => null)
        const failure = new Error(payload?.error ?? 'Sem conexão com o servidor.')
        throw Object.assign(failure, {status: answer?.status, code: payload?.code, groups: payload?.groups})
      }
      if (!data?.result) throw new Error('Resultado não confirmado.')
      return data
    } finally {
      clearTimeout(timer)
    }
  }
  return async function send(body) {
    const {expected_dice, ...rest} = body
    if (plain || expected_dice === undefined) return invoke(rest)
    try {
      return await invoke(body)
    } catch (cause) {
      if (cause.status !== 400 || cause.message !== 'Pedido inválido.') throw cause
      plain = true
      return invoke(rest)
    }
  }
}
