import {createCharacterRepository} from './character-repository.js'
import {cacheKey, cacheTime, fetchCached, guardedQuery, queryClient, revisionedQuery} from './query-cache.js'
import {hydrateCampaignCharacters, mergeCampaignEntityRows} from './campaign-character-links.js'

const value = async query => {
  const {data, error} = await query
  if (error) throw error
  return data
}
const abort = (query, signal) => (typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query)

export const sheetQuery = (client, scope, table, id) =>
  revisionedQuery(scope, cacheKey.sheet(scope, table, id), cacheTime.sheet, signal =>
    createCharacterRepository(client).load(table, id, signal)
  )

export const campaignQuery = (client, scope, id) =>
  revisionedQuery(scope, cacheKey.campaign(scope, id), cacheTime.campaign, signal =>
    value(abort(client.from('campaigns').select('*').eq('id', id).single(), signal))
  )

export const campaignLinksQuery = (client, scope, id, owner = null) => ({
  queryKey: owner ? [...cacheKey.campaignPart(scope, id, 'links'), owner] : cacheKey.campaignPart(scope, id, 'links'),
  staleTime: cacheTime.sheet,
  queryFn: guardedQuery(scope, ({signal}) => {
    const rows = client
      .from('campaign_characters')
      .select(
        'id,campaign_id,owner_id,kind,name,notes,sheet_data,revision,link_state,source_character_id,source_creation_id,created_at,updated_at'
      )
      .eq('campaign_id', id)
      .order('created_at')
    return value(abort(owner ? rows.eq('owner_id', owner) : rows, signal))
  }),
})

export const campaignRosterFields = 'id,name,kind,owner_id'
export const campaignRosterSummaryQuery = (client, scope, id) => ({
  queryKey: cacheKey.campaignPart(scope, id, 'roster-summary'),
  staleTime: cacheTime.sheet,
  queryFn: guardedQuery(scope, ({signal}) =>
    value(
      abort(
        client.from('campaign_characters').select(campaignRosterFields).eq('campaign_id', id).order('created_at'),
        signal
      )
    )
  ),
})

// Resumo leve para os cartões da aba Criaturas: só caminhos JSON curtos, sem baixar a ficha inteira.
export const campaignCreatureFields =
  'id,name,kind,source_creation_id,' +
  'creature_type:sheet_data->modules->creature_v1->>type,' +
  'creature_vd:sheet_data->modules->creature_v1->>vd,' +
  'creature_hp:sheet_data->modules->creature_v1->hp->>max,' +
  'creature_defense:sheet_data->modules->creature_v1->>defense,' +
  'creature_elements:sheet_data->modules->creature_v1->>elements,' +
  'creature_primary_element:sheet_data->modules->creature_profile_v1->>primaryElement,' +
  'creature_portrait_id:sheet_data->modules->creature_v1->>portraitId,' +
  'editor_portrait_id:sheet_data->modules->mesa_editor_v1->>portrait_asset_id'
export const campaignCreaturesQuery = (client, scope, id) => ({
  queryKey: cacheKey.campaignPart(scope, id, 'creatures'),
  staleTime: cacheTime.sheet,
  queryFn: guardedQuery(scope, ({signal}) =>
    value(
      abort(
        client
          .from('campaign_characters')
          .select(campaignCreatureFields)
          .eq('campaign_id', id)
          .in('kind', ['creature', 'other'])
          .order('created_at'),
        signal
      )
    )
  ),
})

export const narrativeNpcFields = 'id,campaign_id,name,portrait_asset_id,token_asset_id,revision'
export const narrativeNpcsQuery = (client, scope, id) => ({
  queryKey: cacheKey.campaignPart(scope, id, 'narrative-npcs'),
  staleTime: cacheTime.campaign,
  queryFn: guardedQuery(scope, ({signal}) =>
    value(
      abort(
        client
          .from('narrative_npcs')
          .select(narrativeNpcFields)
          .eq('campaign_id', id)
          .order('created_at', {ascending: false}),
        signal
      )
    )
  ),
})

// Descrição e notas dos NPCs sem ficha: tabela só do mestre (RLS).
export const narrativeNpcNotesFields = 'npc_id,description,notes,revision'
export const narrativeNpcNotesQuery = (client, scope, id) => ({
  queryKey: cacheKey.campaignPart(scope, id, 'narrative-npc-notes'),
  staleTime: cacheTime.campaign,
  queryFn: guardedQuery(scope, ({signal}) =>
    value(abort(client.from('narrative_npc_notes').select(narrativeNpcNotesFields).eq('campaign_id', id), signal))
  ),
})

// Pastas de NPCs do mestre e o vínculo de cada NPC (RLS só do mestre).
export const npcFolderFields = 'id,campaign_id,parent_id,name,sort_order,kind'
export const npcFolderItemFields = 'id,folder_id,campaign_character_id,narrative_npc_id'
export const campaignNpcFoldersQuery = (client, scope, id) => ({
  queryKey: cacheKey.campaignPart(scope, id, 'npc-folders'),
  staleTime: cacheTime.campaign,
  queryFn: guardedQuery(scope, async ({signal}) => {
    const [folders, items] = await Promise.all([
      value(
        abort(
          client.from('campaign_npc_folders').select(npcFolderFields).eq('campaign_id', id).order('sort_order'),
          signal
        )
      ),
      value(abort(client.from('campaign_npc_folder_items').select(npcFolderItemFields).eq('campaign_id', id), signal)),
    ])
    return {folders: folders ?? [], items: items ?? []}
  }),
})

export const entitySecretFields = 'id,notes,revision'
export const entitySecretQuery = (client, scope, campaignId, entityId) => ({
  queryKey: [...cacheKey.campaignPart(scope, campaignId, 'entity-secret'), entityId],
  staleTime: 0,
  queryFn: guardedQuery(scope, ({signal}) =>
    value(
      abort(
        client.from('entity_secrets').select(entitySecretFields).eq('campaign_character_id', entityId),
        signal
      ).maybeSingle()
    )
  ),
})

export function campaignEntitiesQuery(client, scope, id, freshLinks = false, owner = null) {
  const key = owner
    ? [...cacheKey.campaignPart(scope, id, 'entities'), owner]
    : cacheKey.campaignPart(scope, id, 'entities')
  return {
    queryKey: key,
    staleTime: cacheTime.sheet,
    queryFn: guardedQuery(scope, async ({signal}) => {
      const rows = await fetchCached(campaignLinksQuery(client, scope, id, owner), {fresh: freshLinks})
      const hydrated = await hydrateCampaignCharacters(client, rows ?? [], signal)
      return mergeCampaignEntityRows(hydrated, queryClient.getQueryData(key) ?? [])
    }),
  }
}

export const contentModelsQuery = (client, scope, campaignId) => ({
  queryKey: cacheKey.models(scope, campaignId),
  staleTime: cacheTime.models,
  queryFn: guardedQuery(scope, ({signal}) => {
    let request = client.from('creations').select('id,document').order('created_at')
    request = campaignId ? request.eq('campaign_id', campaignId) : request.is('campaign_id', null)
    return value(abort(request, signal))
  }),
})

// Homebrew que a pessoa pode levar para qualquer ficha que edita: a própria
// biblioteca pessoal e as bibliotecas de campanha que o RLS já deixa ler.
// Uma consulta só, guardada 30 s, no lugar da antiga lista por campanha.
export const homebrewModelsQuery = (client, scope) => ({
  queryKey: cacheKey.models(scope, 'homebrew'),
  staleTime: cacheTime.models,
  queryFn: guardedQuery(scope, ({signal}) =>
    value(
      abort(
        client
          .from('creations')
          .select('id,campaign_id,document')
          .not('document->>type', 'in', '(npc,creature)')
          .order('updated_at', {ascending: false}),
        signal
      )
    )
  ),
})

const characterCardFields =
  'id,name,concept,ruleset,created_at,revision,portrait_asset_id:sheet_data->modules->mesa_editor_v1->>portrait_asset_id,' +
  'class_id:sheet_data->identity->class->>id,nex:sheet_data->identity->>nex,affinity:sheet_data->identity->>affinity,' +
  'affinity_choice:sheet_data->modules->official_ability_choices_v1->>affinity_element'
const campaignCardFields = 'id,owner_id,name,description,rule_pack,status,created_at,revision'
export const characterCard = row => ({
  id: row.id,
  name: row.name,
  concept: row.concept,
  ruleset: row.ruleset,
  created_at: row.created_at,
  revision: row.revision,
  portrait_asset_id: row.sheet_data?.modules?.mesa_editor_v1?.portrait_asset_id ?? row.portrait_asset_id ?? null,
  class_id: row.sheet_data?.identity?.class?.id ?? row.class_id ?? null,
  nex: row.sheet_data?.identity?.nex ?? row.nex ?? null,
  affinity:
    row.sheet_data?.identity?.affinity ??
    row.sheet_data?.modules?.official_ability_choices_v1?.affinity_element ??
    row.affinity ??
    row.affinity_choice ??
    null,
})
export const campaignCard = row => ({
  id: row.id,
  owner_id: row.owner_id,
  name: row.name,
  description: row.description,
  rule_pack: row.rule_pack,
  status: row.status,
  created_at: row.created_at,
  revision: row.revision,
})

export const pendingCampaignDeletionsQuery = (client, scope) => ({
  queryKey: cacheKey.pendingDeletions(scope),
  staleTime: 20_000,
  queryFn: guardedQuery(scope, async ({signal}) => {
    const data = await value(client.functions.invoke('campaign-deletion', {body: {mode: 'pending'}, signal}))
    return data?.pending ?? []
  }),
})

export function libraryQuery(client, scope, userId, mode) {
  return {
    queryKey: cacheKey.library(scope, mode),
    staleTime: cacheTime.library,
    queryFn: guardedQuery(scope, async ({signal}) => {
      if (mode === 'jogador') {
        const [received, joined] = await Promise.all([
          value(
            abort(
              client
                .from('characters')
                .select(characterCardFields)
                .eq('owner_id', userId)
                .order('created_at', {ascending: false}),
              signal
            )
          ),
          value(
            abort(
              client
                .from('campaign_members')
                .select('campaign_id, campaigns(id, name, description, rule_pack, status, created_at)')
                .eq('user_id', userId),
              signal
            )
          ),
        ])
        const currentLibrary = queryClient.getQueryData(cacheKey.library(scope, mode))
        const characters = received.map(row => {
          const individual = queryClient.getQueryData(cacheKey.sheet(scope, 'characters', row.id))
          const listed = currentLibrary?.characters?.find(item => item.id === row.id)
          return characterCard(
            [individual, listed].reduce(
              (latest, item) => (item && Number(item.revision) > Number(latest.revision) ? item : latest),
              row
            )
          )
        })
        return {characters, joined}
      }
      const received = await value(
        abort(
          client
            .from('campaigns')
            .select(campaignCardFields)
            .eq('owner_id', userId)
            .order('created_at', {ascending: false}),
          signal
        )
      )
      const currentLibrary = queryClient.getQueryData(cacheKey.library(scope, mode))
      const campaigns = received.map(row => {
        const individual = queryClient.getQueryData(cacheKey.campaign(scope, row.id))
        const listed = currentLibrary?.campaigns?.find(item => item.id === row.id)
        return campaignCard(
          [individual, listed].reduce(
            (latest, item) => (item && Number(item.revision) > Number(latest.revision) ? item : latest),
            row
          )
        )
      })
      return {campaigns}
    }),
  }
}

export const officialItemFields = 'id,section,subgroup,name,data'
const catalogTables = {
  official_items: {table: 'official_items', order: 'name', fields: officialItemFields},
  official_item_supplements_modification: {table: 'official_item_supplements', order: 'name', kind: 'modification'},
  official_abilities: {table: 'official_abilities', order: 'name'},
  official_origins: {table: 'official_origins', order: 'name'},
  official_rituals: {table: 'official_rituals', order: 'name'},
}
export function catalogQuery(client, scope, name) {
  const entry = catalogTables[name]
  if (!entry) throw new Error('Catálogo desconhecido.')
  return {
    queryKey: cacheKey.catalog(scope, name),
    staleTime: cacheTime.catalog,
    queryFn: guardedQuery(scope, ({signal}) => {
      let request = client.from(entry.table).select(entry.fields ?? '*')
      if (entry.kind) request = request.eq('kind', entry.kind)
      return value(abort(request.order(entry.order), signal))
    }),
  }
}

export const personalCharacterOptionsQuery = (client, scope, campaignId, userId) => ({
  queryKey: cacheKey.campaignPart(scope, campaignId, 'npc-character-options'),
  staleTime: 0,
  queryFn: guardedQuery(scope, ({signal}) => {
    const library = queryClient.getQueryState(cacheKey.library(scope, 'jogador'))
    if (
      library?.status === 'success' &&
      !library.isInvalidated &&
      Date.now() - library.dataUpdatedAt < cacheTime.library
    ) {
      return library.data.characters
        .map(({id, name}) => ({id, name}))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    }
    return value(abort(client.from('characters').select('id,name').eq('owner_id', userId).order('name'), signal))
  }),
})
