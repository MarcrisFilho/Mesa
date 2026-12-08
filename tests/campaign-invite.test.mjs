import test from 'node:test'
import assert from 'node:assert/strict'
import {inviteCodeFromLink} from '../src/lib/campaign-invite.js'

const origin = 'https://mesa.example'
const code = '123e4567-e89b-42d3-a456-426614174000'

test('extracts the invite code from the campaign link', () => {
  assert.equal(inviteCodeFromLink(`${origin}/convite/${code}`, origin), code)
  assert.equal(inviteCodeFromLink(`  ${origin}/convite/${code}/  `, origin), code)
})

test('rejects malformed and foreign links before querying invites', () => {
  for (const value of [
    '',
    code,
    `${origin}/convite/nope`,
    `${origin}/convite/${code}/extra`,
    `https://other.example/convite/${code}`,
    `${origin}/convite/${code}?x=1`,
    `${origin}/convite/${code}#x`,
  ]) {
    assert.equal(inviteCodeFromLink(value, origin), null, value)
  }
})
