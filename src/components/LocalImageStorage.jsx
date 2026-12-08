import {useEffect, useState, useSyncExternalStore} from 'react'
import {
  clearPrivateImageDisk,
  expandedPrivateImagesEnabled,
  persistentImagesEnabled,
  privateImageDiskStats,
  setImagePersistenceEnabled,
  subscribeImageDisk,
  subscribeImagePersistence,
} from '../lib/private-image-cache'

const formatBytes = value =>
  new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 2}).format(value / 1_000_000) + ' MB'
const categories = {
  maps: 'Mapas',
  portraits: 'Retratos',
  tokens: 'Tokens',
  covers: 'Capas',
  equipment: 'Equipamentos',
  npcs: 'NPCs',
  creatures: 'Criaturas e NPCs privados',
}

export default function LocalImageStorage({userId}) {
  const enabled = useSyncExternalStore(subscribeImagePersistence, persistentImagesEnabled)
  const [open, setOpen] = useState(false),
    [snapshot, setSnapshot] = useState(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('')
  const stats = snapshot?.userId === userId ? snapshot.result : null
  useEffect(() => {
    if (!open) return
    let sequence = 0
    const refresh = () => {
      const request = ++sequence
      void privateImageDiskStats(userId).then(result => {
        if (request === sequence) setSnapshot({userId, result})
      })
    }
    const unsubscribe = subscribeImageDisk(refresh)
    refresh()
    return () => {
      sequence++
      unsubscribe()
    }
  }, [userId, open, enabled])
  async function clear() {
    setBusy(true)
    setMessage('')
    const cleared = await clearPrivateImageDisk(userId)
    setMessage(cleared ? 'Cache persistente limpo.' : 'Não foi possível acessar o armazenamento local.')
    setBusy(false)
  }
  return (
    <details
      className="account-local-storage"
      onToggle={event => {
        setOpen(event.currentTarget.open)
        setMessage('')
      }}
    >
      <summary>Armazenamento local</summary>
      {open && (
        <div className="account-storage-controls">
          <small>
            {!stats
              ? 'Consultando cache…'
              : stats.available
                ? `${formatBytes(stats.bytes)} de ${formatBytes(stats.maxBytes)} · ${stats.objects} ${stats.objects === 1 ? 'imagem' : 'imagens'}`
                : 'Armazenamento local indisponível.'}
          </small>
          {stats?.available &&
            expandedPrivateImagesEnabled() &&
            Object.entries(stats.categories ?? {}).map(([category, value]) => (
              <small key={category}>
                {categories[category] ?? 'Outras imagens'} · {value.objects} · {formatBytes(value.bytes)}
              </small>
            ))}
          <label>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!stats?.flag}
              onChange={event => setImagePersistenceEnabled(event.target.checked)}
            />{' '}
            Cache persistente neste dispositivo
          </label>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!stats?.available || busy}
            onClick={() => void clear()}
          >
            Limpar cache local
          </button>
          {message && <small role="status">{message}</small>}
        </div>
      )}
    </details>
  )
}
