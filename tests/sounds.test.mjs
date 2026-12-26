import assert from 'node:assert/strict'
import test from 'node:test'
import {naturalTwenty, rollHighlight} from '../src/domain/dice/highlight.js'
import {SOUND_DEFAULTS, audible, gainOf, readSoundSettings} from '../src/lib/sound-settings.js'
import {criticalChime, diceClick, naturalChime, rainLoop} from '../src/lib/sound-synth.js'
import {diceScale, gathered, simulateNow} from '../src/components/dice-tray/dice-physics.js'
import {Quaternion, Vector3} from 'three'

const d20 = (value, selected = true) => ({sides: 20, value, selected})

test('20 natural vale pelo d20 que contou', () => {
  assert.equal(rollHighlight({type: 'skill', dice: [d20(20), d20(4, false)]}), 'natural')
  assert.equal(rollHighlight({type: 'manual', dice: [d20(20), d20(3)]}), 'natural')
  assert.equal(rollHighlight({type: 'attribute', dice: [d20(20, false), d20(4)]}), null, 'vale o menor')
  assert.equal(rollHighlight({type: 'skill', dice: [d20(15)], bonus: 5, total: 20}), null, 'total 20 não é 20 no dado')
  assert.equal(naturalTwenty({type: 'manual', dice: [{sides: 100, value: 20, selected: true}]}), false)
  assert.equal(naturalTwenty({type: 'damage', dice: [d20(20)]}), false)
  assert.equal(rollHighlight(undefined), null)
})

test('no ataque crítico com 20, só o crítico comemora', () => {
  const details = {critical: {isCritical: true, natural: 20, threshold: 19, multiplier: 2}}
  assert.equal(rollHighlight({type: 'attack', dice: [d20(20)], details}), 'critical')
  assert.equal(rollHighlight({type: 'damage', dice: [], details: {critical: {multiplier: 2}}}), 'critical')
  assert.equal(rollHighlight({type: 'manual', dice: []}, true), 'critical')
})

test('volumes guardados: valor estranho volta ao padrão e o silêncio vence', () => {
  assert.deepEqual(readSoundSettings(null), {...SOUND_DEFAULTS})
  assert.deepEqual(readSoundSettings('{quebrado'), {...SOUND_DEFAULTS})
  const read = readSoundSettings('{"muted":true,"rain":0,"dice":900,"crit":"alto"}')
  assert.deepEqual(read, {...SOUND_DEFAULTS, muted: true, rain: 0, dice: 100})
  assert.equal(audible(read, 'dice'), false)
  assert.equal(audible({...read, muted: false}, 'dice'), true)
  assert.equal(audible({...read, muted: false}, 'rain'), false)
  assert.equal(audible({...read, muted: false, master: 0}, 'dice'), false)
  assert.deepEqual([gainOf(0), gainOf(100)], [0, 1])
})

test('os sons têm amostras válidas, não estouram e terminam em silêncio', () => {
  for (const rate of [44100, 48000])
    for (const make of [diceClick, criticalChime, naturalChime]) {
      const data = make(rate)
      assert.ok(data.every(value => Math.abs(value) <= 0.81))
      assert.ok(data.some(value => Math.abs(value) > 0.4))
      assert.ok(Math.abs(data.at(-1)) < 1e-3)
    }
})

test('a chuva repete sem estalo na emenda', () => {
  for (const data of rainLoop(44100)) {
    assert.ok(data.every(value => Math.abs(value) < 0.95))
    let typical = 0
    for (let i = 1; i < 4000; i++) typical = Math.max(typical, Math.abs(data[i] - data[i - 1]))
    assert.ok(Math.abs(data[0] - data.at(-1)) <= typical)
  }
})

test('a trajetória informa as batidas, em ordem e dentro do movimento', () => {
  const scale = diceScale(3)
  const dice = gathered(3, scale).map(offset => ({
    sides: 20,
    position: new Vector3(0, 0, 5).add(offset),
    quaternion: new Quaternion(),
    velocity: new Vector3(9, 8, 3),
    spin: new Vector3(-6, 7, 2),
  }))
  const {hits, frames, contact} = simulateNow(dice, {scale, seed: 5})
  assert.ok(hits.length >= 3 && hits.length < 80, String(hits.length))
  assert.ok(hits.every((hit, i) => hit.force > 0 && (!i || hit.time >= hits[i - 1].time)))
  assert.ok(hits[0].time <= contact + 0.05 && hits.at(-1).time <= frames.length / 30)
  if (process.env.VER) console.log(hits.map(h => `${h.time.toFixed(2)}:${h.force.toFixed(1)}`).join(' '))
})
