import {useEffect, useMemo, useState} from 'react'
import {ArchiveBody} from './Archive.jsx'
import {BoardSettings} from './SidePanel.jsx'
import {MuralContext, useMural, useMuralContext} from './context.js'
import {MuralImages} from './images.js'
import {MuralStore} from './store.js'
import {bakeTextures} from './textures.js'
import './mural.css'

// Acervo dentro da Central. Sem assinatura de Realtime: lê ao abrir e depois de cada ação.
export default function CentralArchive({client, campaignId}) {
  const [parts, setParts] = useState(null)
  useEffect(() => {
    const store = new MuralStore(client, campaignId, {live: false}),
      images = new MuralImages(client)
    setParts({store, images})
    void store.open()
    return () => {
      store.close()
      images.close()
    }
  }, [client, campaignId])
  const context = useMemo(
    () => parts && {...parts, client, campaignId, detail: 1, ui: {selection: new Set()}, prefs: {}, seen: {}},
    [parts, client, campaignId]
  )
  if (!context) return null
  return (
    <MuralContext.Provider value={context}>
      <Central />
    </MuralContext.Provider>
  )
}
function Central() {
  const {store} = useMuralContext()
  const {status, error, notice} = useMural(s => ({status: s.status, error: s.error, notice: s.notice}))
  if (status !== 'ready')
    return (
      <div className="mural-central">
        <p role="status">{status === 'loading' ? 'Abrindo o acervo…' : error || 'Não foi possível abrir o acervo.'}</p>
        {status !== 'loading' && (
          <button className="mural-button" onClick={() => store.sync({full: true})}>
            Tentar de novo
          </button>
        )}
      </div>
    )
  return (
    <div className="mural-central" ref={bakeTextures}>
      <ArchiveBody />
      {notice && (
        <p className={`mural-toast is-${notice.tone}`} role="status">
          {notice.text}{' '}
          {notice.action && (
            <button className="mural-button" onClick={notice.action.run}>
              {notice.action.label}
            </button>
          )}
        </p>
      )}
      <details>
        <summary>Permissões do mural</summary>
        <BoardSettings />
      </details>
    </div>
  )
}
