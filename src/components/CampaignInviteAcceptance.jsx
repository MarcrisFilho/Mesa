import {useCallback, useEffect, useState} from 'react'
import {ArrowRight, Shield} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {Spinner, Tag} from './UI'
import {supabase} from '../lib/supabase'
import {errorMessage} from '../lib/utils'
import CharacterCreator from './character/CharacterCreator'
import {persistCharacterCreation} from '../lib/character-repository'

export default function CampaignInviteAcceptance({code, onJoined, joinedCampaignIds = []}) {
  const {user, account} = useAuth()
  const [preview, setPreview] = useState(null)
  const [characters, setCharacters] = useState([])
  const [characterId, setCharacterId] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setPreview(null)
    setCharacters([])
    try {
      const p = await supabase.rpc('preview_campaign_invite', {p_code: code})
      // Link digitado errado: o banco recusa o formato do código antes de procurar o convite.
      if (p.error?.code === '22P02') throw new Error('Convite inválido. Confira o link com o mestre.')
      if (p.error) throw p.error
      if (!p.data?.length) throw new Error('Convite inválido, expirado ou esgotado.')
      setPreview(p.data[0])
      if (user) {
        const c = await supabase
          .from('characters')
          .select('id, name, ruleset')
          .eq('owner_id', user.id)
          .order('created_at', {ascending: false})
        if (c.error) throw c.error
        const compatible = (c.data ?? []).filter(
          character => p.data[0].rule_pack === 'base_survival' || character.ruleset === 'base'
        )
        setCharacters(compatible)
        setCharacterId(previous => (compatible.some(x => x.id === previous) ? previous : compatible[0]?.id || ''))
      }
    } catch (e) {
      setPreview(null)
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [code, user])
  useEffect(() => {
    load()
  }, [load])

  async function createCharacter(draft, {verifyOnly = false} = {}) {
    const id = await persistCharacterCreation(supabase, user.id, draft, {verifyOnly})
    await load()
    setCharacterId(id)
    setCreating(false)
  }
  async function join() {
    if (!characterId || busy || joinedCampaignIds.includes(preview?.campaign_id)) return
    setBusy(true)
    setError('')
    try {
      const {data, error: joinError} = await supabase.rpc('join_campaign_by_code', {
        p_code: code,
        p_character_id: characterId,
      })
      if (joinError) setError(errorMessage(joinError))
      else onJoined(data)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  if (loading) return <Spinner text="Validando convite..." />
  if (!preview)
    return (
      <div className="notice notice-error" role="alert">
        {error}
      </div>
    )
  const alreadyJoined = joinedCampaignIds.includes(preview.campaign_id)
  return (
    <div className="invite-card">
      <div className="eyebrow">VOCÊ FOI CONVIDADO PARA</div>
      <h2>{preview.name}</h2>
      <p>{preview.description || 'O mestre ainda não divulgou a sinopse.'}</p>
      <Tag accent>
        {preview.rule_pack === 'base_survival' ? 'BASE + SOBREVIVENDO AO HORROR' : 'ORDEM PARANORMAL — BÁSICO'}
      </Tag>
      <div className="invite-divider" />
      {alreadyJoined ? (
        <div className="notice notice-error" role="alert">
          Você já participa desta campanha.
        </div>
      ) : characters.length ? (
        <>
          <label>
            Escolha seu personagem
            <select className="form-select" value={characterId} onChange={e => setCharacterId(e.target.value)}>
              {characters.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.ruleset === 'base_survival' ? 'Base + suplemento' : 'Base'}
                </option>
              ))}
            </select>
          </label>
          <p className="hint">
            <Shield size={16} /> Uma cópia ficará sob o controle do mestre. Seu personagem original permanece intacto.
          </p>
          {error && (
            <div className="notice notice-error" role="alert">
              {error}
            </div>
          )}
          <button type="button" className="btn btn-accent btn-lg w-100" onClick={join} disabled={busy || !characterId}>
            {busy ? 'Entrando...' : 'Vincular e entrar na campanha'} <ArrowRight size={17} />
          </button>
        </>
      ) : (
        <>
          <p>Nenhum personagem compatível disponível. Crie uma ficha completa para aceitar o convite.</p>
          {creating ? (
            <CharacterCreator
              player={account?.display_name ?? ''}
              onCreate={createCharacter}
              onCancel={() => setCreating(false)}
            />
          ) : (
            <button type="button" className="btn btn-accent w-100" onClick={() => setCreating(true)}>
              Criar personagem
            </button>
          )}
        </>
      )}
    </div>
  )
}
