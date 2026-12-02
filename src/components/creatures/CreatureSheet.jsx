import {useEffect,useRef,useState} from 'react'
import {flushSync} from 'react-dom'
import {Link} from 'react-router-dom'
import ImageUploadEditor from '../ImageUploadEditor'
import PrivateImage from '../PrivateImage'
import {RollToast} from '../character/RollFeedback'
import {useAuth} from '../../context/AuthContext'
import {assetsById} from '../../lib/private-image-cache'
import {uploadCharacterToken,uploadPortrait} from '../../lib/portrait-storage'
import {beginRollTrace} from '../../lib/roll-latency.js'
import {ATTRIBUTES} from '../../domain/rules/registry.js'
import {CREATURE_ATTRIBUTES,CREATURE_RESISTANCES,CREATURE_TESTS,creatureDocument,creatureTestExpression,validateCreature} from '../../domain/rules/creature-sheet'
import CreatureInstanceResources from './CreatureInstanceResources'
import './creature-sheet.css'

const result=async query=>{const {data,error}=await query;if(error)throw error;return data}
const numberValue=value=>value===''?null:Number(value)
const numberInput=(value,change,min=0,disabled=false)=><input type="number" min={min} max="1000000" disabled={disabled} className="form-control" value={value??''} onChange={event=>change(numberValue(event.target.value))}/>
const textInput=(value,change)=><input className="form-control" value={value??''} onChange={event=>change(event.target.value)}/>

export default function CreatureSheet({row,client,editable,campaignId,embedded,encounterInstance,onSaveInstance}){
 const {user}=useAuth(),[doc,setDoc]=useState(()=>creatureDocument(row)),[tab,setTab]=useState('status'),[edit,setEdit]=useState(false)
 const [status,setStatus]=useState('salvo'),[error,setError]=useState(''),[rollNotice,setRollNotice]=useState(null),[images,setImages]=useState({})
 const [attributeSecret,setAttributeSecret]=useState(true)
 const rollSequence=useRef(0)
 const base=useRef(row),draft=useRef(doc),version=useRef(0),saving=useRef(false),timer=useRef(null)
 useEffect(()=>{let active=true;const ids=[doc.portraitId,doc.tokenId].filter(Boolean)
  assetsById(client,user.id,ids).then(found=>{if(active)setImages(found)}).catch(cause=>{if(active)setError(cause.message)})
  return()=>{active=false}
 },[client,user.id,doc.portraitId,doc.tokenId])
 function change(updater){const next=structuredClone(draft.current);updater(next);draft.current=next;setDoc(next);version.current++;setStatus('salvando');setError('')}
 async function persist(){if(saving.current||!version.current)return;saving.current=true
  const snapshot=structuredClone(draft.current),savedVersion=version.current
  try{validateCreature(snapshot)
   const source=base.current.sheet_data??{},modules=source.modules??{}
   const sheet_data={...source,modules:{...modules,creature_v1:snapshot,token_state_v1:{...modules.token_state_v1,normal_asset_id:snapshot.tokenId??null}}}
   const saved=await result(client.from('campaign_characters').update({name:snapshot.name.trim(),sheet_data}).eq('id',row.id).eq('campaign_id',campaignId).eq('revision',base.current.revision).select('*').maybeSingle())
   if(!saved)throw Error('A ficha foi alterada em outra sessão. Recarregue antes de tentar novamente.')
   base.current=saved
   if(version.current===savedVersion)setStatus('salvo')
  }catch(cause){setStatus('erro');setError(cause.message)}finally{saving.current=false;if(version.current!==savedVersion&&status!=='erro')queueMicrotask(()=>void persist())}
 }
 useEffect(()=>{if(status!=='salvando')return;clearTimeout(timer.current);timer.current=setTimeout(()=>void persist(),650);return()=>clearTimeout(timer.current)},[doc,status])
 useEffect(()=>{const before=event=>{if(status==='salvando'||status==='erro'){event.preventDefault();event.returnValue=''}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before)},[status])
 useEffect(()=>{const guard=event=>{if(status==='salvo')return;const link=event.target.closest?.('a[href]');if(link&&new URL(link.href).origin===location.origin&&!window.confirm('A ficha ainda tem alterações pendentes. Sair e manter o rascunho apenas nesta tela?')){event.preventDefault();event.stopPropagation()}};document.addEventListener('click',guard,true);return()=>document.removeEventListener('click',guard,true)},[status])
 async function upload(kind,prepared){if(!editable)return
  try{const asset=kind==='portrait'?await uploadPortrait(client,{campaign_character_id:row.id},prepared):await uploadCharacterToken(client,{campaign_character_id:row.id},prepared)
   setImages(old=>({...old,[asset.id]:asset}));change(next=>{next[kind==='portrait'?'portraitId':'tokenId']=asset.id})
  }catch(cause){setError(cause.message);setStatus('erro')}
 }
 function showRoll(event){setRollNotice({...event,sequence:++rollSequence.current,shownAt:Date.now()})}
 async function throwDice(label,request){const commandId=crypto.randomUUID(),trace=beginRollTrace(commandId);flushSync(()=>{setError('');showRoll({pending:true,name:label})});trace.visual()
  try{
   if(saving.current||version.current&&status!=='salvo')throw Error('Aguarde o salvamento da ficha antes de rolar.')
   trace.request()
   const {data,error:rpcError,response}=await client.functions.invoke('dice-roll',{body:{command_id:commandId,campaign_id:campaignId,visibility:'master',...request,...(request.campaign_character_id?{expected_revision:Number(base.current.revision)}:{})}})
   trace.confirmed(response)
   if(rpcError)throw rpcError
   if(!data?.result)throw Error('Rolagem não confirmada. Consulte o histórico antes de tentar novamente.')
   flushSync(()=>showRoll({roll:{...data,result:{...data.result,name:label}}}));trace.rendered()
  }catch(cause){setError(cause.message);showRoll({error:cause.message})}
 }
 const update=(key,value)=>change(next=>{next[key]=value})
 const updateTest=(name,key,value)=>change(next=>{next.tests[name]={dice:null,sides:20,bonus:0,modifier:0,...next.tests[name],[key]:value}})
 const updateList=(key,index,field,value)=>change(next=>{next[key][index][field]=value})
 const append=(key,value)=>change(next=>{next[key].push(value)})
 const remove=(key,index)=>change(next=>{next[key].splice(index,1)})
 const field=(label,value,onChange)=><label>{label}{textInput(value,onChange)}</label>
 const numeric=(label,value,onChange,min=0,disabled=false)=><label>{label}{numberInput(value,onChange,min,disabled)}</label>
 const testFields=(name,test,onChange)=><div className="creature-test" key={name}><strong>{name}</strong><div className="creature-test-fields">{numeric('Dados fixos',test?.dice??null,v=>onChange('dice',v),1,Boolean(test?.attribute))}{numeric('Faces',test?.sides??20,v=>onChange('sides',v),2)}{numeric('Bônus',test?.bonus??0,v=>onChange('bonus',v),-1000000)}{numeric('Modificador',test?.modifier??0,v=>onChange('modifier',v),-1000000)}<label>Atributo dos dados<select className="form-select" value={test?.attribute??''} onChange={event=>onChange('attribute',event.target.value)}><option value="">Dados fixos</option>{CREATURE_ATTRIBUTES.map(key=><option key={key} value={key}>{key.toUpperCase()}</option>)}</select></label>{numeric('Dados extras',test?.extraDice??0,v=>onChange('extraDice',v),0,!test?.attribute)}</div><small>{(()=>{try{return creatureTestExpression(test,doc.attributes)+' · melhor dado'}catch{return 'Configure os dados para rolar'}})()}</small></div>
 const legacy=!row.sheet_data?.modules?.creature_v1
 return <div className="creature-sheet">{!embedded&&<Link className="back-link" to={`/campanhas/${campaignId}`}>← Voltar à campanha</Link>}<header className="creature-heading"><div><span className="eyebrow">{encounterInstance?'AMEAÇA · COMBATE':'AMEAÇA · CAMPANHA'}</span><h1>{encounterInstance?.name??doc.name}</h1>{!encounterInstance&&<small role="status" className={status==='salvando'?'status-saving':status==='erro'?'status-error':undefined}>{status==='erro'?'Erro ao salvar':status==='salvando'?'Salvando…':'Salvo'}{status==='erro'&&<button className="btn btn-outline" onClick={()=>{setStatus('salvando');void persist()}}>Tentar novamente</button>}</small>}</div>{editable&&<button className="btn btn-outline" onClick={()=>setEdit(value=>!value)}>{edit?'Fechar editor':'Editar ficha'}</button>}</header>
 {error&&<p className="notice notice-error" role="alert">{error}</p>}{legacy&&<p className="notice">Ficha anterior preservada. Configure os dados da ameaça ao editar; nenhum valor foi preenchido automaticamente.</p>}
 <div className="creature-overview"><div className="creature-portrait"><PrivateImage asset={images[doc.portraitId]} mediaScope={'campaign:'+campaignId+':npc:'+row.id} variant="portrait" alt={`Retrato de ${doc.name}`} fallback={<span>Sem retrato</span>}/>{editable&&edit&&<ImageUploadEditor profile="portrait" label="Trocar retrato" onConfirm={prepared=>upload('portrait',prepared)}/>}</div><div><strong>{doc.type||'Tipo pendente'} · {doc.size||'Tamanho pendente'} · VD {doc.vd??'—'}</strong><p>{doc.elements||'Elementos não configurados'}</p>
 {encounterInstance?<CreatureInstanceResources instance={encounterInstance} onSave={onSaveInstance}/>:
 <div className="creature-hp"><span>PV {doc.hp.current??'—'} / {doc.hp.max??'—'}</span>{editable&&[-5,-1,1,5].map(delta=><button type="button" key={delta} onClick={()=>change(next=>{next.hp.current=Math.max(0,(Number(next.hp.current)||0)+delta)})}>{delta>0?'+':''}{delta}</button>)}</div>}</div></div>
 <nav className="creature-tabs" aria-label="Seções da ameaça">{[['status','Status'],['combat','Combate'],['description','Descrição']].map(([key,label])=><button type="button" key={key} aria-current={tab===key?'page':undefined} className={tab===key?'active':''} onClick={()=>setTab(key)}>{label}</button>)}</nav>
 {!edit&&tab==='status'&&<><div className="creature-attributes">{ATTRIBUTES.map(([,short,name])=>{
  const key=short.toLowerCase(),label=`Rolar teste puro de ${name}`
  return <div key={key}><small>{short}</small><button type="button" className="creature-attribute-roll" title={label}
   aria-label={`${label} (${doc.attributes[key]??'não definido'})`} disabled={doc.attributes[key]==null||rollNotice?.pending}
   onClick={()=>throwDice(`${encounterInstance?.name??doc.name} · Teste puro de ${name}`,
    {type:'attribute',campaign_character_id:row.id,attribute_id:key,visibility:attributeSecret?'master':'campaign'})}>{doc.attributes[key]??'—'}</button></div>
 })}</div><label className="creature-secret"><input type="checkbox" checked={attributeSecret}
  onChange={event=>setAttributeSecret(event.target.checked)}/> Testes puros ocultos</label><div className="creature-stats"><span>Defesa <strong>{doc.defense??'—'}</strong></span><span>Deslocamento <strong>{doc.movement??'—'} m</strong></span><span>Sentidos <strong>{doc.senses||'—'}</strong></span></div><h2>Testes</h2>{[...CREATURE_TESTS,...doc.extraSkills.map(item=>item.name)].map(name=>{const test=doc.tests[name]??doc.extraSkills.find(item=>item.name===name);let expression;try{expression=creatureTestExpression(test,doc.attributes)}catch{return <p key={name}>{name} · configuração pendente</p>}return <div className="creature-roll-row" key={name}><span>{name}</span><code>{expression} · melhor dado</code><button className="btn btn-outline" onClick={()=>throwDice(name,{type:'skill',campaign_character_id:row.id,skill_id:name})}>Rolar</button></div>})}<p>Resistências: {Object.entries(doc.resistances).filter(([,value])=>value!==null&&value!==''&&value!==0).map(([key,value])=>`${key} ${value}`).join(' · ')||'—'}</p><p>Imunidades: {doc.immunities||'—'} · Vulnerabilidades: {doc.vulnerabilities||'—'}</p></>}
 {!edit&&tab==='combat'&&<>{doc.attacks.length?doc.attacks.map((attack,index)=><div className="creature-entry" key={index}><h2>{attack.name||'Ataque'}</h2><p>{attack.type||'Tipo pendente'} · {attack.range||'Alcance pendente'} · Crítico {attack.critical||'—'}</p><div className="btn-row"><button className="btn btn-outline" onClick={()=>throwDice(attack.name,{type:'attack',campaign_character_id:row.id,attack_id:attack.id??String(index)})}>Rolar ataque</button>{attack.damage&&<button className="btn btn-outline" onClick={()=>throwDice(`Dano de ${attack.name}`,{type:'manual',expression:attack.damage})}>Rolar dano</button>}</div></div>):<p>Nenhum ataque configurado.</p>}{doc.abilities.map((ability,index)=><div className="creature-entry" key={index}><h2>{ability.name}</h2><p>{ability.description}</p></div>)}</>}
 {!edit&&tab==='description'&&<div className="creature-description">{[['Aparência',doc.appearance],['Comportamento',doc.behavior],['História',doc.history]].map(([label,value])=><section key={label}><h2>{label}</h2><p>{value||'Não informado.'}</p></section>)}</div>}
 <RollToast key={rollNotice?.sequence} notice={rollNotice} onDismiss={()=>setRollNotice(current=>current?.sequence===rollNotice?.sequence?null:current)}/>
 {edit&&<fieldset disabled={!editable} className="creature-editor">{tab==='status'&&<><div className="creature-form-grid">{field('Nome',doc.name,v=>update('name',v))}{field('Tipo',doc.type,v=>update('type',v))}{field('Tamanho',doc.size,v=>update('size',v))}{numeric('VD',doc.vd,v=>update('vd',v))}{field('Elementos',doc.elements,v=>update('elements',v))}{numeric('PV atual',doc.hp.current,v=>change(next=>{next.hp.current=v}))}{numeric('PV máximo',doc.hp.max,v=>change(next=>{next.hp.max=v}))}</div><h2>Atributos</h2><div className="creature-form-grid">{CREATURE_ATTRIBUTES.map(key=><div key={key}>{numeric(key.toUpperCase(),doc.attributes[key],v=>change(next=>{next.attributes[key]=v}))}</div>)}</div><div className="creature-form-grid">{numeric('Defesa',doc.defense,v=>update('defense',v))}{numeric('Deslocamento principal (m)',doc.movement,v=>update('movement',v))}{field('Sentidos',doc.senses,v=>update('senses',v))}</div><h2>Deslocamentos alternativos</h2>{doc.alternativeMovement.map((item,index)=><div className="creature-form-grid" key={index}>{field('Tipo',item.type,v=>updateList('alternativeMovement',index,'type',v))}{numeric('Metros',item.meters,v=>updateList('alternativeMovement',index,'meters',v))}<button type="button" className="btn btn-outline" onClick={()=>remove('alternativeMovement',index)}>Remover</button></div>)}<button type="button" className="btn btn-outline" onClick={()=>append('alternativeMovement',{type:'',meters:null})}>Adicionar deslocamento</button><h2>Testes</h2>{CREATURE_TESTS.map(name=>testFields(name,doc.tests[name],(key,value)=>updateTest(name,key,value)))}<h2>Perícias adicionais</h2>{doc.extraSkills.map((item,index)=><div key={index} className="creature-entry">{field('Perícia',item.name,v=>updateList('extraSkills',index,'name',v))}{testFields(item.name||'Perícia',item,(key,value)=>updateList('extraSkills',index,key,value))}<button type="button" className="btn btn-outline" onClick={()=>remove('extraSkills',index)}>Remover</button></div>)}<button type="button" className="btn btn-outline" onClick={()=>append('extraSkills',{name:'',dice:null,sides:20,bonus:0,modifier:0,attribute:''})}>Adicionar perícia</button><h2>Resistências</h2><div className="creature-form-grid">{CREATURE_RESISTANCES.map(key=>numeric(key,doc.resistances[key]??null,v=>change(next=>{next.resistances[key]=v}),-1000000))}</div>{field('Imunidades',doc.immunities,v=>update('immunities',v))}{field('Vulnerabilidades',doc.vulnerabilities,v=>update('vulnerabilities',v))}<h2>Token</h2><PrivateImage asset={images[doc.tokenId]} mediaScope={'campaign:'+campaignId+':npc:'+row.id} variant="token" alt="Token da criatura" fallback={<span>Sem token</span>}/><ImageUploadEditor profile="token" label="Enviar token" onConfirm={prepared=>upload('token',prepared)}/></>}
 {tab==='combat'&&<><h2>Ataques</h2>{doc.attacks.map((attack,index)=><div className="creature-entry" key={attack.id??index}><div className="creature-form-grid">{field('Nome',attack.name,v=>updateList('attacks',index,'name',v))}{field('Tipo',attack.type,v=>updateList('attacks',index,'type',v))}{field('Alcance',attack.range,v=>updateList('attacks',index,'range',v))}{field('Dano (ex.: 2d6+3)',attack.damage,v=>updateList('attacks',index,'damage',v))}{field('Crítico',attack.critical,v=>updateList('attacks',index,'critical',v))}</div>{testFields('Dados do ataque',attack,(key,value)=>updateList('attacks',index,key,value))}<button type="button" className="btn btn-outline" onClick={()=>remove('attacks',index)}>Remover ataque</button></div>)}<button type="button" className="btn btn-outline" onClick={()=>append('attacks',{id:crypto.randomUUID(),name:'',type:'',range:'',dice:null,sides:20,bonus:0,modifier:0,attribute:'',extraDice:0,damage:'',critical:''})}>Adicionar ataque</button><h2>Habilidades especiais</h2>{doc.abilities.map((ability,index)=><div className="creature-entry" key={index}>{field('Nome',ability.name,v=>updateList('abilities',index,'name',v))}<label>Descrição<textarea className="form-control" value={ability.description??''} onChange={event=>updateList('abilities',index,'description',event.target.value)}/></label><button type="button" className="btn btn-outline" onClick={()=>remove('abilities',index)}>Remover habilidade</button></div>)}<button type="button" className="btn btn-outline" onClick={()=>append('abilities',{name:'',description:''})}>Adicionar habilidade</button></>}
 {tab==='description'&&[['appearance','Aparência'],['behavior','Comportamento'],['history','História']].map(([key,label])=><label key={key}>{label}<textarea className="form-control" rows={5} value={doc[key]??''} onChange={event=>update(key,event.target.value)}/></label>)}</fieldset>}
 </div>
}
