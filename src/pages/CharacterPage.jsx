import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, Save, Trash2, UserRound } from 'lucide-react'
import Shell from '../components/Shell'
import { SectionHeading, Spinner, Tag } from '../components/UI'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { errorMessage } from '../lib/utils'

export default function CharacterPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [character, setCharacter] = useState(null)
  const [name, setName] = useState('')
  const [concept, setConcept] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('characters').select('*').eq('id', id).eq('owner_id', user.id).single()
    if (error) setError(errorMessage(error))
    else { setCharacter(data); setName(data.name); setConcept(data.concept || '') }
    setLoading(false)
  }, [id, user.id])
  useEffect(() => { load() }, [load])
  async function save(e) {
    e.preventDefault(); setBusy(true); setMessage(''); setError('')
    const { error } = await supabase.from('characters').update({ name: name.trim(), concept: concept.trim() }).eq('id', id).eq('owner_id', user.id)
    if (error) setError(errorMessage(error)); else { setMessage('Personagem atualizado.'); await load() }
    setBusy(false)
  }
  async function remove() {
    if (!window.confirm('Excluir este personagem pessoal? Cópias já vinculadas a campanhas não serão apagadas.')) return
    const { error } = await supabase.from('characters').delete().eq('id', id).eq('owner_id', user.id)
    if (error) setError(errorMessage(error)); else navigate('/app?modo=jogador')
  }
  return <Shell mode="jogador"><Link className="back-link" to="/app?modo=jogador"><ArrowLeft size={16}/> Voltar aos personagens</Link>{loading ? <Spinner /> : character ? <><SectionHeading eyebrow="PERSONAGEM PESSOAL" title={character.name} description="Este é o original. A campanha recebe uma cópia separada, editável pelo mestre." action={<Tag accent>{character.ruleset === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag>}/><div className="split-grid"><form onSubmit={save} className="creation-card"><div className="creation-head"><div className="eyebrow">IDENTIDADE</div><UserRound size={22}/></div><label>Nome<input required maxLength={90} className="form-control" value={name} onChange={e => setName(e.target.value)}/></label><label>Conceito e história<textarea rows={6} maxLength={1000} className="form-control" value={concept} onChange={e => setConcept(e.target.value)}/></label>{error && <div className="notice notice-error">{error}</div>}{message && <div className="notice notice-success">{message}</div>}<div className="btn-row"><button type="submit" disabled={busy} className="btn btn-accent"><Save size={16}/> Salvar</button><button type="button" onClick={remove} className="btn btn-danger-outline"><Trash2 size={16}/> Excluir original</button></div></form><div className="info-panel"><BookOpen size={28}/><h2>Construtor completo</h2><p>As abas de atributos, origens, classes, trilhas, perícias, poderes, rituais e equipamentos serão adicionadas após catalogarmos as regras e os pré-requisitos autorizados.</p><p>Nenhuma regra oficial está sendo inventada nesta primeira versão.</p></div></div></> : <div className="notice notice-error">{error || 'Personagem não encontrado.'}</div>}</Shell>
}
