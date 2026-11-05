import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BookOpen, Dices, Plus, ScrollText, Shield, Swords, Users, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Empty, SectionHeading, Spinner, Tag } from '../components/UI'
import Shell from '../components/Shell'
import { supabase } from '../lib/supabase'
import { accountMode } from '../../supabase/functions/_shared/account'
import { errorMessage, shortDate } from '../lib/utils'

export default function Dashboard() {
  const [params] = useSearchParams()
  const { user, account } = useAuth()
  const mode = accountMode(account) === 'mestre' && params.get('modo') !== 'jogador' ? 'mestre' : 'jogador'
  const [characters, setCharacters] = useState([])
  const [campaigns, setCampaigns] = useState([])
  const [joined, setJoined] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [concept, setConcept] = useState('')
  const [description, setDescription] = useState('')
  const [rules, setRules] = useState('base')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      if (mode === 'jogador') {
        const [c, j] = await Promise.all([
          supabase.from('characters').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }),
          supabase.from('campaign_members').select('campaign_id, campaigns(id, name, description, rule_pack)').eq('user_id', user.id)
        ])
        if (c.error) throw c.error
        if (j.error) throw j.error
        setCharacters(c.data ?? []); setJoined(j.data ?? [])
      } else {
        const c = await supabase.from('campaigns').select('*').eq('owner_id', user.id).order('created_at', { ascending: false })
        if (c.error) throw c.error
        setCampaigns(c.data ?? [])
      }
    } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }, [mode, user.id])
  useEffect(() => { load() }, [load])

  async function create(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const { error } = mode === 'jogador'
        ? await supabase.from('characters').insert({ owner_id: user.id, name: name.trim(), concept: concept.trim(), ruleset: rules })
        : await supabase.from('campaigns').insert({ owner_id: user.id, name: name.trim(), description: description.trim(), rule_pack: rules })
      if (error) throw error
      setCreating(false); setName(''); setDescription(''); setConcept(''); setRules('base'); await load()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  const isMaster = mode === 'mestre'
  return <Shell mode={mode}>
    <SectionHeading eyebrow={isMaster ? 'DIRETOR DE HISTÓRIAS' : 'SEU ACERVO DE AVENTURAS'} title={isMaster ? 'Suas campanhas' : 'Seus personagens'} description={isMaster ? 'Crie mundos, convide seu grupo e assuma o controle da narrativa.' : 'Toda história começa com alguém. Quem você será desta vez?'} action={<button className="btn btn-accent" onClick={() => setCreating(!creating)}><Plus size={17}/> {isMaster ? 'Nova campanha' : 'Novo personagem'}</button>} />
    {error && <div className="notice notice-error" role="alert">{error}</div>}
    {creating && <form onSubmit={create} className="creation-card"><div className="creation-head"><div><div className="eyebrow">COMEÇAR ALGO NOVO</div><h2>{isMaster ? 'Criar campanha' : 'Criar personagem'}</h2></div><button type="button" className="btn btn-outline" onClick={() => setCreating(false)}>Cancelar</button></div><div className="form-grid"><label>{isMaster ? 'Nome da campanha' : 'Nome do personagem'}<input className="form-control" required maxLength={90} value={name} onChange={e => setName(e.target.value)} placeholder={isMaster ? 'O segredo de...' : 'Como seu personagem se chama?'} /></label><label>Conjunto de regras<select className="form-select" value={rules} onChange={e => setRules(e.target.value)}><option value="base">Ordem Paranormal (base)</option><option value="base_survival">Base + Sobrevivendo ao Horror</option></select></label></div><label>{isMaster ? 'Sinopse (opcional)' : 'Conceito (opcional)'}<textarea className="form-control" rows={3} maxLength={1000} value={isMaster ? description : concept} onChange={e => isMaster ? setDescription(e.target.value) : setConcept(e.target.value)} placeholder={isMaster ? 'O que aguarda os jogadores?' : 'Quem é essa pessoa?'} /></label><p className="hint">As opções dos livros ainda não estão cadastradas nesta versão. Este é um registro inicial, não uma ficha validada.</p><button type="submit" disabled={busy} className="btn btn-accent">{busy ? 'Salvando...' : isMaster ? 'Criar campanha' : 'Salvar personagem'}</button></form>}
    {loading ? <Spinner /> : <>
      <div className="stat-grid"><div className="stat-card"><div className="stat-icon"><Dices size={19}/></div><span className="stat-value">{isMaster ? campaigns.length : characters.length}</span><span className="stat-label">{isMaster ? 'Campanhas criadas' : 'Personagens criados'}</span></div><div className="stat-card"><div className="stat-icon"><Users size={19}/></div><span className="stat-value">{isMaster ? '∞' : joined.length}</span><span className="stat-label">{isMaster ? 'Histórias por contar' : 'Campanhas participando'}</span></div><div className="stat-card spotlight"><div className="eyebrow">PRÓXIMO PASSO</div><div className="stat-highlight">{isMaster ? 'Prepare sua próxima mesa.' : 'Entre numa nova aventura.'}</div><p>{isMaster ? 'Abra uma campanha e gere o link de convite.' : 'Peça um link de convite ao mestre e escolha sua ficha.'}</p></div></div>
      <div className="subsection-title"><div><span className="eyebrow">BIBLIOTECA</span><h2>{isMaster ? 'Campanhas' : 'Personagens pessoais'}</h2></div></div>
      {isMaster ? (campaigns.length ? <div className="card-grid">{campaigns.map(c => <Link to={`/campanhas/${c.id}`} key={c.id} className="item-card"><div className="item-art"><Swords size={34}/></div><div className="item-body"><Tag>{c.rule_pack === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag><h3>{c.name}</h3><p>{c.description || 'Uma história que ainda está para ser escrita.'}</p><span className="item-meta">Criada em {shortDate(c.created_at)}</span><span className="item-cta">Abrir campanha →</span></div></Link>)}</div> : <Empty icon={Swords} title="A primeira campanha te espera" description="Crie uma campanha para convidar jogadores e começar a organizar sua história." action={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={17}/> Criar campanha</button>}/>)
      : (characters.length ? <div className="card-grid">{characters.map(c => <article key={c.id} className="item-card"><div className="item-art"><UserRound size={36}/></div><div className="item-body"><Tag>{c.ruleset === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag><h3>{c.name}</h3><p>{c.concept || 'Uma história esperando para acontecer.'}</p><span className="item-meta">Criado em {shortDate(c.created_at)}</span><Link to={`/personagens/${c.id}`} className="item-cta">Abrir personagem →</Link></div></article>)}</div> : <Empty icon={BookOpen} title="Seu primeiro personagem começa aqui" description="Crie quantos personagens quiser. Os originais ficam sempre na sua biblioteca." action={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={17}/> Criar personagem</button>}/>) }
      {!isMaster && <><div className="subsection-title margin-top"><div><span className="eyebrow">MESAS ATIVAS</span><h2>Campanhas em que você joga</h2></div></div>{joined.length ? <div className="joined-list">{joined.map(j => j.campaigns && <Link className="joined-item" to={`/campanhas/${j.campaign_id}`} key={j.campaign_id}><span className="joined-icon"><ScrollText size={19}/></span><span><strong>{j.campaigns.name}</strong><small>{j.campaigns.rule_pack === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico'}</small></span><span className="joined-arrow">Abrir →</span></Link>)}</div> : <div className="hint-box"><Shield size={19}/> Ainda não participa de campanhas. O mestre poderá te enviar um link de convite.</div>}</>}
    </>}
  </Shell>
}
