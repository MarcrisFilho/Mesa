import {useEffect, useState} from 'react'

// Aviso local de rede: lê só os eventos do navegador, sem consultas nem polling.
// Cada tela já refaz o próprio carregamento quando o navegador volta a ficar online.
export default function ConnectionNotice() {
  const [state, setState] = useState(() => (globalThis.navigator?.onLine === false ? 'offline' : ''))
  useEffect(() => {
    const lost = () => setState('offline')
    const back = () => setState(previous => (previous === 'offline' ? 'restored' : previous))
    window.addEventListener('offline', lost)
    window.addEventListener('online', back)
    return () => {
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', back)
    }
  }, [])
  useEffect(() => {
    if (state !== 'restored') return undefined
    const timer = setTimeout(() => setState(''), 4000)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <div className="connection-notice" role="status">
      {state === 'offline' && (
        <p>Sem conexão. Mantenha a página aberta: o MESA volta a sincronizar quando a internet retornar.</p>
      )}
      {state === 'restored' && <p className="is-restored">Conexão restabelecida.</p>}
    </div>
  )
}
