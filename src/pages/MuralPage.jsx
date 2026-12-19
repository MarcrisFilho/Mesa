import {useEffect} from 'react'
import {Link, useParams} from 'react-router-dom'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import MuralApp from '../mural/MuralApp.jsx'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Janela do mural. Não monta a Central nem o Tabletop: só a sessão e o próprio mural.
export default function MuralPage() {
  const {id} = useParams()
  const {user} = useAuth()
  useEffect(() => {
    document.documentElement.classList.add('is-mural')
    return () => document.documentElement.classList.remove('is-mural')
  }, [])
  if (!UUID.test(id) || !user)
    return (
      <main className="page">
        <p>Campanha não encontrada.</p>
        <Link to="/">Voltar ao início</Link>
      </main>
    )
  return <MuralApp key={id + user.id} client={supabase} user={user} campaignId={id} />
}
