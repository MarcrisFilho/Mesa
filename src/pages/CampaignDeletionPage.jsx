import {useCallback,useEffect,useRef,useState} from 'react'
import {Link,useNavigate,useParams} from 'react-router-dom'
import Shell from '../components/Shell'
import {Spinner} from '../components/UI'
import {supabase} from '../lib/supabase'

const labels={ready:'Aguardando confirmação',copying:'Preparação: copiando e verificando imagens',aborting:'Removendo cópias da preparação',cleanup:'Fichas preservadas e campanha excluída do banco; limpando arquivos',complete:'Exclusão concluída'}
async function request(body){
 const {data,error}=await supabase.functions.invoke('campaign-deletion',{body})
 if(error){
  let message=error.message
  try{message=(await error.context?.json())?.error||message}catch{/* resposta indisponível */}
  throw new Error(message)
 }
 if(data?.error)throw new Error(data.error)
 return data
}

export default function CampaignDeletionPage(){
 const {id}=useParams(),navigate=useNavigate(),command=useRef(crypto.randomUUID()),running=useRef(false)
 const [state,setState]=useState(null),[typed,setTyped]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const refresh=useCallback(async()=>{try{setState(await request({mode:'status',campaign_id:id}));setError('')}catch(e){setError(e.message)}},[id])
 useEffect(()=>{refresh()},[refresh])
 const drive=useCallback(async mode=>{
  if(running.current)return
  running.current=true;setBusy(true);setError('')
  try{
   let next=await request({mode,campaign_id:id,...(mode==='start'?{name:typed,revision:state.campaign.revision,command_id:command.current}:{})})
   setState(next)
   while(['copying','aborting','cleanup'].includes(next.status)){
    next=await request({mode:'continue',campaign_id:id})
    setState(next)
   }
   if(next.status==='complete')navigate('/app?modo=mestre',{replace:true})
   if(next.status==='ready'&&!next.campaign)await refresh()
  }catch(e){await refresh();setError(e.message)}
  finally{running.current=false;setBusy(false)}
 },[id,navigate,refresh,state,typed])
 const name=state?.campaign?.name??state?.campaign_name
 return <Shell mode="mestre"><div className="page-heading"><div><p className="eyebrow">CONFIGURAÇÕES DA CAMPANHA</p><h1>Excluir campanha definitivamente</h1></div><Link className="btn btn-outline" to={state?.campaign?`/campanhas/${id}?aba=settings`:'/app?modo=mestre'}>Voltar</Link></div>
  {!state&&!error?<Spinner text="Verificando campanha..."/>:<section className="panel-section" style={{maxWidth:720}}>
   <h2>{name??'Campanha'}</h2>
   <p>Os personagens dos jogadores serão preservados no estado atual como fichas pessoais dos respectivos proprietários. As fichas pessoais existentes continuarão intactas.</p>
   <p>Os demais dados exclusivos da campanha, incluindo cenas, históricos e imagens, serão apagados. A operação é irreversível.</p>
   {state&&<p role="status">Estado: {labels[state.status]??state.status}{state.preserved_count!=null?` · ${state.preserved_count} ficha(s) planejada(s)` : ''}{state.file_count!=null?` · ${state.file_count} arquivo(s) para limpeza` : ''}</p>}
   {state?.status==='ready'&&state.campaign&&<><label>Digite o nome exato da campanha para confirmar<input className="form-control" value={typed} onChange={e=>setTyped(e.target.value)} autoComplete="off" disabled={busy}/></label><button className="btn btn-danger-outline" disabled={busy||typed!==state.campaign.name} onClick={()=>drive('start')}>Excluir campanha definitivamente</button></>}
   {['copying','cleanup','aborting'].includes(state?.status)&&<div className="form-grid"><button className="btn btn-accent" disabled={busy} onClick={()=>drive('continue')}>Retomar operação</button>{state.status==='copying'&&<button className="btn btn-outline" disabled={busy} onClick={()=>drive('cancel')}>Cancelar preparação e remover cópias</button>}</div>}
   {error&&<div className="notice notice-error" role="alert">{error}<p>Os dados já confirmados permanecem registrados. Retome a operação ou cancele a preparação, se ainda estiver nessa fase.</p><button className="btn btn-outline" disabled={busy} onClick={refresh}>Atualizar estado</button></div>}
  </section>}
 </Shell>
}
