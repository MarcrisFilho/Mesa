// Conversa entre a página da demo e a janela do mural. Só aceita mensagem da mesma origem, da
// janela certa e com o id desta sessão.
const NAME = 'mesa-demo-mural-'
const BEAT = 1500
const envelope = (session, message) => ({mesaDemo: 1, session, ...message})
const trusted = (event, host, session) =>
  event.origin === host.location.origin && event.data?.mesaDemo === 1 && event.data.session === session

export const muralAddress = '/demo/mural'

export function connectHost(session) {
  const host = session.window
  let child = null,
    timer = null
  const id = () => session.state.session
  const alive = () => Boolean(child && !child.closed)
  const post = message => {
    if (!alive()) return false
    child.postMessage(envelope(id(), message), host.location.origin)
    return true
  }
  const watch = () => {
    clearInterval(timer)
    timer = setInterval(() => {
      if (alive()) return
      clearInterval(timer)
      child = null
      session.setChild({open: false, blocked: false})
    }, 700)
  }
  // Depois de recarregar a página, a janela do mural se apresenta de novo. Ela é reconhecida
  // por ter sido aberta por esta janela.
  const openedHere = source => {
    try {
      return source?.opener === host && source.name === NAME + id()
    } catch {
      return false
    }
  }
  const receive = event => {
    if (!trusted(event, host, id())) return
    if (event.source !== child) {
      if (event.data.type !== 'hello' || !openedHere(event.source)) return
      child = event.source
      watch()
    }
    const message = event.data
    if (message.type === 'hello') {
      session.setChild({open: true, blocked: false})
      if (message.rev > session.state.rev && message.state) session.accept(message.state)
      // Quem manda o próprio estado está sem ligação e espera esta resposta para religar.
      if (message.rev !== session.state.rev || message.first || message.state)
        post({type: 'state', state: session.state, events: []})
    } else if (message.type === 'do') {
      let reply
      try {
        reply = {result: session.apply(message.name, message.args)}
      } catch (error) {
        reply = {error: {message: error.message, code: error.code}}
      }
      post({type: 'done', id: message.id, ...reply})
    } else if (message.type === 'bye') {
      // Recarregar também passa por aqui. Se for isso, o próximo aviso religa.
      session.setChild({open: false, blocked: false})
    } else if (message.type === 'front') host.focus()
  }
  host.addEventListener('message', receive)
  return {
    send: post,
    // Chame direto do clique.
    open() {
      if (alive()) {
        child.focus()
        session.setChild({open: true, blocked: false})
        return 'focused'
      }
      const screen = host.screen ?? {}
      const width = Math.min(1440, Math.round((screen.availWidth || 1280) * 0.86)),
        height = Math.min(920, Math.round((screen.availHeight || 800) * 0.88))
      const left = Math.round((screen.availLeft ?? 0) + ((screen.availWidth || width) - width) / 2),
        top = Math.round((screen.availTop ?? 0) + ((screen.availHeight || height) - height) / 2)
      let opened = null
      try {
        opened = host.open(
          muralAddress,
          NAME + id(),
          `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=no`
        )
      } catch {
        /* Tratado como bloqueio. */
      }
      if (!opened || opened.closed) {
        session.setChild({open: false, blocked: true})
        return 'blocked'
      }
      child = opened
      watch()
      return 'opened'
    },
    focus() {
      if (alive()) child.focus()
    },
    // Fecha só a janela que a demo abriu.
    dismiss() {
      if (alive()) {
        post({type: 'close'})
        child.close()
      }
      child = null
      clearInterval(timer)
      session.setChild({open: false, blocked: false})
    },
    close() {
      clearInterval(timer)
      host.removeEventListener('message', receive)
    },
  }
}

export function connectChild(session) {
  const host = session.window
  let opener
  try {
    if (!host.name.startsWith(NAME) || !host.opener || host.opener.closed) return null
    if (host.opener.location.origin !== host.location.origin) return null
    opener = host.opener
  } catch {
    return null
  }
  const id = host.name.slice(NAME.length)
  const post = message => {
    if (opener.closed) return false
    opener.postMessage(envelope(id, message), host.location.origin)
    return true
  }
  const hello = first =>
    post({type: 'hello', first, rev: session.state.rev, ...(!session.linked && {state: session.state})})
  const receive = event => {
    if (event.source !== opener || !trusted(event, host, id)) return
    const message = event.data
    if (message.type === 'state') {
      session.linked = true
      if (message.state.rev >= session.state.rev || message.state.session !== session.state.session)
        session.accept(message.state, message.events)
      else session.changed()
    } else if (message.type === 'done') session.waiting.get(message.id)?.(message)
    else if (message.type === 'close') host.close()
  }
  host.addEventListener('message', receive)
  const bye = () => post({type: 'bye'})
  host.addEventListener('pagehide', bye)
  const timer = setInterval(() => hello(false), BEAT)
  queueMicrotask(() => hello(true))
  return {
    send: post,
    front() {
      post({type: 'front'})
      host.close()
    },
    close() {
      clearInterval(timer)
      host.removeEventListener('message', receive)
      host.removeEventListener('pagehide', bye)
    },
  }
}
