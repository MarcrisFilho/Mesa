let subscription=0

export function createSceneRequestGate(){
 let latest=0
 return {next:()=>++latest,isCurrent:request=>request===latest,invalidate:()=>{latest++}}
}

export async function readActiveScene(client,campaignId){
 const {data,error}=await client.from('tabletop_scenes').select('*').eq('campaign_id',campaignId).eq('status','active').maybeSingle()
 if(error)throw error
 return data
}

export function subscribeSceneChanges(client,{campaignId,userId,master,onChange,onStatus,onLink,onOriginal}){
 const channel=client.channel('mesa-scenes-'+campaignId+'-'+userId+'-'+ ++subscription,{config:{postgres_changes_options:{wait:true}}})
 channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'campaigns',filter:'id=eq.'+campaignId},()=>onChange('campaign'))
 channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'tabletop_scenes',filter:'campaign_id=eq.'+campaignId},()=>onChange('scene'))
 if(master)channel.on('postgres_changes',{event:'INSERT',schema:'public',table:'tabletop_scenes',filter:'campaign_id=eq.'+campaignId},()=>onChange('scene'))
 if(onLink)channel.on('postgres_changes',{event:'*',schema:'public',table:'campaign_characters',filter:'campaign_id=eq.'+campaignId},onLink)
 if(onOriginal)channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'characters',filter:'owner_id=eq.'+userId},onOriginal)
 channel.subscribe(onStatus)
 return ()=>client.removeChannel(channel)
}

export async function cleanupSceneImages(client){
 const {data:files,error}=await client.rpc('pending_tabletop_images').limit(100)
 if(error)throw error
 if(!files?.length)return
 const paths=files.map(file=>file.object_path)
 const {error:storageError}=await client.storage.from('mesa-images').remove(paths)
 if(storageError)throw storageError
 const {error:finishError}=await client.rpc('finish_tabletop_image_cleanup',{p_paths:paths})
 if(finishError)throw finishError
}
