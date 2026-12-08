import {useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {Link, useNavigate} from 'react-router-dom'
import {UserRound} from 'lucide-react'
import CharacterCreator from '../character/CharacterCreator'
import PrivateImage from '../PrivateImage'
import {usePrivateAssets} from '../usePrivateAssets.js'
import {useAuth} from '../../context/AuthContext'
import {supabase} from '../../lib/supabase'
import {personalCharacterOptionsQuery} from '../../lib/mesa-queries.js'

const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}
const portraitId = row => row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id

export default function FullNpcPanel({campaignId, scope, rows, onChanged}) {
  const {user} = useAuth(),
    navigate = useNavigate()
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [requested, setRequested] = useState(false)
  const copyCommand = useRef(null)
  const portraits = usePrivateAssets(supabase, user.id, rows.map(portraitId))
  const options = useQuery({
    ...personalCharacterOptionsQuery(supabase, scope, campaignId, user.id),
    enabled: requested,
    refetchOnReconnect: false,
  })
  const personal = options.data ?? []
  async function addExisting() {
    const source = personal.find(row => row.id === selected)
    if (!source) return
    setBusy(true)
    setError('')
    try {
      if (copyCommand.current?.source !== selected) copyCommand.current = {source: selected, id: crypto.randomUUID()}
      await result(
        supabase.rpc('copy_personal_character_as_npc', {
          p_campaign_id: campaignId,
          p_character_id: selected,
          p_command_id: copyCommand.current.id,
        })
      )
      await onChanged()
      copyCommand.current = null
      setSelected('')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }
  async function create(ready, {verifyOnly = false} = {}) {
    const requestId = ready.sheet_data?.modules?.creation_v1?.request_id
    if (!requestId) throw new Error('Identificador da criação ausente.')
    const existing = await result(
      supabase
        .from('campaign_characters')
        .select('id')
        .eq('campaign_id', campaignId)
        .eq('kind', 'npc')
        .contains('sheet_data', {modules: {creation_v1: {request_id: requestId}}})
        .maybeSingle()
    )
    if (existing) {
      navigate(`/campanhas/${campaignId}/fichas/${existing.id}`)
      return
    }
    if (verifyOnly)
      throw new Error('Não foi possível confirmar a criação anterior. Recarregue antes de tentar novamente.')
    const created = await result(
      supabase
        .from('campaign_characters')
        .insert({
          campaign_id: campaignId,
          kind: 'npc',
          name: ready.name,
          notes: ready.concept ?? '',
          sheet_data: ready.sheet_data,
        })
        .select('id')
        .single()
    )
    await onChanged()
    navigate(`/campanhas/${campaignId}/fichas/${created.id}`)
  }
  async function remove(row) {
    if (!window.confirm(`Remover “${row.name}” desta campanha? A ficha pessoal original, se existir, será mantida.`))
      return
    setBusy(true)
    setError('')
    try {
      await result(supabase.from('campaign_characters').delete().eq('id', row.id).eq('campaign_id', campaignId))
      await onChanged()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel-section">
      <div className="section-toolbar">
        <h2>NPCs com ficha</h2>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => {
            setRequested(true)
            setOpen(value => !value)
          }}
        >
          {open ? 'Fechar criação' : 'Criar NPC com ficha'}
        </button>
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {open && (
        <div className="center-form">
          <p>
            A ficha da campanha mantém seu próprio progresso e usa o retrato e os tokens já cadastrados na ficha
            pessoal.
          </p>
          {options.isError && (
            <p className="notice notice-error" role="alert">
              {options.error.message}
            </p>
          )}
          <label>
            Ficha pessoal existente
            <select
              className="form-select"
              disabled={options.isPending}
              value={selected}
              onChange={event => {
                setSelected(event.target.value)
                copyCommand.current = null
              }}
            >
              <option value="">{options.isPending ? 'Carregando fichas…' : 'Selecione uma ficha sua'}</option>
              {personal.map(row => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!selected || busy || options.isPending || options.isError}
            onClick={addExisting}
          >
            Atribuir ficha existente
          </button>
          <CharacterCreator player="NPC" onCreate={create} onCancel={() => setOpen(false)} />
        </div>
      )}
      {rows.length ? (
        <div className="entity-list">
          {rows.map(row => (
            <div className="entity-row" key={row.id}>
              <span className="narrative-npc-thumb">
                <PrivateImage
                  asset={portraits[portraitId(row)]}
                  compact
                  mediaScope={'campaign:' + campaignId + ':npc:' + row.id}
                  variant="portrait"
                  loading="lazy"
                  alt=""
                  fallback={<UserRound aria-hidden="true" />}
                />
              </span>
              <div className="entity-info">
                <strong>{row.name}</strong>
                <div className="entity-sub">NPC com ficha completa · instância da campanha</div>
              </div>
              <Link className="btn btn-outline" to={`/campanhas/${campaignId}/fichas/${row.id}`}>
                Abrir ficha
              </Link>
              <button className="btn btn-danger-outline" type="button" disabled={busy} onClick={() => remove(row)}>
                Remover
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="panel-placeholder">Nenhum NPC com ficha.</p>
      )}
    </section>
  )
}
