import {createContext, useContext, useRef, useSyncExternalStore} from 'react'

export const MuralContext = createContext(null)
export const useMuralContext = () => useContext(MuralContext)

const same = (a, b) => {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || a instanceof Map || b instanceof Map) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.is(a[key], b[key]))
}
function useSelected(source, select) {
  const last = useRef()
  return useSyncExternalStore(source.subscribe, () => {
    const next = select(source.getState())
    if (!same(last.current, next)) last.current = next
    return last.current
  })
}
export const useMural = select => useSelected(useMuralContext().store, select)
const silent = {
  subscribe: () => () => {},
  getState: () => ({online: [], selections: {}, cursors: {}, followers: [], following: null, ready: false}),
}
export const useChannel = select => useSelected(useMuralContext().channel ?? silent, select)

// Cor de giz por participante, estável pela ordem da lista.
const CHALK = ['#d8c08a', '#8fb3c9', '#a9c48f', '#d79a86', '#b9a2cf', '#83c2b2', '#d6a5bd', '#c9c6bd']
export const memberColor = (members, id) =>
  CHALK[
    Math.max(
      0,
      members.findIndex(member => member.id === id)
    ) % CHALK.length
  ]
export const memberName = (members, id) => members.find(member => member.id === id)?.name ?? 'Ex-participante'
export const initials = name =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0])
    .join('')
    .toUpperCase()
export const when = value =>
  value
    ? new Date(value).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})
    : ''
