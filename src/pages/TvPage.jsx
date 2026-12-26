import {useCallback, useEffect, useRef, useState} from 'react'
import {Maximize} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {createPresentationFeed, createTvLink} from '../lib/presentation.js'
import PublicScreen, {Waiting} from '../components/presentation/PublicScreen.jsx'

const WAITING = {
  loading: '',
  online: 'A sessão ainda não começou.',
  offline: 'Sem conexão com a mesa. A tela volta sozinha.',
  denied: 'Esta tela só abre na conta do mestre da campanha.',
}

/**
 * Tela dos jogadores, aberta na TV. Fica fora do Tabletop e dos serviços da ficha: a única leitura dela
 * é a projeção pública. Navegar, preparar cena ou abrir ficha em outra janela não mexe aqui.
 */
export default function TvPage({campaignId}) {
  const {user, account, loading} = useAuth()
  const allowed = Boolean(user && account?.active && !account.must_change_password)
  useEffect(() => {
    const title = document.title
    document.title = 'MESA: tela dos jogadores'
    return () => {
      document.title = title
    }
  }, [])
  return (
    <Page>
      {allowed ? (
        <Live key={campaignId + user.id} campaignId={campaignId} userId={user.id} />
      ) : (
        <div className="tv-screen">
          <Waiting>
            {loading ? '' : 'Entre no MESA com a conta do mestre neste navegador e abra a tela de novo.'}
          </Waiting>
        </div>
      )}
    </Page>
  )
}

function Live({campaignId, userId}) {
  const [state, setState] = useState({status: 'loading', view: null})
  const link = useRef(null),
    last = useRef(null)
  useEffect(() => {
    const feed = createPresentationFeed({client: supabase, campaignId, onChange: setState})
    return () => feed.close()
  }, [campaignId])
  const session = state.view?.active ? state.view.session : ''
  const report = useCallback(() => {
    if (last.current !== null)
      link.current?.seen({revision: last.current, width: window.innerWidth, height: window.innerHeight})
  }, [])
  useEffect(() => {
    if (!session) return
    link.current = createTvLink({client: supabase, session})
    report()
    window.addEventListener('resize', report)
    return () => {
      window.removeEventListener('resize', report)
      link.current.close()
      link.current = null
      last.current = null
    }
  }, [session, report])
  const shown = useCallback(
    revision => {
      last.current = revision
      report()
    },
    [report]
  )
  const waiting = state.view?.active ? 'A sessão vai começar.' : WAITING[state.status]
  return (
    <>
      <PublicScreen view={state.view} campaignId={campaignId} userId={userId} waiting={waiting} onShown={shown} />
      {state.status === 'offline' && state.view?.active && <i className="tv-offline" aria-label="Sem conexão" />}
    </>
  )
}

function Page({children}) {
  const root = useRef(null),
    timer = useRef(0)
  const [quiet, setQuiet] = useState(false),
    [full, setFull] = useState(false)
  const wake = useCallback(() => {
    setQuiet(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setQuiet(true), 4000)
  }, [])
  useEffect(() => {
    wake()
    const change = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', change)
    return () => {
      clearTimeout(timer.current)
      document.removeEventListener('fullscreenchange', change)
    }
  }, [wake])
  // A TV não apaga no meio da cena. Sem suporte, vale a configuração do aparelho.
  useEffect(() => {
    let lock = null,
      over = false
    const hold = async () => {
      if (over || document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock?.request('screen')
        if (over) void lock?.release()
      } catch {
        /* Bateria fraca ou navegador antigo. */
      }
    }
    void hold()
    document.addEventListener('visibilitychange', hold)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', hold)
      void lock?.release()
    }
  }, [])
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void root.current.requestFullscreen?.({navigationUI: 'hide'}).catch(() => {})
  }
  return (
    <main
      className={'tv-page' + (quiet ? ' is-quiet' : '')}
      ref={root}
      onPointerMove={wake}
      onPointerDown={wake}
      onDoubleClick={toggle}
      onContextMenu={event => event.preventDefault()}
    >
      {children}
      {!full && (
        <div className="tv-tools">
          <button type="button" onClick={toggle} onDoubleClick={event => event.stopPropagation()}>
            <Maximize size={20} aria-hidden="true" /> Tela cheia
          </button>
        </div>
      )}
    </main>
  )
}
