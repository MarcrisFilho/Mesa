const near=(a,b)=>Math.abs(Number(a)-Number(b))<0.00001

export async function persistTokenMove(client,token,origin,destination,commandId){
 const send=async revision=>{
  const {data,error}=await client.rpc('move_tabletop_token',{
   p_token:token.id,p_x:destination.x,p_y:destination.y,p_revision:revision,p_command:commandId
  })
  if(error)throw error
  return data
 }
 try{return {row:await send(token.revision),conflict:false}}
 catch(error){
  if(!/Token revision changed/i.test(error.message??''))throw error
  const {data:latest,error:readError}=await client.from('tabletop_tokens').select('*').eq('id',token.id).maybeSingle()
  if(readError)throw readError
  if(!latest)throw new Error('Token indisponível')
  if(!near(latest.x,origin.x)||!near(latest.y,origin.y))return {row:latest,conflict:true}
  try{return {row:await send(latest.revision),conflict:false}}
  catch(retryError){
   if(!/Token revision changed/i.test(retryError.message??''))throw retryError
   const {data:current,error:currentError}=await client.from('tabletop_tokens').select('*').eq('id',token.id).maybeSingle()
   if(currentError)throw currentError
   if(!current)throw new Error('Token indisponível')
   return {row:current,conflict:true}
  }
 }
}
