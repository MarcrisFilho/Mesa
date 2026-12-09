import {useEffect, useRef, useState} from 'react'
import {NotebookPen} from 'lucide-react'
import {errorMessage} from '../../lib/utils'

const LIMIT = 20000
const SAVE_DELAY = 1200
const missingTable = error => error?.code === '42P01' || error?.code === 'PGRST205'

/**
 * Anotações gerais do mestre sobre a cena. Carregam só quando o painel abre e
 * salvam pouco depois de parar de digitar (não a cada letra).
 */
export default function SceneNotes({client, sceneId, sceneName}) {
  const [body, setBody] = useState(''),
    [status, setStatus] = useState('loading'),
    [issue, setIssue] = useState('')
  const saved = useRef(''),
    timer = useRef(0),
    latest = useRef({sceneId, body: ''}),
    alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  async function persist(targetScene, text) {
    if (text === saved.current) {
      setStatus('saved')
      return
    }
    setStatus('saving')
    const {error} = await client
      .from('tabletop_scene_notes')
      .upsert({scene_id: targetScene, body: text}, {onConflict: 'scene_id'})
    if (!alive.current || latest.current.sceneId !== targetScene) return
    if (error) {
      setStatus('error')
      setIssue(missingTable(error) ? 'As anotações ainda não estão ativas no banco.' : errorMessage(error))
      return
    }
    saved.current = text
    setIssue('')
    setStatus(latest.current.body === text ? 'saved' : 'dirty')
  }

  useEffect(() => {
    let current = true
    clearTimeout(timer.current)
    latest.current = {sceneId, body: ''}
    setBody('')
    setIssue('')
    setStatus('loading')
    saved.current = ''
    client
      .from('tabletop_scene_notes')
      .select('body')
      .eq('scene_id', sceneId)
      .maybeSingle()
      .then(({data, error}) => {
        if (!current) return
        if (error) {
          setStatus(missingTable(error) ? 'unavailable' : 'error')
          setIssue(missingTable(error) ? 'As anotações ainda não estão ativas no banco.' : errorMessage(error))
          return
        }
        const text = data?.body ?? ''
        saved.current = text
        latest.current = {sceneId, body: text}
        setBody(text)
        setStatus('saved')
      })
    return () => {
      current = false
      const pending = latest.current
      clearTimeout(timer.current)
      if (pending.sceneId === sceneId && pending.body !== saved.current)
        void client
          .from('tabletop_scene_notes')
          .upsert({scene_id: sceneId, body: pending.body}, {onConflict: 'scene_id'})
          .then(() => {})
    }
  }, [client, sceneId])

  const change = value => {
    const text = value.slice(0, LIMIT)
    setBody(text)
    latest.current = {sceneId, body: text}
    setStatus('dirty')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void persist(sceneId, text), SAVE_DELAY)
  }
  const label = {
    loading: 'Carregando…',
    saving: 'Salvando…',
    saved: 'Salvo',
    dirty: 'Digitando…',
    error: 'Não salvou',
    unavailable: 'Indisponível',
  }[status]

  return (
    <section className="tt-scene-notes" aria-label="Anotações do mestre">
      <div className="tt-scene-notes-head">
        <h3>
          <NotebookPen size={15} aria-hidden="true" /> Anotações do mestre
        </h3>
        <span className={'tt-scene-notes-status is-' + status} aria-live="polite">
          {label}
        </span>
      </div>
      <p className="tt-scene-notes-hint">Só você vê. Ex.: NPCs da sala, segredos, o que acontece se…</p>
      <textarea
        value={body}
        maxLength={LIMIT}
        disabled={status === 'loading' || status === 'unavailable'}
        aria-label={'Anotações do mestre sobre ' + (sceneName || 'a cena')}
        placeholder="Escreva aqui o que precisa lembrar sobre este mapa."
        onChange={event => change(event.target.value)}
        onBlur={() => {
          if (latest.current.body !== saved.current) {
            clearTimeout(timer.current)
            void persist(sceneId, latest.current.body)
          }
        }}
      />
      <div className="tt-scene-notes-foot">
        {issue ? (
          <span role="alert">{issue}</span>
        ) : (
          <span>
            {body.length.toLocaleString('pt-BR')} / {LIMIT.toLocaleString('pt-BR')}
          </span>
        )}
      </div>
    </section>
  )
}
