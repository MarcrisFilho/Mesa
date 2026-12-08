import test from 'node:test'
import assert from 'node:assert/strict'
import {createTabletopCombatHandler} from '../supabase/functions/tabletop-combat/handler.js'

test('endpoint antigo não solicita ataque, não resolve alvo e não acessa o banco', async () => {
  const handle = createTabletopCombatHandler()
  for (const body of [{mode: 'request'}, {mode: 'resolve'}]) {
    const response = await handle(new Request('https://mesa.test', {method: 'POST', body: JSON.stringify(body)}))
    assert.equal(response.status, 410)
    assert.match((await response.json()).error, /removido/)
  }
})
