import test from 'node:test'
import assert from 'node:assert/strict'
import {createCampaignDeletionHandler} from '../supabase/functions/campaign-deletion/handler.js'

const actor = '00000000-0000-4000-8000-000000000001'
const campaign = '00000000-0000-4000-8000-000000000010'
const job = '00000000-0000-4000-8000-000000000020'
const file = '00000000-0000-4000-8000-000000000030'
const copyingJob = {
  id: job,
  campaign_id: campaign,
  owner_id: actor,
  status: 'copying',
  preserved_count: 1,
  file_count: 1,
}
const call = (mode, extra = {}) =>
  new Request('https://example.test/functions/v1/campaign-deletion', {
    method: 'POST',
    headers: {authorization: 'Bearer fixture', 'content-type': 'application/json'},
    body: JSON.stringify({mode, campaign_id: campaign, ...extra}),
  })

function noImageBackend({claim = null, count = 1, finalizeError = null} = {}) {
  const state = {job: {...copyingJob, preserved_count: count, file_count: 0}}
  const calls = [],
    storageCalls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from(name) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        single: async () => ({data: {role: 'master', active: true, must_change_password: false}}),
        maybeSingle: async () => ({data: name === 'campaign_deletion_jobs' ? state.job : null}),
      }
    },
    storage: {
      from: () => ({
        download: async path => {
          storageCalls.push(['download', path])
          throw new Error('Storage não deve ser chamado')
        },
        remove: async paths => {
          storageCalls.push(['remove', paths])
          throw new Error('Storage não deve ser chamado')
        },
      }),
    },
    rpc: async name => {
      calls.push(name)
      if (name === 'claim_campaign_file_copy') return {data: claim, error: null}
      if (name === 'finalize_campaign_deletion') {
        if (finalizeError) return {data: null, error: finalizeError}
        state.job = {...state.job, status: 'cleanup'}
      }
      if (name === 'complete_campaign_deletion') state.job = {...state.job, status: 'complete'}
      return {data: state.job, error: null}
    },
  }
  return {admin, state, calls, storageCalls}
}

test('no-image copying job finalizes one character and remains idempotent', async () => {
  const {admin, state, calls, storageCalls} = noImageBackend()
  const handler = createCampaignDeletionHandler({admin})
  const first = await handler(call('continue'))
  assert.equal(first.status, 200)
  assert.deepEqual(await first.json(), {status: 'complete', preserved_count: 1, file_count: 0})
  assert.deepEqual(calls, ['claim_campaign_file_copy', 'finalize_campaign_deletion', 'complete_campaign_deletion'])
  assert.deepEqual(storageCalls, [])
  assert.equal(state.job.status, 'complete')
  const repeated = await handler(call('continue'))
  assert.equal((await repeated.json()).status, 'complete')
  assert.equal(calls.filter(name => name === 'finalize_campaign_deletion').length, 1)
})

test('all-null composite claim finalizes multiple characters without touching Storage', async () => {
  const claim = {
    id: null,
    job_id: null,
    source_asset_id: null,
    source_path: null,
    target_asset_id: null,
    target_path: null,
    mime_type: null,
    byte_size: null,
  }
  const {admin, calls, storageCalls} = noImageBackend({claim, count: 3})
  const response = await createCampaignDeletionHandler({admin})(call('continue'))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).preserved_count, 3)
  assert.deepEqual(calls, ['claim_campaign_file_copy', 'finalize_campaign_deletion', 'complete_campaign_deletion'])
  assert.deepEqual(storageCalls, [])
})

test('partial NULL claim fails closed before Storage or finalization', async () => {
  const claim = {
    id: file,
    job_id: job,
    source_path: null,
    target_asset_id: file,
    target_path: 'copy.png',
    mime_type: 'image/png',
    byte_size: 4,
  }
  const {admin, calls, storageCalls, state} = noImageBackend({claim})
  const logs = []
  const response = await createCampaignDeletionHandler({
    admin,
    logger: {error: (label, details) => logs.push({label, details})},
  })(call('continue'))
  assert.equal(response.status, 500)
  assert.equal((await response.json()).rpc, 'claim_campaign_file_copy')
  assert.deepEqual(calls, ['claim_campaign_file_copy', 'release_campaign_file_copy'])
  assert.deepEqual(storageCalls, [])
  assert.equal(state.job.status, 'copying')
  assert.equal(logs[0].details.phase, 'rpc_response')
})

test('finalization error keeps copying job resumable and reports RPC phase', async () => {
  const {admin, calls, state, storageCalls} = noImageBackend({
    finalizeError: {code: 'P0001', message: 'Falha transacional'},
  })
  const logs = []
  const response = await createCampaignDeletionHandler({
    admin,
    logger: {error: (label, details) => logs.push({label, details})},
  })(call('continue'))
  assert.equal(response.status, 500)
  assert.equal((await response.json()).rpc, 'finalize_campaign_deletion')
  assert.equal(state.job.status, 'copying')
  assert.deepEqual(storageCalls, [])
  assert.deepEqual(calls, ['claim_campaign_file_copy', 'finalize_campaign_deletion'])
  assert.deepEqual(logs[0].details, {phase: 'rpc', rpc: 'finalize_campaign_deletion', code: 'P0001', type: 'Error'})
})

test('unexpected NULL finalization result does not report success', async () => {
  const {admin, calls, storageCalls} = noImageBackend()
  const original = admin.rpc
  admin.rpc = async name => (name === 'finalize_campaign_deletion' ? {data: null, error: null} : original(name))
  const logs = []
  const response = await createCampaignDeletionHandler({
    admin,
    logger: {error: (label, details) => logs.push(details)},
  })(call('continue'))
  assert.equal(response.status, 500)
  assert.equal((await response.json()).rpc, 'finalize_campaign_deletion')
  assert.deepEqual(calls, ['claim_campaign_file_copy'])
  assert.deepEqual(storageCalls, [])
  assert.equal(logs[0].phase, 'rpc_response')
})

test('campaign deletion handler rejects players and unauthenticated calls', async () => {
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from: () => ({
      select() {
        return this
      },
      eq() {
        return this
      },
      single: async () => ({data: {role: 'player', active: true, must_change_password: false}}),
    }),
  }
  const handler = createCampaignDeletionHandler({admin})
  assert.equal((await handler(new Request('https://example.test', {method: 'POST', body: '{}'}))).status, 401)
  assert.equal((await handler(call('status'))).status, 403)
})

test('campaign deletion handler verifies Storage copy before confirming it', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4])
  const objects = new Map([['source.png', new Blob([bytes], {type: 'image/png'})]])
  const invocations = []
  const rows = {
    campaign_deletion_jobs: {...copyingJob},
    campaign_deletion_files: {
      id: file,
      job_id: job,
      source_path: 'source.png',
      target_path: 'target.png',
      target_asset_id: file,
      byte_size: 4,
      mime_type: 'image/png',
    },
  }
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from(name) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        not() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        single: async () => ({data: {role: 'master', active: true, must_change_password: false}}),
        maybeSingle: async () => ({data: rows[name]}),
      }
    },
    storage: {
      from: () => ({
        download: async path =>
          objects.has(path)
            ? {data: objects.get(path), error: null}
            : {data: null, error: {statusCode: 404, message: 'Object not found'}},
        upload: async (path, blob) => {
          objects.set(path, blob)
          return {error: null}
        },
      }),
    },
    rpc: async (name, args) => {
      invocations.push({name, args})
      return {data: name === 'claim_campaign_file_copy' ? rows.campaign_deletion_files : true, error: null}
    },
  }
  const response = await createCampaignDeletionHandler({admin})(call('continue'))
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  assert.equal((await response.json()).step, 'file_copied')
  assert.equal(invocations.length, 2)
  assert.equal(invocations[0].name, 'claim_campaign_file_copy')
  assert.equal(invocations[1].name, 'mark_campaign_file_copied')
  assert.match(invocations[1].args.p_sha256, /^[0-9a-f]{64}$/)
  assert.deepEqual(new Uint8Array(await objects.get('target.png').arrayBuffer()), bytes)
})

test('campaign deletion handler resumes Storage cleanup before reporting completion', async () => {
  const objects = new Map([['old.png', new Blob([new Uint8Array([7])])]])
  const state = {
    job: {...copyingJob, status: 'cleanup'},
    file: {id: file, job_id: job, source_path: 'old.png', target_asset_id: null, deleted_at: null},
  }
  const calls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from(name) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        single: async () => ({data: {role: 'master', active: true, must_change_password: false}}),
        maybeSingle: async () => ({
          data: name === 'campaign_deletion_jobs' ? state.job : state.file.deleted_at ? null : state.file,
        }),
      }
    },
    storage: {
      from: () => ({
        remove: async paths => {
          for (const path of paths) objects.delete(path)
          return {error: null}
        },
        download: async path =>
          objects.has(path)
            ? {data: objects.get(path), error: null}
            : {data: null, error: {statusCode: 404, message: 'Object not found'}},
      }),
    },
    rpc: async name => {
      calls.push(name)
      if (name === 'mark_campaign_file_removed') {
        state.file.deleted_at = 'now'
        return {data: true, error: null}
      }
      if (name === 'complete_campaign_deletion') state.job.status = 'complete'
      return {data: state.job, error: null}
    },
  }
  const handler = createCampaignDeletionHandler({admin})
  const first = await handler(call('continue'))
  assert.equal((await first.json()).status, 'cleanup')
  assert.equal(objects.has('old.png'), false)
  const second = await handler(call('continue'))
  assert.equal((await second.json()).status, 'complete')
  assert.deepEqual(calls, ['mark_campaign_file_removed', 'complete_campaign_deletion'])
})

test('campaign deletion handler leaves the job pending when image copy fails', async () => {
  const calls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from(name) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        not() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        single: async () => ({data: {role: 'master', active: true, must_change_password: false}}),
        maybeSingle: async () => ({
          data:
            name === 'campaign_deletion_jobs'
              ? {...copyingJob}
              : {
                  id: file,
                  job_id: job,
                  source_path: 'missing.png',
                  target_path: 'new.png',
                  target_asset_id: file,
                  byte_size: 1,
                  mime_type: 'image/png',
                },
        }),
      }
    },
    storage: {from: () => ({download: async () => ({error: {statusCode: 404, message: 'Object not found'}})})},
    rpc: async name => {
      calls.push(name)
      return {
        data:
          name === 'claim_campaign_file_copy'
            ? {
                id: file,
                job_id: job,
                source_path: 'missing.png',
                target_path: 'new.png',
                target_asset_id: file,
                byte_size: 1,
                mime_type: 'image/png',
              }
            : true,
        error: null,
      }
    },
  }
  const response = await createCampaignDeletionHandler({admin})(call('continue'))
  assert.equal(response.status, 500)
  assert.deepEqual(calls, ['claim_campaign_file_copy', 'release_campaign_file_copy'])
})

test('campaign deletion handler does not mark cleanup complete after a Storage error', async () => {
  const calls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from(name) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        single: async () => ({data: {role: 'master', active: true, must_change_password: false}}),
        maybeSingle: async () => ({
          data:
            name === 'campaign_deletion_jobs'
              ? {...copyingJob, status: 'cleanup'}
              : {id: file, job_id: job, source_path: 'old.png', target_asset_id: null, deleted_at: null},
        }),
      }
    },
    storage: {from: () => ({remove: async () => ({error: new Error('Storage offline')})})},
    rpc: async name => {
      calls.push(name)
      return {data: true, error: null}
    },
  }
  const response = await createCampaignDeletionHandler({admin})(call('continue'))
  assert.equal(response.status, 500)
  assert.deepEqual(calls, [])
})

test('campaign deletion handler cancels preparation only after removing copied objects', async () => {
  const objects = new Map([['copy.png', new Blob([new Uint8Array([9])])]])
  const state = {
    job: {...copyingJob},
    file: {
      id: file,
      job_id: job,
      source_path: 'source.png',
      target_asset_id: file,
      target_path: 'copy.png',
      deleted_at: null,
    },
  }
  const calls = []
  const admin = {
    auth: {getUser: async () => ({data: {user: {id: actor}}})},
    from(name) {
      return {
        select() {
          return this
        },
        eq() {
          return this
        },
        not() {
          return this
        },
        is() {
          return this
        },
        order() {
          return this
        },
        limit() {
          return this
        },
        single: async () => ({data: {role: 'master', active: true, must_change_password: false}}),
        maybeSingle: async () => ({
          data: name === 'campaign_deletion_jobs' ? state.job : state.file.deleted_at ? null : state.file,
        }),
      }
    },
    storage: {
      from: () => ({
        remove: async paths => {
          for (const path of paths) objects.delete(path)
          return {error: null}
        },
        download: async path =>
          objects.has(path)
            ? {data: objects.get(path), error: null}
            : {error: {statusCode: 404, message: 'Object not found'}},
      }),
    },
    rpc: async name => {
      calls.push(name)
      if (name === 'abort_campaign_deletion') state.job.status = 'aborting'
      if (name === 'mark_campaign_copy_removed') {
        state.file.deleted_at = 'now'
        return {data: true, error: null}
      }
      if (name === 'complete_campaign_deletion_abort') state.job = null
      return {data: state.job ?? true, error: null}
    },
  }
  const handler = createCampaignDeletionHandler({admin})
  assert.equal((await (await handler(call('cancel'))).json()).status, 'aborting')
  assert.equal(objects.has('copy.png'), false)
  assert.equal((await (await handler(call('continue'))).json()).status, 'ready')
  assert.deepEqual(calls, ['abort_campaign_deletion', 'mark_campaign_copy_removed', 'complete_campaign_deletion_abort'])
})
