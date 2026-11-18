import {useEffect,useState} from 'react'
import {QueryClientProvider} from '@tanstack/react-query'
import {queryClient,setQueryIdentity} from '../lib/query-cache'
import {Spinner} from './UI'
import ResourceNotifications from './ResourceNotifications'

export default function PrivateServices({scope,children}){
 const [ready,setReady]=useState(false)
 useEffect(()=>{
  setQueryIdentity(scope);setReady(true)
  return()=>setQueryIdentity('')
 },[scope])
 if(!ready)return <Spinner text="Preparando dados..."/>
 return <QueryClientProvider client={queryClient}>{children}<ResourceNotifications/></QueryClientProvider>
}
