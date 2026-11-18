import {memo} from 'react'
import {UserRound} from 'lucide-react'
import PrivateImage from '../PrivateImage'

const percent=value=>String(Number(value)*100)+'%'

export const TabletopToken=memo(function TabletopToken({token,x,y,size,asset,selected,canMove,tokenBase,pendingBlob,handlers}){
 const fallback=token.narrative_npc_id?<UserRound aria-hidden="true"/>:<span>{(token.name_visible?token.display_name:'?').slice(0,1).toUpperCase()}</span>
 const side=Math.round(tokenBase*size)
 return <button type="button" className={'tt-token tt-'+token.visual_state+' '+(selected?'selected ':'')+(canMove?'movable':'')}
  style={{left:percent(x),top:percent(y),width:side,height:side}}
  onPointerDown={event=>handlers.current.startToken(event,token)}
  onPointerMove={event=>handlers.current.tokenMove(event)}
  onPointerUp={event=>handlers.current.endToken(event)}
  onPointerCancel={event=>handlers.current.cancelToken(event)}
  aria-label={token.name_visible?token.display_name:'Token desconhecido'} title={token.name_visible?token.display_name:'Desconhecido'}>
  {asset?<PrivateImage asset={asset} variant="token" pendingBlob={pendingBlob} onPreviewLoaded={handlers.current.clearTokenPreview} alt="" loading="eager" fetchPriority={selected?'high':'auto'} draggable="false" fallback={fallback}/>:fallback}
 </button>
})

const TabletopMap=memo(function TabletopMap({scene,asset,pendingBlob,onPreviewLoaded}){
 return scene.map_asset_id?<PrivateImage asset={asset?.id===scene.map_asset_id?asset:null}
  pendingBlob={pendingBlob} onPreviewLoaded={onPreviewLoaded} className="tt-map" alt={'Mapa da cena '+scene.name}
  loading="eager" fetchPriority="high" draggable="false"
  fallback={<div className="tt-fallback">{scene.name}<small>Carregando mapa…</small></div>}/>
  :<div className="tt-fallback">{scene.name}<small>Mapa ainda não definido</small></div>
})

export const TabletopWorld=memo(function TabletopWorld({scene,fit,camera,mapAsset,mapPreview,tokenItems,handlers,world}){
 return <div className="tt-world" ref={world} style={{width:fit?scene.width*fit:0,height:fit?scene.height*fit:0,
  transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+camera.zoom+')'}}
  onClick={event=>{if(event.target===event.currentTarget)handlers.current.clearSelection()}}>
  <TabletopMap scene={scene} asset={mapAsset} pendingBlob={mapPreview?.assetId===scene.map_asset_id?mapPreview.blob:null}
   onPreviewLoaded={handlers.current.clearMapPreview}/>
  {tokenItems.map(item=><TabletopToken key={item.token.id} {...item} handlers={handlers}/>)}
 </div>
})
