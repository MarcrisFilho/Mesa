import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {supabase} from '../../lib/supabase'
import {errorMessage} from '../../lib/utils'
import {entitySecretFields, entitySecretQuery} from '../../lib/mesa-queries'
import {result} from './result.js'

export default function EntitySecret({scope, campaignId, entityId}) {
  const [requested, setRequested] = useState(false)
  return (
    <details
      className="center-entity-secret"
      onToggle={event => {
        if (event.currentTarget.open) setRequested(true)
      }}
    >
      <summary>Segredo do mestre</summary>
      {requested && <EntitySecretLoader scope={scope} campaignId={campaignId} entityId={entityId} />}
    </details>
  )
}

function EntitySecretLoader({scope, campaignId, entityId}) {
  const query = useQuery({...entitySecretQuery(supabase, scope, campaignId, entityId), refetchOnReconnect: false})
  if (!query.isFetchedAfterMount) return <small role="status">Carregando segredo…</small>
  if (query.isError) return <small role="alert">{errorMessage(query.error)}</small>
  if (!query.isSuccess) return null
  return <EntitySecretEditor entityId={entityId} initial={query.data} />
}

function EntitySecretEditor({entityId, initial}) {
  const [row, setRow] = useState(initial),
    [notes, setNotes] = useState(initial?.notes ?? ''),
    [busy, setBusy] = useState(false)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  async function save() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = row
        ? await result(
            supabase
              .from('entity_secrets')
              .update({notes})
              .eq('id', row.id)
              .eq('revision', row.revision)
              .select(entitySecretFields)
              .maybeSingle()
          )
        : await result(
            supabase
              .from('entity_secrets')
              .insert({campaign_character_id: entityId, notes})
              .select(entitySecretFields)
              .single()
          )
      if (!saved) throw new Error('Segredo alterado em outra sessão. Recarregue antes de salvar.')
      setRow(saved)
      setNotice('Segredo confirmado pelo banco.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <textarea
        className="form-control"
        rows={3}
        maxLength={20000}
        value={notes}
        onChange={e => setNotes(e.target.value)}
        aria-label="Informação privada da entidade"
      />
      <button className="btn btn-outline" disabled={busy || Boolean(error)} onClick={save}>
        Salvar segredo
      </button>
      {error && <small role="alert">{error}</small>}
      {notice && <small role="status">{notice}</small>}
    </>
  )
}
