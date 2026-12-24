import {useCallback, useEffect, useRef, useState} from 'react'
import {useNavigate, useParams} from 'react-router-dom'
import Shell from '../components/Shell'
import {Spinner} from '../components/UI'
import CharacterSheet from '../components/character/CharacterSheet'
import LegacyLinkReconciliation from '../components/character/LegacyLinkReconciliation'
import LegacyBackupDownload from '../components/character/LegacyBackupDownload'
import CreatureSheet from '../components/creatures/CreatureSheet'
import {supabase} from '../lib/supabase'
import {useAuth} from '../context/AuthContext'
import {cacheKey, cacheScope, dropCampaignAccess, fetchCached, queryClient} from '../lib/query-cache'
import {campaignQuery, sheetQuery} from '../lib/mesa-queries'
import {prefetchSheetLayout} from '../lib/sheet-layout-preferences'
export function CharacterExperience({
  characterId,
  embeddedCampaignId,
  embedded = false,
  onClose,
  encounterInstance,
  onSaveInstance,
} = {}) {
  const route = useParams(),
    id = characterId ?? route.id,
    campaignId = embeddedCampaignId ?? route.campaignId,
    {user, account} = useAuth(),
    navigate = useNavigate()
  const [row, setRow] = useState(null),
    [master, setMaster] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [generation, setGeneration] = useState(0)
  const request = useRef(0),
    scope = cacheScope(user, account)
  const table = campaignId ? 'campaign_characters' : 'characters'
  const load = useCallback(
    async (fresh = false) => {
      const serial = ++request.current
      setLoading(true)
      setError('')
      try {
        // Ficha pessoal: o layout é lido junto com ela, sem esperar um pelo outro.
        const personalLayout = campaignId ? null : prefetchSheetLayout(supabase, scope, 'character_id', id)
        const link = await fetchCached(sheetQuery(supabase, scope, table, id), {fresh: fresh || Boolean(campaignId)})
        const live = campaignId && link.kind === 'player_character' && link.link_state === 'live'
        const layout = !campaignId
          ? personalLayout
          : link.kind === 'player_character'
            ? prefetchSheetLayout(
                supabase,
                scope,
                live ? 'character_id' : 'campaign_character_id',
                live ? link.source_character_id : link.id
              )
            : null
        const [record, campaign] = await Promise.all([
          live
            ? fetchCached(sheetQuery(supabase, scope, 'characters', link.source_character_id), {fresh})
            : Promise.resolve(link),
          campaignId ? fetchCached(campaignQuery(supabase, scope, campaignId), {fresh: true}) : Promise.resolve(null),
          layout,
        ])
        let isMaster = false
        if (campaignId) {
          if (link.campaign_id !== campaignId || (live && record.owner_id !== link.owner_id))
            throw new Error('Ficha não pertence a esta campanha.')
          isMaster = campaign.owner_id === user.id && ['admin', 'master'].includes(account?.role)
        } else if (record.owner_id !== user.id) throw new Error('Personagem indisponível.')
        if (serial !== request.current) return
        setRow({...record, liveLink: live, linkId: live ? link.id : null})
        setMaster(isMaster)
        setGeneration(g => g + 1)
      } catch (e) {
        if (serial === request.current) {
          if (campaignId) dropCampaignAccess(scope, campaignId, user.id)
          else queryClient.removeQueries({queryKey: cacheKey.sheet(scope, table, id), exact: true})
          setError(e.message)
          setRow(null)
        }
      } finally {
        if (serial === request.current) setLoading(false)
      }
    },
    [table, id, campaignId, user.id, account?.role, scope]
  )
  useEffect(() => {
    void load()
    return () => {
      request.current++
    }
  }, [load])
  const content = loading ? (
    <Spinner />
  ) : row ? (
    <>
      {row.preserved_from_campaign_id && (
        <div className="notice" role="status">
          Ficha preservada de uma campanha excluída. A versão pessoal anterior continua independente.
          {row.preserved_campaign_notes && (
            <details>
              <summary>Observações preservadas da campanha</summary>
              <p style={{whiteSpace: 'pre-wrap'}}>{row.preserved_campaign_notes}</p>
            </details>
          )}
        </div>
      )}
      {campaignId && row.kind === 'player_character' && !row.liveLink && (
        <LegacyLinkReconciliation link={row} onConverted={() => load(true)} />
      )}{' '}
      {(row.liveLink || !campaignId) && <LegacyBackupDownload linkId={row.linkId} characterId={row.id} />}{' '}
      {row.kind === 'creature' ? (
        <CreatureSheet
          key={`${row.id}:${generation}`}
          row={row}
          client={supabase}
          editable={master && !encounterInstance}
          campaignId={campaignId}
          embedded={embedded}
          encounterInstance={master ? encounterInstance : undefined}
          onSaveInstance={onSaveInstance}
        />
      ) : (
        <CharacterSheet
          key={`${row.id}:${generation}`}
          row={row}
          table={row.liveLink ? 'characters' : table}
          client={supabase}
          editable={master || row.owner_id === user.id}
          canAct={master || row.owner_id === user.id}
          campaignId={campaignId}
          campaignMaster={master}
          equipmentMaster={master || (!campaignId && ['admin', 'master'].includes(account?.role))}
          backTo={campaignId ? `/campanhas/${campaignId}` : '/app?modo=jogador'}
          onBack={embedded ? onClose : undefined}
          layoutContext={
            !campaignId || row.liveLink || row.kind === 'player_character' ? (embedded ? 'window' : 'full') : undefined
          }
          onReload={() => load(true)}
          onDeleted={embedded ? onClose : () => navigate('/app?modo=jogador')}
        />
      )}
    </>
  ) : (
    <div className="notice notice-error" role="alert">
      {error || 'Ficha indisponível.'}
      <button className="btn btn-outline" onClick={() => load(true)}>
        Tentar novamente
      </button>
    </div>
  )
  return embedded ? content : <Shell mode={master ? 'mestre' : 'jogador'}>{content}</Shell>
}
export default CharacterExperience
