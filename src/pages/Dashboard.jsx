import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams, useNavigate } from 'react-router-dom'
import { ArrowUpRight, BookOpen, CalendarDays, Plus, Shield, Swords } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Empty, SectionHeading, Spinner, Tag } from '../components/UI'
import Shell from '../components/Shell'
import CharacterCreator from '../components/character/CharacterCreator'
import { supabase } from '../lib/supabase'
import { accountMode } from '../../supabase/functions/_shared/account'
import { errorMessage, shortDate } from '../lib/utils'
import { persistCharacterCreation } from '../lib/character-repository'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import JoinCampaignModal from '../components/JoinCampaignModal'
import {assetsById,latestAssets,librarySnapshot,saveLibrarySnapshot,invalidateLibrarySnapshot,invalidatePrivateAsset,peekAssetById,peekLatestAsset,preloadPrivateImage,signedImage} from '../lib/private-image-cache'

export default function Dashboard() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { user, account } = useAuth()
  const mode = accountMode(account) === 'mestre' && params.get('modo') !== 'jogador' ? 'mestre' : 'jogador'
  const [characters, setCharacters] = useState(() => librarySnapshot(user.id,mode)?.characters??[])
  const [campaigns, setCampaigns] = useState(() => librarySnapshot(user.id,mode)?.campaigns??[])
  const [pendingDeletions,setPendingDeletions]=useState([])
  const [joined, setJoined] = useState([])
  const [loading, setLoading] = useState(() => !librarySnapshot(user.id,mode))
  const loadedModes=useRef(new Set(librarySnapshot(user.id,mode)?[mode]:[]))
  const [coverAssets,setCoverAssets]=useState({}),[portraitAssets,setPortraitAssets]=useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rules, setRules] = useState('base')
  const [newCover,setNewCover]=useState(null)
  const [joiningCampaign,setJoiningCampaign]=useState(false)

  const load = useCallback(async () => {
    const cached=librarySnapshot(user.id,mode)
    setLoading(!cached&&!loadedModes.current.has(mode)); setError('')
    if(cached){setCharacters(cached.characters??[]);setCampaigns(cached.campaigns??[]);setJoined(cached.joined??[])}
    try {
      if (mode === 'jogador') {
        const [c, j] = await Promise.all([
          supabase.from('characters').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }),
          supabase.from('campaign_members').select('campaign_id, campaigns(id, name, description, rule_pack, status, created_at)').eq('user_id', user.id)
        ])
        if (c.error) throw c.error
        if (j.error) throw j.error
        setCharacters(c.data ?? []); setJoined(j.data ?? [])
        saveLibrarySnapshot(user.id,mode,{characters:c.data??[],joined:j.data??[]})
      } else {
        const c = await supabase.from('campaigns').select('*').eq('owner_id', user.id).order('created_at', { ascending: false })
        if (c.error) throw c.error
        setCampaigns(c.data ?? [])
        saveLibrarySnapshot(user.id,mode,{campaigns:c.data??[]})
        const pending=await supabase.functions.invoke('campaign-deletion',{body:{mode:'pending'}})
        setPendingDeletions(pending.error?[]:pending.data?.pending??[])
      }
    } catch (e) { setError(errorMessage(e)) } finally { loadedModes.current.add(mode);setLoading(false) }
  }, [mode, user.id])
  useEffect(() => { load() }, [load])
  useEffect(()=>{const refresh=()=>{if(!document.hidden)void load()};window.addEventListener('focus',refresh);const timer=setInterval(refresh,60000);return()=>{window.removeEventListener('focus',refresh);clearInterval(timer)}},[load])
  useEffect(()=>{
    let active=true
    const ids=(mode==='mestre'?campaigns:joined.map(row=>row.campaigns).filter(Boolean)).map(row=>row.id)
    setCoverAssets(Object.fromEntries(ids.map(id=>[id,peekLatestAsset(user.id,'campaign_id',id,'cover')??null])))
    if(ids.length)void latestAssets(supabase,user.id,'campaign_id',ids,'cover').then(rows=>{if(active)setCoverAssets(rows)}).catch(()=>{})
    return()=>{active=false}
  },[campaigns,joined,mode,user.id])
  useEffect(()=>{
    let active=true
    const ids=characters.map(row=>row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id).filter(Boolean)
    setPortraitAssets(Object.fromEntries(ids.map(id=>[id,peekAssetById(user.id,id)??null])))
    if(mode==='jogador'&&ids.length)void assetsById(supabase,user.id,ids).then(rows=>{if(active)setPortraitAssets(rows)}).catch(()=>{})
    return()=>{active=false}
  },[characters,mode,user.id])
  useEffect(()=>{
    if(loading||navigator.connection?.saveData)return
    const matches=row=>row.name.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR'))
    const assets=mode==='mestre'
      ?campaigns.filter(matches).map(row=>coverAssets[row.id]).filter(Boolean)
      :[...characters.filter(matches).map(row=>portraitAssets[row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id]),...joined.map(row=>coverAssets[row.campaign_id])].filter(Boolean)
    for(const asset of assets.slice(0,4))void signedImage(supabase,user.id,asset,asset.slot==='cover'?'cover':'portrait').then(preloadPrivateImage).catch(()=>{})
  },[loading,mode,user.id,coverAssets,portraitAssets,campaigns,characters,joined,search])
  useEffect(()=>{
    if(loading||navigator.connection?.saveData||/2g/.test(navigator.connection?.effectiveType??''))return
    let active=true
    const timer=setTimeout(async()=>{
      try{
        if(mode==='mestre'){
          const {data,error}=await supabase.from('characters').select('id,sheet_data').eq('owner_id',user.id).limit(3)
          if(error||!active)return
          const ids=(data??[]).map(row=>row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id).filter(Boolean)
          const assets=await assetsById(supabase,user.id,ids)
          for(const asset of Object.values(assets))if(active&&asset)preloadPrivateImage(await signedImage(supabase,user.id,asset,'portrait'))
        }else if(['master','admin'].includes(account?.role)){
          const {data,error}=await supabase.from('campaigns').select('id').eq('owner_id',user.id).limit(3)
          if(error||!active)return
          const assets=await latestAssets(supabase,user.id,'campaign_id',(data??[]).map(row=>row.id),'cover')
          for(const asset of Object.values(assets))if(active&&asset)preloadPrivateImage(await signedImage(supabase,user.id,asset,'cover'))
        }
      }catch{/* antecipação é opcional */}
    },1200)
    return()=>{active=false;clearTimeout(timer)}
  },[loading,mode,user.id,account?.role])

  async function create(e) {
    e.preventDefault(); setBusy(true); setError('')
    let created
    try {
      const {data,error} = await supabase.from('campaigns').insert({ owner_id: user.id, name: name.trim(), description: description.trim(), rule_pack: rules }).select('id').single()
      if (error) throw error
      created=data
      invalidateLibrarySnapshot(user.id,'mestre')
      if(newCover){
        const blob=newCover.blob
        const reservation=await supabase.from('media_assets').insert({campaign_id:created.id,slot:'cover',mime_type:blob.type,byte_size:blob.size,visibility:'target'}).select('object_path').single()
        if(reservation.error)throw reservation.error
        const sent=await supabase.storage.from('mesa-images').upload(reservation.data.object_path,blob,{contentType:blob.type,upsert:false})
        if(sent.error)throw new Error('O envio da capa não foi confirmado. A reserva foi mantida para conferência.')
        invalidatePrivateAsset(null,{column:'campaign_id',id:created.id,slot:'cover'})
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
    invalidateLibrarySnapshot(user.id,'jogador')
    navigate(`/personagens/${id}`)
  }
  const isMaster = mode === 'mestre'
  const matching = value => value.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR'))
  const visibleCampaigns = campaigns.filter(c => matching(c.name))
  const visibleCharacters = characters.filter(c => matching(c.name))
  return <Shell mode={mode}><div className={`dashboard-page dashboard-${mode}`}>
    <SectionHeading eyebrow="BIBLIOTECA" title={isMaster ? 'Campanhas' : 'Personagens'} description={isMaster ? 'Campanhas que você administra.' : 'Seu acervo pessoal. As campanhas novas usam estas fichas originais.'} action={<button className="btn btn-accent" disabled={creating} onClick={() => setCreating(true)}><Plus size={17}/> {isMaster ? 'Nova campanha' : 'Novo personagem'}</button>} />
    {error && <div className="notice notice-error" role="alert">{error}</div>}
    {isMaster&&pendingDeletions.map(job=><div className="notice" role="status" key={job.campaign_id}>Exclusão de “{job.campaign_name}” ainda em andamento ({job.status}). <Link to={`/campanhas/${job.campaign_id}/excluir`}>Retomar e concluir</Link></div>)}
    {creating && !isMaster && <CharacterCreator player={account.display_name} onCreate={createCharacter} onCancel={()=>setCreating(false)}/>}
    {creating && isMaster && <form onSubmit={create} className="creation-card"><div className="creation-head"><div><div className="eyebrow">NOVA CAMPANHA</div><h2>Criar campanha</h2></div><button type="button" className="btn btn-outline" onClick={() => {setCreating(false);setNewCover(null)}}>Cancelar</button></div><div className="form-grid"><label>Nome da campanha<input className="form-control" required maxLength={90} value={name} onChange={e => setName(e.target.value)} placeholder="O segredo de..." /></label><label>Conjunto de regras<select className="form-select" value={rules} onChange={e => setRules(e.target.value)}><option value="base">Ordem Paranormal (base)</option><option value="base_survival">Base + Sobrevivendo ao Horror</option></select></label></div><label>Sinopse (opcional)<textarea className="form-control" rows={3} maxLength={1000} value={description} onChange={e => setDescription(e.target.value)} placeholder="O que aguarda os jogadores?" /></label><ImageUploadEditor profile="cover" label={newCover?'Trocar capa selecionada':'Selecionar capa (opcional)'} disabled={busy} onConfirm={setNewCover}/><small className="image-size-hint">Banner recomendado: 1600 × 900 px (16:9).</small>{newCover&&<button type="button" className="btn btn-outline" onClick={()=>setNewCover(null)}>Remover capa selecionada</button>}<p className="hint">As opções dos livros ainda não estão cadastradas nesta versão.</p><button type="submit" disabled={busy} className="btn btn-accent">{busy ? 'Salvando...' : 'Criar campanha'}</button></form>}
    {loading ? <Spinner /> : <>
      <div className="library-toolbar"><label className="search-label">Buscar por nome<input type="search" className="form-control" value={search} onChange={e=>setSearch(e.target.value)} placeholder={isMaster ? 'Buscar campanha' : 'Buscar personagem'}/></label><span className="result-count">{isMaster ? visibleCampaigns.length : visibleCharacters.length} {isMaster ? (visibleCampaigns.length === 1 ? 'campanha' : 'campanhas') : (visibleCharacters.length === 1 ? 'personagem' : 'personagens')}</span></div>
      {search && !(isMaster ? visibleCampaigns.length : visibleCharacters.length) && <p className="panel-placeholder" role="status">Nenhum resultado para esta busca.</p>}
      {isMaster ? (campaigns.length ? <div className="card-grid campaign-cards">{visibleCampaigns.map((c,index) => <CampaignLibraryCard key={c.id} campaign={c} asset={coverAssets[c.id]} eager={index<4}/>)}</div> : <Empty icon={Swords} title="Nenhuma campanha" description="Crie uma campanha para convidar jogadores e começar a organizar sua história." action={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={17}/> Criar campanha</button>}/>)
      : (characters.length ? <div className="card-grid">{visibleCharacters.map((c,index) => <Link to={`/personagens/${c.id}`} key={c.id} className="item-card character-library-card" aria-label={`Abrir ficha de ${c.name}`}><div className="item-art portrait-placeholder">{portraitAssets[c.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id]?<PrivateImage asset={portraitAssets[c.sheet_data.modules.mesa_editor_v1.portrait_asset_id]} variant="portrait" className="library-portrait-image" alt={'Retrato de '+c.name} loading={index<4?'eager':'lazy'} fetchPriority={index<2?'high':undefined} fallback={<span aria-label="Carregando retrato">{c.name.slice(0,1).toLocaleUpperCase("pt-BR")}</span>}/>:<span aria-label="Sem retrato">{c.name.slice(0,1).toLocaleUpperCase("pt-BR")}</span>}</div><div className="item-body"><Tag>{c.ruleset === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag><h2>{c.name}</h2><p className="item-concept">{c.concept || 'Sem conceito informado.'}</p><span className="item-meta" title={`Criado em ${shortDate(c.created_at)}`}><CalendarDays size={12}/>{shortDate(c.created_at)}</span><span className="item-cta" aria-hidden="true"><ArrowUpRight size={16}/></span></div></Link>)}</div> : <Empty icon={BookOpen} title="Nenhum personagem" description="Crie quantos personagens quiser. Os originais ficam sempre na sua biblioteca." action={<button className="btn btn-accent" onClick={() => setCreating(true)}><Plus size={17}/> Criar personagem</button>}/>) }
      {!isMaster && <><div className="subsection-title margin-top"><div><span className="eyebrow">MESAS ATIVAS</span><h2>Campanhas em que você joga</h2></div></div>{joined.length ? <div className="card-grid campaign-cards">{joined.map((j,index) => j.campaigns&&<CampaignLibraryCard key={j.campaign_id} campaign={j.campaigns} asset={coverAssets[j.campaign_id]} eager={index<4} player/>)}</div> : <div className="hint-box"><Shield size={19}/> Ainda não participa de campanhas. O mestre poderá te enviar um link de convite.</div>}{account?.role === 'player' && <div className="join-campaign-action"><button type="button" className="btn btn-accent" onClick={() => setJoiningCampaign(true)}><Plus size={17}/> Entrar em campanha</button></div>}</>}
    </>}
    {joiningCampaign && <JoinCampaignModal joinedCampaignIds={joined.map(j => j.campaign_id)} onClose={() => setJoiningCampaign(false)}/>}
  </div></Shell>
}

function CampaignThumb({asset,eager}) {
  return <div className="item-art campaign-cover" aria-hidden="true"><PrivateImage asset={asset} variant="cover" className="campaign-thumb-image" alt="" loading={eager?'eager':'lazy'} fetchPriority={eager?'high':undefined} fallback={<span>SEM CAPA</span>}/></div>
}

function CampaignLibraryCard({campaign,asset,eager,player=false}){
 const body=<><CampaignThumb asset={asset} eager={eager}/><div className="item-body"><Tag>{campaign.status==='archived'?'ARQUIVADA':campaign.status==='active'?'EM ANDAMENTO':'EM PREPARAÇÃO'}</Tag><h2>{campaign.name}</h2><p>{campaign.description||'Sem sinopse.'}</p><div className="campaign-card-meta"><span><BookOpen size={13}/>{campaign.rule_pack==='base_survival'?'Ordem Paranormal · Base + Sobrevivendo ao Horror':'Ordem Paranormal · Livro básico'}</span><span><CalendarDays size={13}/>{shortDate(campaign.created_at)}</span></div><span className="item-cta">{player?'Abrir campanha':'Abrir Central do Mestre'} <ArrowUpRight size={16}/></span></div></>
 return <article className="item-card campaign-library-card"><Link className="campaign-card-main" to={`/campanhas/${campaign.id}`}>{body}</Link>{player&&<Link className="campaign-tabletop-link" to={`/campanhas/${campaign.id}/tabletop`}>Abrir Tabletop <ArrowUpRight size={15}/></Link>}</article>
}
