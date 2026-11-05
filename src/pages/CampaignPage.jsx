import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, BookOpen, Check, ClipboardCopy, HeartPulse, Lock, Plus, Save, Shield, Swords, UserRound, Users } from 'lucide-react'
import Shell from '../components/Shell'
import { Empty, Modal, SectionHeading, Spinner, Tag } from '../components/UI'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { errorMessage, inviteUrl, manualResource, shortDate } from '../lib/utils'

export default function CampaignPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [campaign, setCampaign] = useState(null)
  const [entities, setEntities] = useState([])
  const [members, setMembers] = useState([])
  const [invites, setInvites] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(null)
  const [newEntity, setNewEntity] = useState(false)
  const [entityName, setEntityName] = useState('')
  const [entityKind, setEntityKind] = useState('npc')
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState({ name: '', notes: '', pvCurrent: '', pvMax: '' })
  const isMaster = campaign?.owner_id === user.id
  const mode = isMaster ? 'mestre' : 'jogador'

  const load = useCallback(async () => {
    setLoading(true); setError(''); setCampaign(null); setEntities([]); setInvites([]); setMembers([])
    try {
      const c = await supabase.from('campaigns').select('*').eq('id', id).single()
      if (c.error) throw c.error
      const master = c.data.owner_id === user.id
      const query = [supabase.from('campaign_characters').select('*').eq('campaign_id', id).order('created_at', { ascending: true })]
      if (master) {
        query.push(supabase.from('campaign_invites').select('*').eq('campaign_id', id).order('created_at', { ascending: false }))
        query.push(supabase.from('campaign_members').select('*').eq('campaign_id', id).order('joined_at', { ascending: true }))
      }
      const results = await Promise.all(query)
      for (const result of results) if (result.error) throw result.error
      setCampaign(c.data)
      setEntities(results[0].data ?? [])
      if (master) { setInvites(results[1].data ?? []); setMembers(results[2].data ?? []) }
    } catch (err) { setError(errorMessage(err)) } finally { setLoading(false) }
  }, [id, user.id])
  useEffect(() => { load() }, [load])

  async function invite() {
    setBusy(true); setNotice(''); setError('')
    try {
      const { data, error } = await supabase.from('campaign_invites').insert({ campaign_id: id, created_by: user.id }).select().single()
      if (error) throw error
      setNotice('Convite gerado. Copie o link abaixo para enviar ao jogador.')
      setInvites(previous => [data, ...previous])
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  async function copy(code) {
    try { await navigator.clipboard.writeText(inviteUrl(code)); setCopied(code) }
    catch { setError('Não foi possível copiar. Selecione o link e copie manualmente.') }
  }
  async function toggleInvite(row) {
    setBusy(true); setError('')
    try {
      const { error } = await supabase.from('campaign_invites').update({ is_active: !row.is_active }).eq('id', row.id).select('id').single()
      if (error) setError(errorMessage(error)); else await load()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  async function createEntity(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const { error } = await supabase.from('campaign_characters').insert({ campaign_id: id, kind: entityKind, name: entityName.trim(), notes: '', sheet_data: {} })
      if (error) setError(errorMessage(error)); else { setEntityName(''); setNewEntity(false); await load() }
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  function beginEdit(entity) {
    const pv = entity.sheet_data?.resources?.pv || {}
    setEditing(entity.id)
    setDraft({ name: entity.name, notes: entity.notes || '', pvCurrent: manualResource(pv.current) ?? '', pvMax: manualResource(pv.max) ?? '' })
  }
  async function saveEdit(e) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('')
    try {
      const target = entities.find(e => e.id === editing)
      if (!target) { setBusy(false); return }
      const existing = target.sheet_data || {}
      const resources = { ...(existing.resources && typeof existing.resources === 'object' && !Array.isArray(existing.resources) ? existing.resources : {}) }
      if (draft.pvCurrent !== '' || draft.pvMax !== '') {
        resources.pv = { current: draft.pvCurrent === '' ? null : Number(draft.pvCurrent), max: draft.pvMax === '' ? null : Number(draft.pvMax) }
      } else delete resources.pv
      const sheetData = { ...existing, resources }
      const { error } = await supabase.from('campaign_characters').update({ name: draft.name.trim(), notes: draft.notes.trim(), sheet_data: sheetData }).eq('id', editing).eq('campaign_id', id).select('id').single()
      if (error) setError(errorMessage(error)); else { setEditing(null); setNotice('Ficha vinculada atualizada pelo mestre.'); await load() }
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }
  const playerEntities = entities.filter(e => e.kind === 'player_character')
  const others = entities.filter(e => e.kind !== 'player_character')
  return <Shell mode={mode}><Link to={`/app?modo=${mode}`} className="back-link"><ArrowLeft size={16}/> Voltar ao painel</Link>{loading ? <Spinner /> : !campaign ? <div className="notice notice-error" role="alert">{error || 'Campanha não encontrada ou sem permissão.'}</div> : <>
    <SectionHeading eyebrow={isMaster ? 'PAINEL DO MESTRE' : 'MESA DO JOGADOR'} title={campaign.name} description={campaign.description || 'Uma história ainda sem sinopse.'} action={<Tag accent>{campaign.rule_pack === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag>}/>
    {error && !editing && <div className="notice notice-error" role="alert">{error}</div>}{notice && <div className="notice notice-success" role="status">{notice}</div>}
    <div className="stat-grid campaign-stats"><div className="stat-card"><Users className="stat-icon-standalone" size={21}/><span className="stat-value">{isMaster ? members.length : '—'}</span><span className="stat-label">Jogadores na campanha</span></div><div className="stat-card"><UserRound className="stat-icon-standalone" size={21}/><span className="stat-value">{playerEntities.length}</span><span className="stat-label">{isMaster ? 'Fichas de jogadores' : 'Sua ficha vinculada'}</span></div><div className="stat-card spotlight"><div className="eyebrow">STATUS DA MESA</div><div className="stat-highlight">Em preparação</div><p>O tabletop 2D entra na próxima grande etapa.</p></div></div>
    {isMaster && <section className="panel-section"><div className="section-toolbar"><div><span className="eyebrow">TRAGA SEU GRUPO</span><h2>Convites da campanha</h2></div><button className="btn btn-accent" disabled={busy} onClick={invite}><Plus size={16}/> Gerar convite</button></div><div className="hint-box"><Lock size={17}/> Os links são privados, expiram após 7 dias e permitem até 20 usos. Cada jogador vincula um personagem pessoal.</div>{invites.length ? <div className="invites-list">{invites.map(v => <div className="invite-line" key={v.id}><div className="invite-line-body"><div className="inv-code"><input readOnly aria-label="Link de convite" value={inviteUrl(v.invite_code)} onFocus={e => e.target.select()}/></div><small>{!v.is_active ? 'Revogado' : new Date(v.expires_at) <= new Date() ? 'Expirado' : v.uses >= v.max_uses ? 'Esgotado' : 'Ativo'} · {v.uses}/{v.max_uses} usos · Expira em {shortDate(v.expires_at)}</small></div><div className="btn-row"><button title="Copiar link" onClick={() => copy(v.invite_code)} className="btn btn-outline"><>{copied === v.invite_code ? <Check size={16}/> : <ClipboardCopy size={16}/>}</>{copied === v.invite_code ? 'Copiado' : 'Copiar'}</button><button className="btn btn-outline" disabled={busy} onClick={() => toggleInvite(v)}>{v.is_active ? 'Revogar' : 'Reativar'}</button></div></div>)}</div> : <div className="panel-placeholder">Nenhum convite criado. Gere o primeiro e compartilhe com seus jogadores.</div>}</section>}
    <section className="panel-section"><div className="section-toolbar"><div><span className="eyebrow">PERSONAGENS DA HISTÓRIA</span><h2>Fichas vinculadas</h2></div>{isMaster && <button className="btn btn-outline" onClick={() => setNewEntity(!newEntity)}><Plus size={16}/> Criar NPC ou criatura</button>}</div>
      {newEntity && isMaster && <form className="creation-card" onSubmit={createEntity}><div className="form-grid"><label>Nome<input className="form-control" required maxLength={90} value={entityName} onChange={e => setEntityName(e.target.value)}/></label><label>Tipo<select value={entityKind} onChange={e => setEntityKind(e.target.value)} className="form-select"><option value="npc">NPC</option><option value="creature">Criatura / monstro</option><option value="other">Outra entidade</option></select></label></div><div className="btn-row"><button className="btn btn-accent" disabled={busy} type="submit">Criar entidade</button><button className="btn btn-outline" type="button" onClick={() => setNewEntity(false)}>Cancelar</button></div><p className="hint">As fichas completas dessas entidades serão habilitadas após implementar o construtor de regras.</p></form>}
      {playerEntities.length ? <div className="entity-list">{playerEntities.map(e => <div key={e.id} className="entity-row"><div className="entity-mark"><UserRound size={22}/></div><div className="entity-info"><h3>{e.name}</h3><div className="entity-sub">Personagem vinculado · {isMaster ? 'Editável pelo mestre' : 'Controle do mestre'}</div>{manualResource(e.sheet_data?.resources?.pv?.current) != null && <small className="pv-badge"><HeartPulse size={14}/> PV {manualResource(e.sheet_data.resources.pv.current)}/{manualResource(e.sheet_data.resources.pv.max) ?? '?'}</small>}</div>{isMaster && <button className="btn btn-outline" onClick={() => beginEdit(e)}>Editar ficha</button>}</div>)}</div> : <Empty icon={BookOpen} title="Nenhum jogador vinculado" description={isMaster ? 'Envie um convite para que os jogadores escolham seus personagens.' : 'Sua ficha ainda não aparece nesta campanha.'}/>}
      {isMaster && <><div className="subsection-title margin-top"><div><h2>NPCs e criaturas</h2></div></div>{others.length ? <div className="entity-list">{others.map(e => <div className="entity-row" key={e.id}><div className="entity-mark"><Swords size={22}/></div><div className="entity-info"><h3>{e.name}</h3><div className="entity-sub">{e.kind === 'npc' ? 'NPC' : e.kind === 'creature' ? 'Criatura / monstro' : 'Outra entidade'}</div></div><button className="btn btn-outline" onClick={() => beginEdit(e)}>Editar ficha</button></div>)}</div> : <div className="panel-placeholder">Nenhuma entidade criada para esta campanha.</div>}</>}
    </section>
    {isMaster && editing && <Modal onClose={() => setEditing(null)}><form className="edit-dialog" onSubmit={saveEdit} aria-label="Editar ficha de campanha"><div className="eyebrow">CONTROLE DO MESTRE</div><h2>Editar ficha vinculada</h2><p>Essas alterações não modificam o personagem pessoal original.</p><label>Nome<input className="form-control" required maxLength={90} value={draft.name} onChange={e => setDraft(s => ({...s, name: e.target.value}))}/></label><label>Anotações<textarea rows={3} className="form-control" value={draft.notes} onChange={e => setDraft(s => ({...s, notes: e.target.value}))}/></label><div className="form-grid"><label>PV atual (manual)<input className="form-control" type="number" min="0" value={draft.pvCurrent} onChange={e => setDraft(s => ({...s, pvCurrent: e.target.value}))}/></label><label>PV máximo (manual)<input className="form-control" type="number" min="0" value={draft.pvMax} onChange={e => setDraft(s => ({...s, pvMax: e.target.value}))}/></label></div><p className="hint">Os valores são manuais nesta etapa; não representam cálculos validados dos livros.</p>{error && <div className="notice notice-error" role="alert">{error}</div>}<div className="btn-row"><button disabled={busy} className="btn btn-accent"><Save size={16}/> Salvar</button><button className="btn btn-outline" type="button" onClick={() => setEditing(null)}>Cancelar</button></div></form></Modal>}
    <div className="hint-box"><Shield size={17}/> {isMaster ? 'O mestre vê e edita todas as fichas vinculadas. Jogadores não recebem entidades ocultas nesta versão.' : 'Você vê apenas a sua própria ficha vinculada nesta versão. Seus dados pessoais são preservados.'}</div>
  </>}</Shell>
}
