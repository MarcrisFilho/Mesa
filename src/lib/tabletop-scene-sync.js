export function createSceneRequestGate(){
 let latest=0
 return {next:()=>++latest,isCurrent:request=>request===latest,invalidate:()=>{latest++}}
}

export async function readActiveSceneId(client,campaignId){
 const {data,error}=await client.from('tabletop_scenes').select('id').eq('campaign_id',campaignId).eq('status','active').maybeSingle()
 if(error)throw error
 return data?.id??''
}

export function subscribeSceneChanges(client,{campaignId,userId,master,onChange,onStatus}){
 const channel=client.channel('mesa-scenes-'+campaignId+'-'+userId,{config:{postgres_changes_options:{wait:true}}})
 channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'campaigns',filter:'id=eq.'+campaignId},onChange)
 channel.on('postgres_changes',{event:'UPDATE',schema:'public',table:'tabletop_scenes',filter:'campaign_id=eq.'+campaignId},onChange)
 if(master)channel.on('postgres_changes',{event:'INSERT',schema:'public',table:'tabletop_scenes',filter:'campaign_id=eq.'+campaignId},onChange)
 channel.subscribe(onStatus)
 return ()=>client.removeChannel(channel)
}
