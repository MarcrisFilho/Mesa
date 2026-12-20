import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import MuralApp from '../../mural/MuralApp.jsx'
import {cameraKey, loadCamera, saveCamera} from '../../mural/prefs.js'
import {useDemo} from '../context.js'

// O mural real, com a pessoa sempre no papel de jogador.
export default function MuralModule() {
  const {client, perform, case: state, role} = useDemo()
  const {user: id, campaign} = state.ids
  const user = useMemo(() => ({id}), [id])
  useEffect(() => {
    void perform('signal', {type: 'mural.opened'})
  }, [perform])
  useEffect(() => {
    if (role !== 'child') return
    document.documentElement.classList.add('is-mural')
    return () => document.documentElement.classList.remove('is-mural')
  }, [role])
  // A moldura da demo estreita o mural. Na primeira visita, a câmera já enquadra os papéis fora da
  // barra de ferramentas e o painel lateral começa recolhido se faltar largura.
  const frame = useRef(null)
  const [framed, setFramed] = useState(false)
  useLayoutEffect(() => {
    const {width, height} = frame.current.getBoundingClientRect()
    const key = cameraKey(id, campaign)
    if (!loadCamera(key)) saveCamera(key, firstView(width, height))
    setFramed(true)
    if (width > 1180 || window.innerWidth <= 1180) return
    let tries = 0
    const timer = setInterval(() => {
      const toggle = frame.current?.querySelector('.mural-top [aria-label="Recolher painel"]')
      toggle?.click()
      if (toggle || ++tries > 40) clearInterval(timer)
    }, 50)
    return () => clearInterval(timer)
  }, [id, campaign])
  return (
    <div className="demo-mural" ref={frame}>
      {framed && <MuralApp client={client} user={user} campaignId={campaign} />}
    </div>
  )
}

// Os dois papéis ocupam de -330 a 530 na horizontal e de -90 a 286 na vertical.
function firstView(width, height) {
  const rail = width > 700 ? 90 : 0,
    free = width - rail,
    tall = height - 56
  const zoom = Math.max(0.2, Math.min(1.1, (free - 60) / 860, (tall - 150) / 376))
  return {x: rail + (free - 860 * zoom) / 2 + 330 * zoom, y: (tall - 60 - 376 * zoom) / 2 + 90 * zoom, zoom}
}
