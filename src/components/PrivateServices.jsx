import {useEffect,useState} from 'react'
import {QueryClientProvider} from '@tanstack/react-query'
import {queryClient,setQueryIdentity} from '../lib/query-cache'
import {Spinner} from './UI'
import ResourceNotifications from './ResourceNotifications'
import SheetSaveNotices from './SheetSaveNotices'

export default function PrivateServices({scope,children}){
 const [ready,setReady]=useState('')
 useEffect(()=>{
  setQueryIdentity(scope);setReady(scope)
  return()=>setQueryIdentity('')
 },[scope])
 if(ready!==scope)return <Spinner text="Preparando dados..."/>
 return <QueryClientProvider client={queryClient}>{children}<ResourceNotifications/><SheetSaveNotices scope={scope}/></QueryClientProvider>
}
