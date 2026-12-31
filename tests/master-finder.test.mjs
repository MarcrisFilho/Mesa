import assert from 'node:assert/strict'
import test from 'node:test'
import {finderItems, searchFinder} from '../src/lib/master-finder.js'

const items = finderItems({
  tokens: [
    {id: 't1', campaign_character_id: 'c1', display_name: 'Desconhecido'},
    {id: 't2', campaign_character_id: null, narrative_npc_id: null, display_name: 'Envelope'},
    {id: 't3', campaign_character_id: 'c1', display_name: 'Zumbi 2'},
  ],
  entities: [
    {id: 'c1', name: 'Zumbi de Sangue', kind: 'creature'},
    {id: 'c2', name: 'Existido', kind: 'creature'},
    {id: 'c3', name: 'Lívia', kind: 'player_character'},
  ],
  npcs: [{id: 'n1', name: 'Delegada Rute'}],
  scenes: [
    {id: 's1', name: 'Porão', status: 'active'},
    {id: 's2', name: 'Rua do Zumbi', status: 'prepared'},
  ],
  actions: [{key: 'fog', name: 'Ocultar áreas', words: 'nevoa esconder', hint: 'Mapa'}],
})
const names = query => searchFinder(items, query).map(item => item.key)

test('quem está na mesa vem antes de cena com nome parecido, e cada cópia do token aparece', () => {
  assert.deepEqual(names('zumbi'), ['token:t1', 'token:t3', 'scene:s2'])
})
test('ignora acento e acha pelo nome do token, pela função e por palavra-chave', () => {
  assert.deepEqual(names('livia'), ['sheet:c3'])
  assert.deepEqual(names('desconhecido'), ['token:t1'])
  assert.deepEqual(names('névoa'), ['action:fog'])
  assert.deepEqual(names('delegada'), ['npc:n1'])
})
test('ficha que já está na mesa não se repete como ficha fora dela', () => {
  assert.equal(items.filter(item => item.record?.id === 'c1' && item.type === 'sheet').length, 0)
})
test('sem texto mostra a mesa e as ferramentas; sem resultado devolve vazio', () => {
  assert.deepEqual(names(''), ['token:t2', 'token:t1', 'token:t3', 'action:fog'])
  assert.deepEqual(names('xyz'), [])
})
test('seleção usa as mesmas chaves da lista de personagens', () => {
  const by = Object.fromEntries(items.map(item => [item.key, item.selection]))
  assert.equal(by['token:t1'], 't1')
  assert.equal(by['sheet:c2'], 'character:c2')
  assert.equal(by['npc:n1'], 'npc:n1')
})
