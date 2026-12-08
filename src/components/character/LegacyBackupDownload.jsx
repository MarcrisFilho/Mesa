import {useEffect, useState} from 'react'
import {supabase} from '../../lib/supabase'

export default function LegacyBackupDownload({linkId, characterId}) {
  const [backups, setBackups] = useState([]),
    [error, setError] = useState('')
  useEffect(() => {
    let active = true
    supabase
      .from('legacy_character_backups')
      .select('id,link_id,created_at')
      .eq(linkId ? 'link_id' : 'original_id', linkId ?? characterId)
      .order('created_at', {ascending: false})
      .then(({data, error: loadError}) => {
        if (!active) return
        if (loadError) setError(loadError.message)
        else setBackups(data ?? [])
      })
      .catch(cause => {
        if (active) setError(cause.message)
      })
    return () => {
      active = false
    }
  }, [linkId, characterId])
  async function download(backup) {
    try {
      const {data, error: loadError} = await supabase
        .from('legacy_character_backups')
        .select('*')
        .eq('id', backup.id)
        .single()
      if (loadError) throw loadError
      const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'})
      const url = URL.createObjectURL(blob),
        anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `mesa-backup-ficha-${backup.link_id}.json`
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(cause.message)
    }
  }
  if (!backups.length && !error) return null
  return (
    <div className="notice" role="status">
      {backups.map(backup => (
        <div key={backup.id}>
          Cópia anterior preservada em {new Date(backup.created_at).toLocaleString('pt-BR')}.{' '}
          <button type="button" className="btn btn-outline" onClick={() => void download(backup)}>
            Baixar backup
          </button>
        </div>
      ))}
      {error && <span>Backup indisponível: {error}</span>}
    </div>
  )
}
