import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mergeCampaignEntityRows,
  mergeTeamStatusRows,
  patchCampaignTeamVitals,
  patchOriginalLinkRows,
  patchTeamStatusRow,
} from '../src/lib/campaign-character-links.js'

test('Realtime atualiza apenas recursos do vínculo e ignora evento antigo', () => {
  const rows = [
    {
      id: 'link',
      name: 'Agente',
      sheet_data: {
        resources: {pv: {current: 20, max: 30}, pe: {current: 8, max: 10}, sanidade: {current: 12, max: 15}},
        identity: {nex: 5},
      },
    },
    {id: 'other', sheet_data: {resources: {pv: {current: 5, max: 5}}}},
  ]
  const updated = patchCampaignTeamVitals(rows, {
    link_id: 'link',
    pv_current: 15,
    pe_current: 7,
    san_current: 11,
    updated_at: '2026-11-15T10:00:00Z',
  })
  assert.equal(updated[0].sheet_data.resources.pv.current, 15)
  assert.equal(updated[0].sheet_data.identity.nex, 5)
  assert.equal(updated[1], rows[1])
  assert.equal(rows[0].sheet_data.resources.pv.current, 20)
  const stale = patchCampaignTeamVitals(updated, {link_id: 'link', pv_current: 19, updated_at: '2026-11-15T09:00:00Z'})
  assert.equal(stale[0], updated[0])
  assert.equal(stale, updated)
  const cleared = patchCampaignTeamVitals(updated, {
    link_id: 'link',
    pe_current: null,
    updated_at: '2026-11-15T11:00:00Z',
  })
  assert.equal(cleared[0].sheet_data.resources.pe.current, null)
})

test('resposta atrasada não substitui recursos recebidos por Realtime', () => {
  const base = {
    id: 'link',
    revision: 4,
    updated_at: '2026-11-15T09:00:00Z',
    sheet_data: {resources: {pv: {current: 20, max: 30}}},
  }
  const live = patchCampaignTeamVitals([base], {link_id: 'link', pv_current: 12, updated_at: '2026-11-15T10:00:00Z'})
  assert.equal(mergeCampaignEntityRows([base], live)[0].sheet_data.resources.pv.current, 12)
  assert.equal(mergeCampaignEntityRows([{...base, revision: 5}], live)[0].sheet_data.resources.pv.current, 20)
})

test('resposta atrasada e evento antigo não substituem status mais recente', () => {
  const live = {link_id: 'link', pv_current: 12, updated_at: '2026-11-15T10:00:00Z'}
  const old = {link_id: 'link', pv_current: 20, updated_at: '2026-11-15T09:00:00Z'}
  assert.deepEqual(mergeTeamStatusRows([old], [live]), [live])
  assert.deepEqual(patchTeamStatusRow([live], old), [live])
  const current = [live]
  assert.equal(patchTeamStatusRow(current, old), current)
})

test('recursos recebidos fora de ordem preservam a ficha vinculada e não invalidam seu inventário', () => {
  const sheet = {identity: {nex: 5}, resources: {pv: {current: 20, max: 30}}}
  const base = {
    id: 'link',
    source_character_id: 'source',
    owner_id: 'player',
    link_state: 'live',
    revision: 4,
    sheet_data: sheet,
  }
  const changed = patchCampaignTeamVitals([base], {link_id: 'link', pv_current: 12, updated_at: '2026-11-25T13:00:02Z'})
  const original = {
    id: 'source',
    owner_id: 'player',
    name: 'Agente',
    revision: 5,
    updated_at: '2026-11-25T13:00:01Z',
    sheet_data: {...sheet, resources: {pv: {current: 17, max: 30}}},
  }
  const patched = patchOriginalLinkRows(changed, original)
  assert.equal(patched[0].revision, 5)
  assert.equal(patched[0].sheet_data.resources.pv.current, 12)
  assert.equal(patched[0].inventory_revision, 4)
  assert.deepEqual(patchOriginalLinkRows(patched, {...original, owner_id: 'outro', revision: 6}), patched)
  const missing = {...base, link_error: 'Ficha original indisponível'}
  assert.equal(mergeCampaignEntityRows([missing], patched)[0], missing)
  const reconciled = patchOriginalLinkRows(patched, {...original, revision: 7})
  assert.equal(reconciled[0].inventory_revision, 7)
})
