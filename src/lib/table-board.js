// Quem está na mesa: liga os tokens da cena às fichas e aos participantes do combate. Sem rede.
import {placeable} from './creature-copies.js'

/** Linha que as telas de ficha recebem. O personagem de jogador aponta para a ficha original dele. */
export function linkedSheetRow(record) {
  return record?.kind === 'player_character' && record.link_state === 'live' && !record.link_error
    ? {
        ...record,
        id: record.source_character_id,
        linkId: record.id,
        liveLink: true,
        sheet_data: {...record.sheet_data, resources: record.confirmed_resources ?? record.sheet_data?.resources},
      }
    : record
}

const usable = record => Boolean(record && !record.link_error)

/** Tokens da cena que têm ficha, criaturas primeiro. Token independente e NPC narrativo ficam de fora. */
export function boardEntries(tokens = [], entities = []) {
  const records = new Map(entities.map(row => [row.id, row]))
  const rank = {creature: 0, npc: 1, player_character: 2}
  return tokens
    .map(token => ({token, record: records.get(token.campaign_character_id)}))
    .filter(entry => usable(entry.record))
    .sort(
      (a, b) =>
        (rank[a.record.kind] ?? 1) - (rank[b.record.kind] ?? 1) ||
        a.record.name.localeCompare(b.record.name, 'pt-BR', {numeric: true}) ||
        a.token.id.localeCompare(b.token.id)
    )
}

/** Fichas que podem entrar na cena: `placed` diz quantas já estão nela (só criatura repete). */
export function offBoard(tokens = [], entities = []) {
  return placeable(tokens, entities)
    .filter(({row}) => usable(row))
    .sort((a, b) => a.row.name.localeCompare(b.row.name, 'pt-BR', {numeric: true}))
}

/** Participante do combate que representa o token: o vínculo direto vence; depois, a mesma ficha. */
export function participantOfToken(participants = [], token) {
  if (!token) return undefined
  return (
    participants.find(item => item.token_id === token.id) ??
    participants.find(
      item =>
        token.campaign_character_id && item.campaign_character_id === token.campaign_character_id && !item.token_id
    ) ??
    // O combate pode ter começado com o token de outra cena.
    participants.find(item => token.campaign_character_id && item.campaign_character_id === token.campaign_character_id)
  )
}

/** Vida depois do ajuste. Nunca passa de 0 a máximo; criatura sem vida atual começa cheia. */
export function changedHealth({current, max}, delta) {
  const from = Number.isFinite(current) ? current : max
  if (!Number.isFinite(from) || !Number.isInteger(delta)) return null
  const next = Math.max(0, from + delta)
  // Quem já está acima do máximo não perde o excedente ao ser curado.
  return Number.isFinite(max) && delta > 0 ? Math.min(next, Math.max(max, from)) : next
}

/** "15" é dano; "+15" é cura. Devolve null se não for um número inteiro usável. */
export function readAmount(text) {
  const match = /^\s*([+-]?)\s*(\d{1,6})\s*$/.exec(text)
  if (!match || Number(match[2]) === 0) return null
  return {amount: Number(match[2]), heals: match[1] === '+'}
}
