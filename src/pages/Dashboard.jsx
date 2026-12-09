import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {Link, useSearchParams, useNavigate} from 'react-router-dom'
import {ArrowUpRight, BookOpen, CalendarDays, Plus, Shield, Swords} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {Empty, SectionHeading, Spinner, Tag} from '../components/UI'
import Shell from '../components/Shell'
import CharacterCreator from '../components/character/CharacterCreator'
import {supabase} from '../lib/supabase'
import {accountMode} from '../../supabase/functions/_shared/account'
import {errorMessage, shortDate} from '../lib/utils'
import {persistCharacterCreation} from '../lib/character-repository'
import {cacheKey, cacheScope, cacheTime, fetchCached, queryClient} from '../lib/query-cache'
import {campaignCard, characterCard, libraryQuery, pendingCampaignDeletionsQuery} from '../lib/mesa-queries'
import {uploadPrivateAsset} from '../lib/image-upload.js'
import ImageUploadEditor from '../components/ImageUploadEditor'
import PrivateImage from '../components/PrivateImage'
import JoinCampaignModal from '../components/JoinCampaignModal'
import {
  assetsById,
  latestAssets,
  invalidatePrivateAsset,
  peekAssetById,
  peekLatestAsset,
} from '../lib/private-image-cache'

const classNames = {
  combatente: 'Combatente',
  especialista: 'Especialista',
  ocultista: 'Ocultista',
  sobrevivente: 'Sobrevivente',
}
const cardClassName = c => {
  const id = typeof c.class_id === 'string' ? c.class_id.toLocaleLowerCase('pt-BR') : ''
  return classNames[id] ?? 'Sem classe'
}
const cardNex = c => (c.nex != null && Number.isFinite(Number(c.nex)) ? `${Number(c.nex)}%` : '—')

export default function Dashboard() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const {user, account} = useAuth()
  const mode = accountMode(account) === 'mestre' && params.get('modo') !== 'jogador' ? 'mestre' : 'jogador'
  const scope = cacheScope(user, account),
    libraryKey = cacheKey.library(scope, mode)
  const [characters, setCharacters] = useState(() => queryClient.getQueryData(libraryKey)?.characters ?? [])
  const [campaigns, setCampaigns] = useState(() => queryClient.getQueryData(libraryKey)?.campaigns ?? [])
  const [pendingDeletions, setPendingDeletions] = useState([])
  const [joined, setJoined] = useState(() => queryClient.getQueryData(libraryKey)?.joined ?? [])
  const [loading, setLoading] = useState(() => !queryClient.getQueryData(libraryKey))
  const coverIds = useMemo(
    () => (mode === 'mestre' ? campaigns : joined.map(row => row.campaigns).filter(Boolean)).map(row => row.id),
    [campaigns, joined, mode]
  )
  const portraitIds = useMemo(() => characters.map(row => row.portrait_asset_id).filter(Boolean), [characters])
  const [coverAssets, setCoverAssets] = useState(() =>
    Object.fromEntries(coverIds.map(id => [id, peekLatestAsset(user.id, 'campaign_id', id, 'cover')]))
  )
  const [portraitAssets, setPortraitAssets] = useState(() =>
    Object.fromEntries(portraitIds.map(id => [id, peekAssetById(user.id, id)]))
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rules, setRules] = useState('base')
  const [newCover, setNewCover] = useState(null)
  const [joiningCampaign, setJoiningCampaign] = useState(false)
  const request = useRef(0)

  const load = useCallback(
    async (fresh = false) => {
      const version = ++request.current
      const cached = queryClient.getQueryData(cacheKey.library(scope, mode))
      setLoading(!cached)
      setError('')
      if (cached) {
        setCharacters(cached.characters ?? [])
        setCampaigns(cached.campaigns ?? [])
        setJoined(cached.joined ?? [])
      }
      try {
        const [data, pending] = await Promise.all([
          fetchCached(libraryQuery(supabase, scope, user.id, mode), {fresh}),
          mode === 'mestre' ? fetchCached(pendingCampaignDeletionsQuery(supabase, scope)).catch(() => []) : [],
        ])
        if (version !== request.current) return
        if (mode === 'jogador') {
          setCharacters(data.characters ?? [])
          setJoined(data.joined ?? [])
        } else {
          setCampaigns(data.campaigns ?? [])
          setPendingDeletions(pending)
        }
      } catch (e) {
        if (version === request.current) setError(errorMessage(e))
      } finally {
        if (version === request.current) setLoading(false)
      }
    },
    [mode, user.id, scope]
  )
  useEffect(() => {
    void load()
    return () => {
      request.current++
    }
  }, [load])
  useEffect(() => {
    const refresh = () => {
      const updated = queryClient.getQueryState(cacheKey.library(scope, mode))?.dataUpdatedAt ?? 0
      if (!document.hidden && Date.now() - updated >= cacheTime.library) void load(true)
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [load, scope, mode])
  useEffect(() => {
    let subscribed = false,
      active = true
    const table = mode === 'jogador' ? 'characters' : 'campaigns'
    const channel = supabase
      .channel(`mesa-library-${mode}-${user.id}`)
      .on('postgres_changes', {event: '*', schema: 'public', table, filter: `owner_id=eq.${user.id}`}, event => {
        if (!active) return
        if (
          event.eventType !== 'UPDATE' ||
          !event.new?.id ||
          (table === 'characters' && !event.new.sheet_data) ||
          (table === 'campaigns' && !event.new.name)
        ) {
          void load(true)
          return
        }
        const row = table === 'characters' ? characterCard(event.new) : campaignCard(event.new)
        const key = table === 'characters' ? cacheKey.sheet(scope, table, row.id) : cacheKey.campaign(scope, row.id)
        void queryClient.invalidateQueries({queryKey: key, exact: true, refetchType: 'none'})
        const listKey = cacheKey.library(scope, mode)
        queryClient.setQueryData(listKey, old =>
          old
            ? {
                ...old,
                [mode === 'jogador' ? 'characters' : 'campaigns']: (
                  old[mode === 'jogador' ? 'characters' : 'campaigns'] ?? []
                ).map(item => (item.id === row.id && Number(item.revision) <= Number(row.revision) ? row : item)),
              }
            : undefined
        )
        if (mode === 'jogador')
          setCharacters(old =>
            old.map(item => (item.id === row.id && Number(item.revision) <= Number(row.revision) ? row : item))
          )
        else
          setCampaigns(old =>
            old.map(item => (item.id === row.id && Number(item.revision) <= Number(row.revision) ? row : item))
          )
      })
      .subscribe(status => {
        if (active && status === 'SUBSCRIBED') {
          if (subscribed) void load(true)
          subscribed = true
        }
      })
    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [mode, user.id, scope, load])
  useEffect(() => {
    let active = true
    setCoverAssets(
      Object.fromEntries(coverIds.map(id => [id, peekLatestAsset(user.id, 'campaign_id', id, 'cover') ?? null]))
    )
    if (coverIds.length)
      void latestAssets(supabase, user.id, 'campaign_id', coverIds, 'cover')
        .then(rows => {
          if (active) setCoverAssets(rows)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [coverIds, user.id])
  useEffect(() => {
    let active = true
    setPortraitAssets(Object.fromEntries(portraitIds.map(id => [id, peekAssetById(user.id, id) ?? null])))
    if (mode === 'jogador' && portraitIds.length)
      void assetsById(supabase, user.id, portraitIds)
        .then(rows => {
          if (active) setPortraitAssets(rows)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [portraitIds, mode, user.id])

  async function create(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    let created
    try {
      const {data, error} = await supabase
        .from('campaigns')
        .insert({owner_id: user.id, name: name.trim(), description: description.trim(), rule_pack: rules})
        .select('id')
        .single()
      if (error) throw error
      created = data
      queryClient.invalidateQueries({queryKey: cacheKey.library(scope, 'mestre')})
      if (newCover) {
        const blob = newCover.blob
        const reservation = await supabase
          .from('media_assets')
          .insert({
            campaign_id: created.id,
            slot: 'cover',
            mime_type: blob.type,
            byte_size: blob.size,
            visibility: 'target',
          })
          .select('*')
          .single()
        if (reservation.error) throw reservation.error
        try {
          await uploadPrivateAsset(supabase, reservation.data, newCover)
        } catch {
          throw new Error('O envio da capa não foi confirmado. A reserva foi mantida para conferência.')
        }
        invalidatePrivateAsset(null, {column: 'campaign_id', id: created.id, slot: 'cover'})
      }
      setCreating(false)
      setName('')
      setDescription('')
      setRules('base')
      setNewCover(null)
      await load(true)
    } catch (err) {
      if (created) {
        setCreating(false)
        setNewCover(null)
        await load(true)
        setError(
          'Campanha criada, mas a capa não foi concluída: ' +
            errorMessage(err) +
            ' Abra a campanha para conferir antes de tentar novamente.'
        )
      } else setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  async function createCharacter(draft, {verifyOnly = false} = {}) {
    // The database owns UUID generation. A lost response is checked, never blindly retried.
    const id = await persistCharacterCreation(supabase, user.id, draft, {verifyOnly})
    queryClient.invalidateQueries({queryKey: cacheKey.library(scope, 'jogador')})
    navigate(`/personagens/${id}`)
  }
  const isMaster = mode === 'mestre'
  const matching = value => value.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR'))
  const visibleCampaigns = campaigns.filter(c => matching(c.name))
  const visibleCharacters = characters.filter(c => matching(c.name))
  return (
    <Shell mode={mode}>
      <div className={`dashboard-page dashboard-${mode}`}>
        <SectionHeading
          eyebrow="BIBLIOTECA"
          title={isMaster ? 'Campanhas' : 'Personagens'}
          description={
            isMaster
              ? 'Campanhas que você administra.'
              : 'Seu acervo pessoal. As campanhas novas usam estas fichas originais.'
          }
          action={
            <button className="btn btn-accent" disabled={creating} onClick={() => setCreating(true)}>
              <Plus size={17} /> {isMaster ? 'Nova campanha' : 'Novo personagem'}
            </button>
          }
        />
        {error && (
          <div className="notice notice-error" role="alert">
            {error}
          </div>
        )}
        {isMaster &&
          pendingDeletions.map(job => (
            <div className="notice" role="status" key={job.campaign_id}>
              Exclusão de “{job.campaign_name}” ainda em andamento ({job.status}).{' '}
              <Link to={`/campanhas/${job.campaign_id}/excluir`}>Retomar e concluir</Link>
            </div>
          ))}
        {creating && !isMaster && (
          <CharacterCreator
            player={account.display_name}
            onCreate={createCharacter}
            onCancel={() => setCreating(false)}
          />
        )}
        {creating && isMaster && (
          <form onSubmit={create} className="creation-card">
            <div className="creation-head">
              <div>
                <div className="eyebrow">NOVA CAMPANHA</div>
                <h2>Criar campanha</h2>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setCreating(false)
                  setNewCover(null)
                }}
              >
                Cancelar
              </button>
            </div>
            <div className="form-grid">
              <label>
                Nome da campanha
                <input
                  className="form-control"
                  required
                  maxLength={90}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="O segredo de..."
                />
              </label>
              <label>
                Conjunto de regras
                <select className="form-select" value={rules} onChange={e => setRules(e.target.value)}>
                  <option value="base">Ordem Paranormal (base)</option>
                  <option value="base_survival">Base + Sobrevivendo ao Horror</option>
                </select>
              </label>
            </div>
            <label>
              Sinopse (opcional)
              <textarea
                className="form-control"
                rows={3}
                maxLength={1000}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="O que aguarda os jogadores?"
              />
            </label>
            <ImageUploadEditor
              profile="cover"
              label={newCover ? 'Trocar capa selecionada' : 'Selecionar capa (opcional)'}
              disabled={busy}
              onConfirm={setNewCover}
            />
            <small className="image-size-hint">Banner recomendado: 1600 × 900 px (16:9).</small>
            {newCover && (
              <button type="button" className="btn btn-outline" onClick={() => setNewCover(null)}>
                Remover capa selecionada
              </button>
            )}
            <p className="hint">As opções dos livros ainda não estão cadastradas nesta versão.</p>
            <button type="submit" disabled={busy} className="btn btn-accent">
              {busy ? 'Salvando...' : 'Criar campanha'}
            </button>
          </form>
        )}
        {loading ? (
          <Spinner />
        ) : (
          <>
            <div className="library-toolbar">
              <label className="search-label">
                Buscar por nome
                <input
                  type="search"
                  className="form-control"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={isMaster ? 'Buscar campanha' : 'Buscar personagem'}
                />
              </label>
              <span className="result-count">
                {isMaster ? visibleCampaigns.length : visibleCharacters.length}{' '}
                {isMaster
                  ? visibleCampaigns.length === 1
                    ? 'campanha'
                    : 'campanhas'
                  : visibleCharacters.length === 1
                    ? 'personagem'
                    : 'personagens'}
              </span>
            </div>
            {search && !(isMaster ? visibleCampaigns.length : visibleCharacters.length) && (
              <p className="panel-placeholder" role="status">
                Nenhum resultado para esta busca.
              </p>
            )}
            {isMaster ? (
              campaigns.length ? (
                <div className="card-grid campaign-cards">
                  {visibleCampaigns.map((c, index) => (
                    <CampaignLibraryCard
                      key={c.id}
                      campaign={c}
                      asset={coverAssets[c.id]}
                      eager={index < 4}
                      master={account?.display_name}
                    />
                  ))}
                </div>
              ) : (
                <Empty
                  icon={Swords}
                  title="Nenhuma campanha"
                  description="Crie uma campanha para convidar jogadores e começar a organizar sua história."
                  action={
                    <button className="btn btn-accent" onClick={() => setCreating(true)}>
                      <Plus size={17} /> Criar campanha
                    </button>
                  }
                />
              )
            ) : characters.length ? (
              <div className="card-grid">
                {visibleCharacters.map((c, index) => (
                  <Link
                    to={`/personagens/${c.id}`}
                    key={c.id}
                    className="item-card character-library-card folder-card"
                    style={{'--deal-i': index}}
                    title={c.concept || undefined}
                    aria-label={`Abrir ficha de ${c.name}`}
                  >
                    <div className="item-art portrait-placeholder">
                      {portraitAssets[c.portrait_asset_id] ? (
                        <PrivateImage
                          asset={portraitAssets[c.portrait_asset_id]}
                          compact
                          mediaScope="personal"
                          variant="portrait"
                          className="library-portrait-image"
                          alt={'Retrato de ' + c.name}
                          loading={index < 4 ? 'eager' : 'lazy'}
                          fetchPriority={index < 2 ? 'high' : undefined}
                          fallback={
                            <span aria-label="Carregando retrato">{c.name.slice(0, 1).toLocaleUpperCase('pt-BR')}</span>
                          }
                        />
                      ) : (
                        <span aria-label="Sem retrato">{c.name.slice(0, 1).toLocaleUpperCase('pt-BR')}</span>
                      )}
                    </div>
                    <div className="item-body">
                      <span className="folder-label">Agente</span>
                      <h2>{c.name}</h2>
                      <span className="folder-field">NEX: {cardNex(c)}</span>
                      <span className="folder-field">
                        Classe: <b>{cardClassName(c)}</b>
                      </span>
                      <span className="item-meta" title={`Criado em ${shortDate(c.created_at)}`}>
                        <Tag>{c.ruleset === 'base_survival' ? 'BASE + SUPLEMENTO' : 'LIVRO BÁSICO'}</Tag>
                        <CalendarDays size={12} />
                        {shortDate(c.created_at)}
                      </span>
                      <span className="item-cta" aria-hidden="true">
                        <ArrowUpRight size={16} />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <Empty
                icon={BookOpen}
                title="Nenhum personagem"
                description="Crie quantos personagens quiser. Os originais ficam sempre na sua biblioteca."
                action={
                  <button className="btn btn-accent" onClick={() => setCreating(true)}>
                    <Plus size={17} /> Criar personagem
                  </button>
                }
              />
            )}
            {!isMaster && (
              <>
                <div className="subsection-title margin-top">
                  <div>
                    <span className="eyebrow">MESAS ATIVAS</span>
                    <h2>Campanhas em que você joga</h2>
                  </div>
                </div>
                {joined.length ? (
                  <div className="card-grid campaign-cards">
                    {joined.map(
                      (j, index) =>
                        j.campaigns && (
                          <CampaignLibraryCard
                            key={j.campaign_id}
                            campaign={j.campaigns}
                            asset={coverAssets[j.campaign_id]}
                            eager={index < 4}
                            player
                          />
                        )
                    )}
                  </div>
                ) : (
                  <div className="hint-box">
                    <Shield size={19} /> Ainda não participa de campanhas. O mestre poderá te enviar um link de convite.
                  </div>
                )}
                {account?.role === 'player' && (
                  <div className="join-campaign-action">
                    <button type="button" className="btn btn-accent" onClick={() => setJoiningCampaign(true)}>
                      <Plus size={17} /> Entrar em campanha
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
        {joiningCampaign && (
          <JoinCampaignModal
            joinedCampaignIds={joined.map(j => j.campaign_id)}
            onClose={() => setJoiningCampaign(false)}
          />
        )}
      </div>
    </Shell>
  )
}

function CampaignThumb({asset, eager, campaignId}) {
  return (
    <div className="item-art campaign-cover" aria-hidden="true">
      <PrivateImage
        asset={asset}
        compact
        mediaScope={'campaign:' + campaignId}
        variant="cover"
        className="campaign-thumb-image"
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        fallback={<span>SEM CAPA</span>}
      />
    </div>
  )
}

const campaignStatus = status => (status === 'archived' ? 'Arquivada' : status === 'active' ? 'Ativa' : 'Em preparação')

function CampaignLibraryCard({campaign, asset, eager, player = false, master}) {
  return (
    <article className="item-card campaign-library-card folder-card" title={campaign.description || undefined}>
      <Link className="campaign-card-main" to={`/campanhas/${campaign.id}`}>
        <CampaignThumb asset={asset} eager={eager} campaignId={campaign.id} />
        <div className="item-body">
          <span className="folder-label">Campanha</span>
          <h2>{campaign.name}</h2>
          <span className="folder-field">
            Status: <b>{campaignStatus(campaign.status)}</b>
          </span>
          {master && (
            <span className="folder-field">
              Mestre: <b>{master}</b>
            </span>
          )}
          <span className="folder-field">
            Regras: <b>{campaign.rule_pack === 'base_survival' ? 'Base + Sobrevivendo ao Horror' : 'Livro básico'}</b>
          </span>
          <span className="item-meta">
            <BookOpen size={12} />
            Criada em {shortDate(campaign.created_at)}
          </span>
          <span className="item-cta">
            {player ? 'Abrir campanha' : 'Abrir Central do Mestre'} <ArrowUpRight size={15} />
          </span>
        </div>
      </Link>
      {player && (
        <Link className="campaign-tabletop-link" to={`/campanhas/${campaign.id}/tabletop`}>
          Abrir Tabletop <ArrowUpRight size={15} />
        </Link>
      )}
    </article>
  )
}
