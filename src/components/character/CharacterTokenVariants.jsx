import {useEffect, useRef, useState} from 'react'
import './character-token-variants.css'
import ImageUploadEditor from '../ImageUploadEditor.jsx'
import useCharacterTokenCatalogue from './useCharacterTokenCatalogue.js'
import {
  manageCharacterTokenVariant,
  setTabletopInstanceAppearance,
  uploadCharacterTokenVariant,
} from '../../lib/character-token-variants.js'

// Lista em texto do Painel do Mestre no Tabletop. Na ficha, os mesmos tokens aparecem como cards (TokenPanel).
export default function CharacterTokenVariants({
  client,
  user,
  link,
  appearanceKey,
  token,
  availability = true,
  onInstanceChange,
}) {
  const {rows, error: loadError, refresh} = useCharacterTokenCatalogue(client, user, link, null, true, token ?? null)
  const [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const operation = useRef(false)
  const priorAppearance = useRef(appearanceKey)
  useEffect(() => {
    if (priorAppearance.current === appearanceKey) return
    priorAppearance.current = appearanceKey
    refresh()
  }, [appearanceKey, refresh])

  async function run(task) {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setError('')
    try {
      await task()
      refresh()
    } catch (cause) {
      setError(cause.message || 'Não foi possível atualizar o token.')
      throw cause
    } finally {
      operation.current = false
      setBusy(false)
    }
  }
  const mutate = (row, action, value) =>
    void run(() => manageCharacterTokenVariant(client, row?.link_id ?? link, row, action, value)).catch(() => {})
  const active = rows?.find(row => row.active)
  const manual = rows?.some(row => row.manual)
  const changeAppearance = row =>
    void run(async () => {
      const changed = await setTabletopInstanceAppearance(client, token, row)
      onInstanceChange?.(changed)
    }).catch(() => {})
  if (!link) return null
  return (
    <section className="character-token-variants" aria-label="Gerenciamento de tokens">
      <div className="tt-master-active-token">
        <span>{manual ? 'Modo manual' : 'Modo automático'}</span>
        <strong>{active?.name ?? (rows ? 'Sem aparência cadastrada' : 'Consultando…')}</strong>
        {manual && token && (
          <button className="btn btn-outline" type="button" disabled={busy} onClick={() => changeAppearance(null)}>
            Restaurar automático
          </button>
        )}
      </div>
      {(error || loadError) && (
        <p role="alert" className="notice notice-error">
          {error || loadError}
        </p>
      )}
      {!rows ? (
        <p role="status">Carregando tokens…</p>
      ) : rows.length === 0 ? (
        <p className="hint">Nenhum token adicional disponível.</p>
      ) : (
        <ul className="character-token-text-list">
          {rows.map((row, index) => (
            <li key={row.id ?? row.legacy_key ?? `${row.kind}-${index}`}>
              <div className="character-token-row">
                <span>
                  <strong>{row.name}</strong>
                  {row.active && <small>Ativo</small>}
                </span>
                {availability && (row.kind === 'variant' || row.legacy_key) && (
                  <label className="character-token-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={`Disponibilidade de ${row.name}`}
                      checked={row.available}
                      disabled={busy}
                      onChange={event => mutate(row, 'availability', event.target.checked)}
                    />
                    {row.available ? 'Disponível' : 'Secreto'}
                  </label>
                )}
                {token && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    aria-label={'Usar ' + row.name}
                    disabled={busy || (manual && row.active)}
                    onClick={() => changeAppearance(row)}
                  >
                    Selecionar
                  </button>
                )}
                {!token && availability && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy || row.active || Boolean(row.legacy_key && !row.available)}
                    onClick={() => mutate(row, 'select')}
                  >
                    Usar na campanha
                  </button>
                )}
              </div>
              {row.kind === 'variant' && row.editable && (
                <div className="btn-row">
                  <details>
                    <summary>Editar</summary>
                    <label>
                      Nome{' '}
                      <input
                        maxLength={80}
                        defaultValue={row.name}
                        key={row.name}
                        onBlur={event => {
                          const value = event.target.value.trim()
                          if (value && value !== row.name) mutate(row, 'rename', value)
                          else event.target.value = row.name
                        }}
                      />
                    </label>
                    <div className="btn-row">
                      <ImageUploadEditor
                        profile="token"
                        label="Trocar imagem"
                        disabled={busy}
                        onConfirm={prepared =>
                          run(() => uploadCharacterTokenVariant(client, row.link_id, row, prepared, row.name))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Excluir o token “${row.name}”?`)) mutate(row, 'delete')
                        }}
                      >
                        Excluir
                      </button>
                    </div>
                  </details>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows && availability && (
        <div className="character-token-add">
          <label>
            Nome do novo token <input maxLength={80} value={name} onChange={event => setName(event.target.value)} />
          </label>
          <ImageUploadEditor
            profile="token"
            label="Adicionar token"
            disabled={busy || !name.trim()}
            onConfirm={prepared =>
              run(async () => {
                await uploadCharacterTokenVariant(client, link, null, prepared, name.trim())
                setName('')
              })
            }
          />
        </div>
      )}
    </section>
  )
}
