import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams, useNavigate } from 'react-router-dom'
import { BookOpen, Plus, ScrollText, Shield, Swords } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Empty, SectionHeading, Spinner, Tag } from '../components/UI'
import Shell from '../components/Shell'
import CharacterCreator from '../components/character/CharacterCreator'
import { supabase } from '../lib/supabase'
import { accountMode } from '../../supabase/functions/_shared/account'
import { errorMessage, shortDate } from '../lib/utils'
import { persistCharacterCreation } from '../lib/character-repository'
import ImageUploadEditor from '../components/ImageUploadEditor'

export default function Dashboard() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { user, account } = useAuth()
  const mode = accountMode(account) === 'mestre' && params.get('modo') !== 'jogador' ? 'mestre' : 'jogador'
  const [characters, setCharacters] = useState([])
  const [campaigns, setCampaigns] = useState([])
  const [pendingDeletions,setPendingDeletions]=useState([])
  const [joined, setJoined] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rules, setRules] = useState('base')
  const [newCover,setNewCover]=useState(null)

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
        const pending=await supabase.functions.invoke('campaign-deletion',{body:{mode:'pending'}})
        setPendingDeletions(pending.error?[]:pending.data?.pending??[])
      }
    } catch (e) { setError(errorMessage(e)) } finally { setLoading(false) }
  }, [mode, user.id])
  useEffect(() => { load() }, [load])

  async function create(e) {
    e.preventDefault(); setBusy(true); setError('')
    let created
    try {
      const {data,error} = await supabase.from('campaigns').insert({ owner_id: user.id, name: name.trim(), description: description.trim(), rule_pack: rules }).select('id').single()
      if (error) throw error
      created=data
      if(newCover){
        const blob=newCover.blob
        const reservation=await supabase.from('media_assets').insert({campaign_id:created.id,slot:'cover',mime_type:blob.type,byte_size:blob.size,visibility:'target'}).select('object_path').single()
        if(reservation.error)throw reservation.error
        const sent=await supabase.storage.from('mesa-images').upload(reservation.data.object_path,blob,{contentType:blob.type,upsert:false})
        if(sent.error)throw new Error('O envio da capa não foi confirmado. A reserva foi mantida para conferência.')
      }
      setCreating(false);setName('');setDescription('');setRules('base');setNewCover(null);await load()
    } catch (err) {
      if(created){setCreating(false);setNewCover(null);await load();setError('Campanha criada, mas a capa não foi concluída: '+errorMessage(err)+' Abra a campanha para conferir antes de tentar novamente.')}
      else setError(errorMessage(err))
    } finally { setBusy(false) }
  }
  async function createCharacter(draft,{verifyOnly=false}={}) {
    // The database owns UUID generation. A lost response is checked, never blindly retried.
    const id=await persistCharacterCreation(supabase,user.id,draft,{verifyOnly})
    navigate(`/personagens/${id}`)
  }
  const isMaster = mode === 'mestre'
  const matching = value => value.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR'))
  const visibleCampaigns = campaigns.filter(c => matching(c.name))
  const visibleCharacters = characters.filter(c => matching(c.name))
  return <Shell mode={mode}>
    <SectionHeading eyebrow="BIBLIOTECA" title={isMaster ? 'Campanhas' : 'Personagens'} description={isMaster ? 'Campanhas que você administra.' : 'Seu acervo pessoal. As campanhas utilizam cópias independentes.'} action={<button className="btn btn-accent" disabled={creating} onClick={() => setCreating(true)}><Plus size={17}/> {isMaster ? 'Nova campanha' : 'Novo personagem'}</button>} />
    {error && <div className="notice notice-error" role="alert">{error}</div>}
    {isMaster&&pendingDeletions.map(job=><div className="notice" role="status" key={job.campaign_id}>Exclusão de “{job.campaign_name}” ainda em andamento ({job.status}). <Link to={`/campanhas/${job.campaign_id}/excluir`}>Retomar e concluir</Link></div>)}
    {creating && !isMaster && <CharacterCreator player={account.display_name} onCreate={createCharacter} onCancel={()=>setCreating(false)}/>}
    {creating && isMaster && <form onSubmit={create} className="creation-card"><div className="creation-head"><div><div className="eyebrow">NOVA CAMPANHA</div><h2>Criar campanha</h2></div><button type="button" className="btn btn-outline" onClick={() => {setCreating(false);setNewCover(null)}}>Cancelar</button></div><div className="form-grid"><label>Nome da campanha<input className="form-control" required maxLength={90} value={name} onChange={e => setName(e.target.value)} placeholder="O segredo de..." /></label><label>Conjunto de regras<select className="form-select" value={rules} onChange={e => setRules(e.target.value)}><option value="base">Ordem Paranormal (base)</option><option value="base_survival">Base + Sobrevivendo ao Horror</option></select></label></div><label>Sinopse (opcional)<textarea className="form-control" rows={3} maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} placeholder="O que aguarda os jogadores?" /></label><ImageUploadEditor profile="cover" label={newCover?'Trocar capa selecionada':'Selecionar capa (opcional)'} disabled={busy} onConfirm={setNewCover}/>{newCover&&<button type="button" className="btn btn-outline" onClick={()=>setNewCover(null)}>Remover capa selecionada</button>}<p className="hint">As opções dos livros ainda não estão cadastradas nesta versão.</p><button type="submit" disabled={busy} className="btn btn-accent">{busy ? 'Salvando...' : 'Criar campanha'}</button></form>}
    {loading ? <Spinner /> : <>
      <div className="library-toolbar"><label className="search-label">Buscar por nome<input type="search" className="form-control" value={search} onChange={e=>setSearch(e.target.value)} placeholder={isMaster ? 'Buscar campanha' : 'Buscar personagem'}/></label><span className="result-count">{isMaster ? visibleCampaigns.length : visibleCharacters.length} {isMaster ? (visibleCampaigns.length === 1 ? 'campanha' : 'campanhas') : (visibleCharacters.length === 1 ? 'personagem' : 'personagens')}</span></div>
      {search && !(isMaster ? visibleCampaigns.length : visibleCharacters.length) && <p className="panel-placeholder" role="status">Nenhum resultado para esta busca.</p>}
      {isMaster ? (campaigns.length ? <div className="card-grid">{visibleCampaigns.map(c => <Link to={`/campanhas/${c.id}`} key={c.id} className="item-card"><CampaignThumb campaignId={c.id}/><div className="item-body"><Tag>{c.status==='archived'?'ARQUIVADA':c.status==='active'?'EM ANDAMENTO':'EM PREPARAÇÃO'}</Tag><h2>{c.name}</h2><p>{c.description || 'Sem sinopse.'}</p><span className="item-meta">{c.rule_pack === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico'} · {shortDate(c.created_at)}</span><span className="item-cta">Abrir Central do Mestre →</span></div></Link>)}</div> : <Empty icon={Swords} title="Nenhuma campanha" description="Crie uma campanha para convidar jogadores e começar a organizar sua história." action={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={17}/> Criar campanha</button>}/>)
      : (characters.length ? <div className="card-grid">{visibleCharacters.map(c => <article key={c.id} className="item-card"><div className="item-art portrait-placeholder" aria-label="Sem retrato"><span>{c.name.slice(0,1).toLocaleUpperCase("pt-BR")}</span></div><div className="item-body"><Tag>{c.ruleset === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag><h2>{c.name}</h2><p>{c.concept || 'Sem conceito informado.'}</p><span className="item-meta">Criado em {shortDate(c.created_at)}</span><Link to={`/personagens/${c.id}`} className="item-cta">Abrir personagem →</Link></div></article>)}</div> : <Empty icon={BookOpen} title="Nenhum personagem" description="Crie quantos personagens quiser. Os originais ficam sempre na sua biblioteca." action={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={17}/> Criar personagem</button>}/>) }
      {!isMaster && <><div className="subsection-title margin-top"><div><span className="eyebrow">MESAS ATIVAS</span><h2>Campanhas em que você joga</h2></div></div>{joined.length ? <div className="joined-list">{joined.map(j => j.campaigns && <Link className="joined-item" to={`/campanhas/${j.campaign_id}`} key={j.campaign_id}><span className="joined-icon"><ScrollText size={19}/></span><span><strong>{j.campaigns.name}</strong><small>{j.campaigns.rule_pack === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico'}</small></span><span className="joined-arrow">Abrir →</span></Link>)}</div> : <div className="hint-box"><Shield size={19}/> Ainda não participa de campanhas. O mestre poderá te enviar um link de convite.</div>}</>}
    </>}
  </Shell>
}

function CampaignThumb({campaignId}) {
  const [url,setUrl]=useState('')
  useEffect(()=>{let alive=true;async function load(){const {data,error}=await supabase.from('media_assets').select('object_path').eq('campaign_id',campaignId).eq('slot','cover').order('created_at',{ascending:false}).limit(1);if(error||!data?.length)return;const signed=await supabase.storage.from('mesa-images').createSignedUrl(data[0].object_path,60);if(alive&&signed.data)setUrl(signed.data.signedUrl)}load();const timer=setInterval(load,45000);return()=>{alive=false;clearInterval(timer)}},[campaignId])
  return <div className="item-art campaign-cover" aria-hidden="true">{url?<img className="campaign-thumb-image" src={url} alt=""/>:<span>SEM CAPA</span>}</div>
}
