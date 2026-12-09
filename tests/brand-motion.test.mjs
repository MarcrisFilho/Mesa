import test from 'node:test'
import assert from 'node:assert/strict'
import {manifest, stampSaved, prefersReducedMotion} from '../src/brand/motion.js'

function withMotion(reduced, fn) {
  const previous = globalThis.matchMedia
  globalThis.matchMedia = () => ({matches: reduced})
  try {
    return fn()
  } finally {
    globalThis.matchMedia = previous
  }
}
const fakeEl = () => {
  const calls = []
  return {calls, animate: (...args) => (calls.push(args), 'anim')}
}

test('motion helpers ignore missing elements', () => {
  assert.equal(manifest(null), null)
  assert.equal(stampSaved(null), null)
  assert.equal(manifest({}), null)
  assert.equal(stampSaved({}), null)
})

test('manifest animates once with the element color', () =>
  withMotion(false, () => {
    const el = fakeEl()
    assert.equal(manifest(el, 'energia'), 'anim')
    assert.equal(el.calls.length, 1)
    assert.match(JSON.stringify(el.calls[0][0]), /--el-energia/)
  }))

test('stampSaved animates once', () =>
  withMotion(false, () => {
    const el = fakeEl()
    assert.equal(stampSaved(el), 'anim')
    assert.equal(el.calls.length, 1)
  }))

test('reduced motion disables every helper', () =>
  withMotion(true, () => {
    const el = fakeEl()
    assert.equal(prefersReducedMotion(), true)
    assert.equal(manifest(el, 'sangue'), null)
    assert.equal(stampSaved(el), null)
    assert.equal(el.calls.length, 0)
  }))
