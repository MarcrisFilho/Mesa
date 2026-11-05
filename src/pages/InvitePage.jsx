import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, LockKeyhole, ScrollText, Shield, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Brand, Spinner, Tag } from '../components/UI'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/utils'

export default function InvitePage() {
  const { code } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState(null)
  const [characters, setCharacters] = useState([])
  const [characterId, setCharacterId] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [concept, setConcept] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError(''); setPreview(null); setCharacters([])
    try {
      const p = await supabase.rpc('preview_campaign_invite', { p_code: code })
      if (p.error) throw p.error
      if (!p.data?.length) throw new Error('Convite inválido, expirado ou esgotado.')
      setPreview(p.data[0])
      if (user) {
        const c = await supabase.from('characters').select('id, name, ruleset').eq('owner_id', user.id).order('created_at', { ascending: false })
        if (c.error) throw c.error
        const compatible = (c.data ?? []).filter(c => p.data[0].rule_pack === 'base_survival' || c.ruleset === 'base')
        setCharacters(compatible)
        setCharacterId(previous => compatible.some(x => x.id === previous) ? previous : compatible[0]?.id || '')
      }
    } catch (e) { setPreview(null); setError(errorMessage(e)) } finally { setLoading(false) }
  }, [code, user])
  useEffect(() => { load() }, [load])
  async function quickCreate(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const { error } = await supabase.from('characters').insert({ owner_id: user.id, name: name.trim(), concept: concept.trim(), ruleset: preview.rule_pack })
      if (error) setError(errorMessage(error))
      else { setName(''); setConcept(''); await load() }
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function join() {
    if (!characterId || busy) return
    setBusy(true); setError('')
    try {
      const { data, error } = await supabase.rpc('join_campaign_by_code', { p_code: code, p_character_id: characterId })
      if (error) setError(errorMessage(error)); else navigate(`/campanhas/${data}`, { replace: true })
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <div className="invite-screen"><header className="invite-header"><Brand/><Link to="/app?modo=jogador" className="inline-link">Meu painel →</Link></header><div className="invite-wrap"><div className="invite-seal"><ScrollText size={37}/></div><div className="eyebrow">CONVITE DE CAMPANHA</div><h1>Uma história está te chamando.</h1>{loading ? <Spinner/> : error && !preview ? <div className="notice notice-error" role="alert">{error}</div> : <div className="invite-card"><div className="eyebrow">VOCÊ FOI CONVIDADO PARA</div><h2>{preview?.name}</h2><p>{preview?.description || 'O mestre ainda não divulgou a sinopse.'}</p><Tag accent>{preview?.rule_pack === 'base_survival' ? 'BASE + SOBREVIVENDO AO HORROR' : 'ORDEM PARANORMAL — BÁSICO'}</Tag><div className="invite-divider"/>{!user ? <><p><LockKeyhole size={16}/> Faça login para escolher o personagem que entrará na campanha.</p><Link className="btn btn-accent btn-lg w-100" to={`/auth?modo=jogador&next=${encodeURIComponent(`/convite/${code}`)}`}><UserRound size={17}/> Entrar ou criar conta <ArrowRight size={16}/></Link></> : characters.length ? <><label>Escolha seu personagem<select className="form-select" value={characterId} onChange={e => setCharacterId(e.target.value)}>{characters.map(c => <option key={c.id} value={c.id}>{c.name} · {c.ruleset === 'base_survival' ? 'Base + suplemento' : 'Base'}</option>)}</select></label><p className="hint"><Shield size={16}/> Uma cópia ficará sob o controle do mestre. Seu personagem original permanece intacto.</p>{error && <div className="notice notice-error" role="alert">{error}</div>}<button className="btn btn-accent btn-lg w-100" onClick={join} disabled={busy || !characterId}>{busy ? 'Entrando...' : 'Vincular e entrar na campanha'} <ArrowRight size={17}/></button></> : <><p>Nenhum personagem compatível disponível. Crie um para aceitar este convite.</p><form className="quick-create" onSubmit={quickCreate}><label>Nome do personagem<input className="form-control" required maxLength={90} value={name} onChange={e => setName(e.target.value)}/></label><label>Conceito<textarea className="form-control" maxLength={1000} rows={2} value={concept} onChange={e => setConcept(e.target.value)}/></label>{error && <div className="notice notice-error" role="alert">{error}</div>}<button type="submit" disabled={busy} className="btn btn-accent w-100">Criar personagem</button></form></>}</div>}<div className="hero-note">MESA · uma conta para todas as suas aventuras</div></div></div>
}
