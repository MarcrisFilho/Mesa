import {Link} from 'react-router-dom'
import {
  BookOpen,
  Clapperboard,
  Map as MapIcon,
  MonitorPlay,
  Plus,
  Settings2,
  Skull,
  Swords,
  UserPlus,
  UsersRound,
  Waypoints,
} from 'lucide-react'
import PrivateImage from '../../components/PrivateImage'
import {useAuth} from '../../context/AuthContext'
import {supabase} from '../../lib/supabase'
import {campaignMediaScope} from '../../lib/private-image-cache'
import {muralEnabled} from '../../lib/mural-window.js'
import {usePrivateAssets} from '../../components/usePrivateAssets.js'

export default function MasterDashboard({
  campaignId,
  scenes,
  members,
  sheets,
  creatures,
  busy,
  archived,
  embedded,
  onTab,
  onInvite,
  onNpc,
  onMural,
  onTv,
}) {
  const {user} = useAuth()
  const active = scenes?.find(scene => scene.status === 'active')
  const covers = usePrivateAssets(supabase, user?.id, [active?.cover_asset_id].filter(Boolean))
  const link = (key, label, Icon, value) => (
    <button type="button" className="center-dash-link" onClick={() => onTab(key)}>
      <Icon size={16} aria-hidden="true" />
      <span>{label}</span>
      {value != null && <b>{value}</b>}
      <span aria-hidden="true" className="center-dash-chevron">
        ›
      </span>
    </button>
  )
  return (
    <section className="center-dash" aria-label="Visão geral da sessão">
      <article className="center-dash-scene" data-empty={!active}>
        {active?.cover_asset_id && (
          <PrivateImage
            asset={covers[active.cover_asset_id]}
            mediaScope={campaignMediaScope(campaignId, 'scene:' + active.id)}
            variant="cover"
            className="center-dash-scene-art"
            alt=""
          />
        )}
        <div className="center-dash-scene-text">
          <span className="center-dash-label">{active ? 'Cena ativa' : 'Sem cena ativa'}</span>
          <h2>{active ? active.name : scenes ? 'Nenhuma cena na mesa' : 'Carregando…'}</h2>
          <p>
            {active
              ? active.map_asset_id
                ? 'Os jogadores estão vendo esta cena no Tabletop.'
                : 'Os jogadores veem esta cena, ainda sem mapa.'
              : 'Os jogadores não veem mapa agora. Prepare e ative uma cena em Cenas.'}
          </p>
          <div className="center-dash-actions">
            {active && !embedded && (
              <Link className="btn btn-accent" to={`/campanhas/${campaignId}/tabletop`}>
                <MapIcon size={15} /> Abrir tabletop
              </Link>
            )}
            <button
              type="button"
              className={active ? 'btn btn-outline' : 'btn btn-accent'}
              onClick={() => onTab('scenes')}
            >
              <Clapperboard size={15} /> {active ? 'Trocar cena' : 'Escolher cena'}
            </button>
            {!active && !embedded && (
              <Link className="btn btn-outline" to={`/campanhas/${campaignId}/tabletop`}>
                <MapIcon size={15} /> Abrir tabletop
              </Link>
            )}
          </div>
          <small className="center-dash-note">
            Preparar uma cena não muda o que os jogadores veem. Só “Ativar” na seção Cenas publica a troca.
          </small>
        </div>
      </article>
      <div className="center-dash-groups">
        <div className="center-dash-group">
          <span className="center-dash-label">Preparar sessão</span>
          {link('scenes', 'Organizar cenas', Clapperboard, scenes ? scenes.length : '…')}
          {link('combat', 'Planejar combate', Swords)}
          {link('characters', 'Revisar fichas', UsersRound, sheets)}
          {link('entities', 'Criaturas', Skull, creatures)}
        </div>
        {muralEnabled && (
          <div className="center-dash-group">
            <span className="center-dash-label">Investigação</span>
            <button type="button" className="center-dash-link" onClick={onMural}>
              <Waypoints size={16} aria-hidden="true" />
              <span>Abrir mural</span>
              <span aria-hidden="true" className="center-dash-chevron">
                ›
              </span>
            </button>
            {link('mural', 'Analisar documentos', BookOpen)}
            {link('mural', 'Gerenciar visibilidade', Settings2)}
          </div>
        )}
        {onTv && (
          <div className="center-dash-group">
            <span className="center-dash-label">Sessão presencial</span>
            <button type="button" className="center-dash-link" onClick={onTv}>
              <MonitorPlay size={16} aria-hidden="true" />
              <span>Tela dos jogadores (TV)</span>
              <span aria-hidden="true" className="center-dash-chevron">
                ›
              </span>
            </button>
          </div>
        )}
        <div className="center-dash-group">
          <span className="center-dash-label">Mesa e jogadores</span>
          <button
            type="button"
            className="center-dash-link"
            onClick={() => document.getElementById('center-participants')?.scrollIntoView({behavior: 'smooth'})}
          >
            <UserPlus size={16} aria-hidden="true" />
            <span>Participantes</span>
            <b>{members}</b>
            <span aria-hidden="true" className="center-dash-chevron">
              ›
            </span>
          </button>
          <div className="center-dash-quick" aria-label="Atalhos">
            <button type="button" disabled={busy || archived} onClick={onInvite}>
              <Plus size={14} /> Gerar convite
            </button>
            <button type="button" onClick={onNpc}>
              <UsersRound size={14} /> Criar NPC
            </button>
            <button type="button" onClick={() => onTab('entities')}>
              <Skull size={14} /> Nova criatura
            </button>
            <button type="button" onClick={() => onTab('settings')}>
              <Settings2 size={14} /> Anotações privadas
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
