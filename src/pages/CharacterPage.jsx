import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Save, Trash2, UserRound } from 'lucide-react'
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
    setLoading(true); setError(''); setCharacter(null)
    try {
      const { data, error } = await supabase.from('characters').select('*').eq('id', id).eq('owner_id', user.id).single()
      if (error) throw error
      setCharacter(data); setName(data.name); setConcept(data.concept || '')
    } catch (err) { setError(errorMessage(err)) } finally { setLoading(false) }
  }, [id, user.id])
  useEffect(() => { load() }, [load])
  async function save(e) {
    e.preventDefault(); setBusy(true); setMessage(''); setError('')
    try {
      const { error } = await supabase.from('characters').update({ name: name.trim(), concept: concept.trim() }).eq('id', id).eq('owner_id', user.id).select('id').single()
      if (error) setError(errorMessage(error)); else { setMessage('Personagem atualizado.'); await load() }
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!window.confirm('Excluir este personagem pessoal? Cópias já vinculadas a campanhas não serão apagadas.')) return
    setBusy(true); setError('')
    try {
      const { error } = await supabase.from('characters').delete().eq('id', id).eq('owner_id', user.id).select('id').single()
      if (error) throw error
      navigate('/app?modo=jogador')
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  return <Shell mode="jogador"><Link className="back-link" to="/app?modo=jogador"><ArrowLeft size={16}/> Voltar aos personagens</Link>{loading ? <Spinner /> : character ? <><SectionHeading eyebrow="PERSONAGEM PESSOAL" title={character.name} description="Este é o original. A campanha recebe uma cópia separada, editável pelo mestre." action={<Tag accent>{character.ruleset === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag>}/><div className="split-grid"><form onSubmit={save} className="creation-card character-sheet"><div className="creation-head"><div className="eyebrow">IDENTIDADE</div><UserRound size={22}/></div><label>Nome<input required maxLength={90} className="form-control" value={name} onChange={e => setName(e.target.value)}/></label><label>Descrição e histórico<textarea rows={6} maxLength={1000} className="form-control" value={concept} onChange={e => setConcept(e.target.value)}/></label>{error && <div className="notice notice-error" role="alert">{error}</div>}{message && <div className="notice notice-success" role="status">{message}</div>}<div className="btn-row"><button type="submit" disabled={busy} className="btn btn-accent"><Save size={16}/> Salvar</button><button type="button" disabled={busy} onClick={remove} className="btn btn-danger-outline"><Trash2 size={16}/> Excluir original</button></div></form><aside className="info-panel"><div className="eyebrow">REGISTRO PESSOAL</div><h2>Sobre esta ficha</h2><dl><dt>Conjunto de regras</dt><dd>{character.ruleset === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico'}</dd><dt>Propriedade</dt><dd>Original da sua biblioteca</dd></dl><p>Editar ou excluir este original não altera as cópias vinculadas a campanhas.</p></aside></div></> : <div className="notice notice-error" role="alert">{error || 'Personagem não encontrado.'}</div>}</Shell>
}
