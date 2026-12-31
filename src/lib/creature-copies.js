// A mesma criatura várias vezes na mesa. O banco aceita um token por ficha em cada cena, então da segunda
// em diante cada token tem uma ficha copiada, com vida própria. A marca abaixo liga a cópia à original.
import {creatureDocument} from '../domain/rules/creature-sheet.js'
import {creatureProfile} from '../domain/rules/creature-profile.js'
import {copiedSheet} from './tabletop-token-copy.js'

const MARK = 'creature_copy_v1'

/** Ficha original de uma cópia. Sem original na campanha, a cópia vale por si. */
export function copySource(record, records) {
  const id = record?.kind === 'creature' ? record.sheet_data?.modules?.[MARK]?.source_id : null
  return (id && records.get(id)) || record
}

/** Marca a cópia. Copiar uma cópia aponta para a mesma original. */
export function markedCopy(sheet, sourceId) {
  const modules = sheet?.modules ?? {}
  return {...sheet, modules: {...modules, [MARK]: {source_id: modules[MARK]?.source_id ?? sourceId}}}
}

/** Ficha de um monstro que acabou de chegar: vida cheia e sem condições. */
export function freshSheet(sheet, name) {
  const next = copiedSheet(sheet, name),
    creature = next?.modules?.creature_v1
  if (!creature) return next
  return {
    ...next,
    ...(Array.isArray(next.conditions) ? {conditions: []} : {}),
    modules: {
      ...next.modules,
      creature_v1: {...creature, hp: {...creature.hp, current: creature.hp?.max ?? creature.hp?.current ?? null}},
    },
  }
}

const sorted = value =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, sorted(value[key])])
        )
      : value
// Pelo documento já completado: gravar a vida preenche campos que faltavam na ficha original.
const print = row => {
  const creature = creatureDocument(row),
    {present: _, ...profile} = creatureProfile(row) ?? {}
  return JSON.stringify(sorted({creature: {...creature, name: '', hp: creature.hp.max}, profile}))
}

/**
 * Cópias que voltaram do mapa e ainda são iguais à original, fora a vida: servem de novo e evitam
 * encher a campanha de fichas. Cópia que o mestre editou fica como está.
 */
export function spareCopies(source, entities = [], placed = new Set()) {
  const expected = print(source)
  return entities
    .filter(
      row =>
        row.kind === 'creature' &&
        row.id !== source.id &&
        !placed.has(row.id) &&
        row.sheet_data?.modules?.[MARK]?.source_id === source.id &&
        (row.notes ?? '') === (source.notes ?? '') &&
        print(row) === expected
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', {numeric: true}))
}

/**
 * Fichas que podem entrar na cena, com quantas já estão nela. Criatura nunca sai da lista, e as cópias
 * contam na original em vez de aparecer uma a uma.
 */
export function placeable(tokens = [], entities = []) {
  const records = new Map(entities.map(row => [row.id, row])),
    count = new Map()
  for (const token of tokens) {
    const record = records.get(token.campaign_character_id)
    if (!record) continue
    const {id} = copySource(record, records)
    count.set(id, (count.get(id) ?? 0) + 1)
  }
  return entities
    .filter(row => copySource(row, records) === row && (row.kind === 'creature' || !count.has(row.id)))
    .map(row => ({row, placed: count.get(row.id) ?? 0}))
}
