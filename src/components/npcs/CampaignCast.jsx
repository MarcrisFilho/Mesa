import {useEffect, useRef, useState} from 'react'
import {Link} from 'react-router-dom'
import {FileJson, Feather, Plus, ScrollText, UserMinus, Trash2, UsersRound, VenetianMask} from 'lucide-react'
import {Modal} from '../UI'
import CastCard, {CastPortrait, CastResources} from './CastCard'
import NarrativeNpcPanel from './NarrativeNpcPanel'
import NpcFolders from './NpcFolders'
import {useNpcFolders} from './useNpcFolders'
import {FullNpcCreator, removeFullNpc} from './FullNpcPanel'
import CampaignImport from './CampaignImport'
import {useAuth} from '../../context/AuthContext'
import {supabase} from '../../lib/supabase'
import {usePrivateAssets} from '../usePrivateAssets.js'
import {campaignMediaScope} from '../../lib/private-image-cache'
import './campaign-cast.css'

const portraitOf = row => row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id
const resourceKeys = [
  ['pv', 'PV'],
  ['pe', 'PE'],
  ['sanidade', 'SAN'],
]

function sheetStats(sheet, resourceMax, manualResource) {
  return resourceKeys.map(([key, label]) => [
    key,
    label,
    manualResource(sheet?.resources?.[key]?.current) ?? null,
    manualResource(resourceMax(sheet, key)) ?? null,
  ])
}
const nexOf = sheet => {
  const nex = sheet?.identity?.nex
  const value = typeof nex === 'object' ? nex?.value : nex
  return value != null && value !== '' ? `NEX ${value}%` : null
}

function ColumnHead({icon: Icon, title, count, children}) {
  return (
    <header className="cast-head">
      <h2>
        <Icon size={16} aria-hidden="true" />
        {title}
        <span className="cast-count">{count}</span>
      </h2>
      {children}
    </header>
  )
}

// Aba Personagens da Central do Mestre: jogadores (1/3) e NPCs (2/3, metade
// com ficha e metade sem ficha), com um único botão de criar NPC.
export default function CampaignCast({
  campaignId,
  scope,
  players,
  npcs,
  members,
  busy,
  createRequest,
  resourceMax,
  manualResource,
  onRemovePlayer,
  onChanged,
}) {
  const {user} = useAuth()
  const [choosing, setChoosing] = useState(false),
    [creatingFull, setCreatingFull] = useState(false),
    [narrativeRequest, setNarrativeRequest] = useState(0),
    [npcBusy, setNpcBusy] = useState(false),
    [error, setError] = useState(''),
    [importing, setImporting] = useState(false),
    [importNotice, setImportNotice] = useState(''),
    [narrativeKey, setNarrativeKey] = useState(0)
  const lastRequest = useRef(createRequest),
    creatorRef = useRef(null)
  useEffect(() => {
    if (createRequest !== lastRequest.current) {
      lastRequest.current = createRequest
      setChoosing(true)
    }
  }, [createRequest])
  useEffect(() => {
    if (creatingFull) creatorRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'})
  }, [creatingFull])
  const portraits = usePrivateAssets(supabase, user.id, [...players, ...npcs].map(portraitOf))
  const campaignScope = campaignMediaScope(campaignId)
  const folders = useNpcFolders(campaignId, scope, setError)

  function pick(kind) {
    setChoosing(false)
    if (kind === 'full') setCreatingFull(true)
    else setNarrativeRequest(value => value + 1)
  }
  async function removeNpc(row) {
    if (!window.confirm(`Remover “${row.name}” desta campanha? A ficha pessoal original, se existir, será mantida.`))
      return
    setNpcBusy(true)
    setError('')
    try {
      await removeFullNpc(campaignId, row)
      await onChanged()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setNpcBusy(false)
    }
  }

  const renderFull = row => (
    <CastCard
      key={row.id}
      tone="full"
      title={row.name}
      badge={nexOf(row.sheet_data)}
      portrait={
        <CastPortrait
          asset={portraits[portraitOf(row)]}
          mediaScope={'campaign:' + campaignId + ':npc:' + row.id}
          name={row.name}
        />
      }
      meta={<span>{row.sheet_data?.identity?.class?.label ?? 'Ficha completa'}</span>}
      actions={
        <>
          <Link className="btn btn-outline btn-sm" to={`/campanhas/${campaignId}/fichas/${row.id}`}>
            Abrir ficha
          </Link>
          <button
            type="button"
            className="btn btn-danger-outline btn-sm cast-icon-btn"
            disabled={npcBusy}
            title={`Remover ${row.name}`}
            aria-label={`Remover ${row.name}`}
            onClick={() => void removeNpc(row)}
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </>
      }
    >
      <CastResources stats={sheetStats(row.sheet_data, resourceMax, manualResource)} />
    </CastCard>
  )

  return (
    <>
      {creatingFull && (
        <div className="cast-creator-wrap" ref={creatorRef}>
          <FullNpcCreator
            campaignId={campaignId}
            scope={scope}
            onChanged={onChanged}
            onClose={() => setCreatingFull(false)}
          />
        </div>
      )}
      <div className="cast-board">
        <section className="cast-column cast-players" aria-label="Personagens dos jogadores">
          <ColumnHead icon={UsersRound} title="Jogadores" count={players.length} />
          <div className="cast-list">
            {players.length ? (
              players.map(e => {
                const player = e.link_error ?? members.find(m => m.user_id === e.owner_id)?.display_name
                const legacy = e.link_state === 'legacy'
                return (
                  <CastCard
                    key={e.id}
                    tone="player"
                    title={e.name}
                    badge={nexOf(e.sheet_data)}
                    portrait={
                      <CastPortrait asset={portraits[portraitOf(e)]} mediaScope={campaignScope} name={e.name} />
                    }
                    meta={
                      <>
                        <span>{player ?? 'Jogador'}</span>
                        <span>
                          {legacy
                            ? 'Cópia antiga · reconciliação pendente'
                            : (e.sheet_data?.identity?.class?.label ?? 'Classe não informada')}
                        </span>
                      </>
                    }
                    actions={
                      <>
                        <Link className="btn btn-outline btn-sm" to={`/campanhas/${campaignId}/fichas/${e.id}`}>
                          Abrir ficha
                        </Link>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm cast-icon-btn"
                          disabled={busy || e.link_state !== 'live'}
                          title={
                            e.link_state !== 'live' ? 'Reconcilie a cópia antes de remover' : 'Remover da campanha'
                          }
                          aria-label={`Remover ${e.name} da campanha`}
                          onClick={() => onRemovePlayer(e)}
                        >
                          <UserMinus size={14} aria-hidden="true" />
                        </button>
                      </>
                    }
                  >
                    <CastResources stats={sheetStats(e.sheet_data, resourceMax, manualResource)} />
                  </CastCard>
                )
              })
            ) : (
              <div className="cast-empty">
                <UsersRound size={22} strokeWidth={1.5} aria-hidden="true" />
                <p>Nenhuma ficha vinculada. O jogador escolhe uma ficha pessoal ao aceitar o convite.</p>
              </div>
            )}
          </div>
        </section>

        <section className="cast-npcs" aria-label="NPCs da campanha">
          <header className="cast-npcs-head">
            <div>
              <span className="eyebrow">ELENCO DO MESTRE</span>
              <h2>
                <VenetianMask size={18} aria-hidden="true" /> NPCs
              </h2>
            </div>
            <div className="cast-npcs-actions">
              <button
                type="button"
                className="btn btn-outline cast-create"
                onClick={() => {
                  setImportNotice('')
                  setImporting(true)
                }}
              >
                <FileJson size={16} aria-hidden="true" /> Importar JSON
              </button>
              <button type="button" className="btn btn-accent cast-create" onClick={() => setChoosing(true)}>
                <Plus size={17} aria-hidden="true" /> Criar NPC
              </button>
            </div>
          </header>
          {importNotice && (
            <p className="notice notice-success campaign-import-notice" role="status">
              {importNotice}
            </p>
          )}
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
          <NarrativeNpcPanel key={narrativeKey} campaignId={campaignId} scope={scope} createRequest={narrativeRequest}>
            {(narratives, renderNarrative) => (
              <NpcFolders
                store={folders}
                entries={[
                  ...npcs.map(row => ({kind: 'full', id: row.id, name: row.name, row})),
                  ...narratives.map(row => ({kind: 'narrative', id: row.id, name: row.name, row})),
                ]}
                renderCard={entry => (entry.kind === 'full' ? renderFull(entry.row) : renderNarrative(entry.row))}
                renderLoose={(loose, wrap) => {
                  const full = loose.filter(entry => entry.kind === 'full')
                  const narrative = loose.filter(entry => entry.kind === 'narrative')
                  return (
                    <div className="cast-npc-split">
                      <section className="cast-column" aria-label="NPCs com ficha">
                        <ColumnHead icon={ScrollText} title="Com ficha" count={full.length} />
                        <div className="cast-list">
                          {full.map(wrap)}
                          {!npcs.length && (
                            <div className="cast-empty">
                              <ScrollText size={22} strokeWidth={1.5} aria-hidden="true" />
                              <p>Aliados e antagonistas com atributos, perícias e combate.</p>
                            </div>
                          )}
                        </div>
                      </section>
                      <section className="cast-column" aria-label="NPCs sem ficha">
                        <ColumnHead icon={Feather} title="Sem ficha" count={narrative.length} />
                        <div className="cast-npc-list">
                          {narrative.map(wrap)}
                          {!narratives.length && (
                            <div className="cast-empty">
                              <Feather size={22} strokeWidth={1.5} aria-hidden="true" />
                              <p>Figurantes, contatos e testemunhas. Só nome, imagens e suas anotações.</p>
                            </div>
                          )}
                        </div>
                      </section>
                    </div>
                  )
                }}
              />
            )}
          </NarrativeNpcPanel>
        </section>
      </div>

      {importing && (
        <CampaignImport
          campaignId={campaignId}
          scope={scope}
          existing={[...players, ...npcs].map(row => row.name)}
          onClose={() => setImporting(false)}
          onDone={async message => {
            setImporting(false)
            setImportNotice(message)
            setNarrativeKey(value => value + 1)
            await onChanged()
          }}
        />
      )}
      {choosing && (
        <Modal onClose={() => setChoosing(false)} ariaLabel="Escolher tipo de NPC">
          <div className="edit-dialog cast-choice-dialog">
            <header className="cast-dialog-head">
              <div>
                <div className="eyebrow">NOVO NPC</div>
                <h2>Que tipo de NPC?</h2>
              </div>
              <button type="button" className="btn btn-outline" onClick={() => setChoosing(false)}>
                Fechar
              </button>
            </header>
            <div className="cast-choices">
              <button type="button" className="cast-choice" onClick={() => pick('full')} autoFocus>
                <ScrollText size={30} strokeWidth={1.4} aria-hidden="true" />
                <strong>Com ficha</strong>
                <span>Atributos, classe, origem, perícias e combate. Passa pela criação completa de personagem.</span>
                <em>Para aliados e antagonistas</em>
              </button>
              <button type="button" className="cast-choice" onClick={() => pick('narrative')}>
                <Feather size={30} strokeWidth={1.4} aria-hidden="true" />
                <strong>Sem ficha</strong>
                <span>Só nome, foto de perfil, token e suas anotações. Pronto em segundos.</span>
                <em>Para figurantes e contatos</em>
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
