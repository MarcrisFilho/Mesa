import {useRef, useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useNavigate} from 'react-router-dom'
import {ScrollText} from 'lucide-react'
import CharacterCreator from '../character/CharacterCreator'
import {useAuth} from '../../context/AuthContext'
import {supabase} from '../../lib/supabase'
import {personalCharacterOptionsQuery} from '../../lib/mesa-queries.js'

const result = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}

// Criação de NPC com ficha: o mesmo criador de personagem dos jogadores, ou a
// cópia de uma ficha pessoal do mestre. Ocupa a largura toda da aba.
export function FullNpcCreator({campaignId, scope, onChanged, onClose}) {
  const {user} = useAuth(),
    navigate = useNavigate()
  const [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [requested, setRequested] = useState(false)
  const copyCommand = useRef(null)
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
      onClose()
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
  return (
    <section className="cast-creator" aria-label="Criar NPC com ficha">
      <details
        className="cast-existing"
        onToggle={event => {
          if (event.currentTarget.open) setRequested(true)
        }}
      >
        <summary>
          <ScrollText size={15} aria-hidden="true" /> Já tem a ficha pronta? Use uma ficha pessoal sua
        </summary>
        <div className="cast-existing-body">
          <p>A cópia da campanha mantém o próprio progresso e usa o retrato e os tokens da ficha pessoal.</p>
          {options.isError && (
            <p className="notice notice-error" role="alert">
              {options.error.message}
            </p>
          )}
          <div className="cast-existing-row">
            <select
              className="form-select"
              aria-label="Ficha pessoal existente"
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
            <button
              type="button"
              className="btn btn-outline"
              disabled={!selected || busy || options.isPending || options.isError}
              onClick={addExisting}
            >
              {busy ? 'Copiando…' : 'Usar esta ficha'}
            </button>
          </div>
        </div>
      </details>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      <CharacterCreator player="NPC" onCreate={create} onCancel={onClose} />
    </section>
  )
}

export async function removeFullNpc(campaignId, row) {
  await result(supabase.from('campaign_characters').delete().eq('id', row.id).eq('campaign_id', campaignId))
}
