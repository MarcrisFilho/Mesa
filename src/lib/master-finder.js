// Busca rápida do mestre: junta o que está na mesa, as fichas, as cenas e as ferramentas numa lista só.
export const finderKey = value =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const KINDS = {player_character: 'Jogador', npc: 'NPC', creature: 'Criatura'}
const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.key.localeCompare(b.key)

export function finderItems({tokens = [], entities = [], npcs = [], scenes = [], actions = []}) {
  const records = new Map(entities.map(row => [row.id, row])),
    narrative = new Map(npcs.map(row => [row.id, row])),
    placed = new Set()
  const onMap = tokens
    .map(token => {
      const record = records.get(token.campaign_character_id),
        npc = narrative.get(token.narrative_npc_id)
      if (record) placed.add(record.id)
      if (npc) placed.add(npc.id)
      const name = record?.name ?? npc?.name ?? token.display_name
      return {
        key: 'token:' + token.id,
        type: 'token',
        name,
        hint: (record ? KINDS[record.kind] : npc ? 'NPC' : 'Token') + ' na mesa',
        words: token.display_name,
        selection: token.id,
        token,
        record,
      }
    })
    .sort(byName)
  const away = [
    ...entities
      .filter(row => !placed.has(row.id))
      .map(row => ({
        key: 'sheet:' + row.id,
        type: 'sheet',
        name: row.name,
        hint: (KINDS[row.kind] ?? 'Ficha') + ' fora da mesa',
        selection: 'character:' + row.id,
        record: row,
      })),
    ...npcs
      .filter(row => !placed.has(row.id))
      .map(row => ({
        key: 'npc:' + row.id,
        type: 'sheet',
        name: row.name,
        hint: 'NPC fora da mesa',
        selection: 'npc:' + row.id,
      })),
  ].sort(byName)
  const places = scenes
    .map(scene => ({
      key: 'scene:' + scene.id,
      type: 'scene',
      name: scene.name,
      hint: scene.status === 'active' ? 'Cena atual' : 'Cena',
      words: 'cena mapa',
      scene,
    }))
    .sort(byName)
  return [
    ...onMap,
    ...actions.map(action => ({...action, key: 'action:' + action.key, type: 'action'})),
    ...away,
    ...places,
  ]
}

// Quanto menor, melhor; -1 não combina. Todas as palavras digitadas precisam aparecer.
function score(item, words) {
  const name = finderKey(item.name),
    rest = finderKey(item.words) + ' ' + finderKey(item.hint)
  let total = 0
  for (const word of words) {
    const at = name.indexOf(word)
    if (at === 0) continue
    if (at > 0) total += /[a-z0-9]/.test(name[at - 1]) ? 2 : 1
    else if (rest.includes(word)) total += 4
    else return -1
  }
  return total
}

export function searchFinder(items, query, limit = 9) {
  const words = finderKey(query).split(/\s+/).filter(Boolean)
  // Sem texto, mostra só o que se usa na hora: quem está na mesa e as ferramentas.
  if (!words.length) return items.filter(item => item.type === 'token' || item.type === 'action')
  return items
    .map((item, index) => ({item, index, rank: score(item, words)}))
    .filter(entry => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(entry => entry.item)
}
