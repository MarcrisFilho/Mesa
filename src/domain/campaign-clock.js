// Data e hora da história. O momento é um texto local sem fuso ('1998-05-12T22:30:00'): a hora da
// ficção não depende do relógio de quem olha. As contas usam UTC só para não haver horário de verão.
export const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
export const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
export const PERIODS = [
  {id: 'madrugada', label: 'Madrugada', from: 0, hour: 3},
  {id: 'manha', label: 'Manhã', from: 6, hour: 9},
  {id: 'tarde', label: 'Tarde', from: 12, hour: 15},
  {id: 'noite', label: 'Noite', from: 18, hour: 21},
]
const MIN_YEAR = 1,
  MAX_YEAR = 9999
const pad = (value, size = 2) => String(value).padStart(size, '0')

function utc({year, month, day, hour = 0, minute = 0}) {
  const date = new Date(0)
  // Date.UTC leria os anos de 1 a 99 como 19xx.
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, 0, 0)
  return date
}
const partsOf = date => ({
  year: date.getUTCFullYear(),
  month: date.getUTCMonth() + 1,
  day: date.getUTCDate(),
  hour: date.getUTCHours(),
  minute: date.getUTCMinutes(),
  weekday: date.getUTCDay(),
})
const write = ({year, month, day, hour = 0, minute = 0}) =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00`

export const daysInMonth = (year, month) => utc({year, month: month + 1, day: 0}).getUTCDate()

export function readMoment(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(text ?? '')
  if (!match) return null
  const [year, month, day, hour, minute] = match.slice(1).map(Number)
  const parts = partsOf(utc({year, month, day, hour, minute}))
  const same =
    parts.year === year && parts.month === month && parts.day === day && parts.hour === hour && parts.minute === minute
  return same && year >= MIN_YEAR ? parts : null
}

// Avança ou volta no tempo. Fora dos anos aceitos, devolve o mesmo momento.
export function shiftMoment(text, {minutes = 0, days = 0}) {
  const parts = readMoment(text)
  if (!parts) return text
  const next = partsOf(new Date(utc(parts).getTime() + (minutes + days * 1440) * 60_000))
  return next.year < MIN_YEAR || next.year > MAX_YEAR ? text : write(next)
}

// Troca partes da data. 31 de um mês vira o último dia de um mês mais curto.
export function changeMoment(text, change) {
  const parts = {...readMoment(text), ...change}
  if (!Number.isInteger(parts.year) || parts.year < MIN_YEAR || parts.year > MAX_YEAR) return text
  parts.day = Math.min(parts.day, daysInMonth(parts.year, parts.month))
  const next = write(parts)
  return readMoment(next) ? next : text
}

export const localMoment = (now = new Date()) =>
  write({year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), hour: now.getHours()})

export function shiftMonth({year, month}, amount) {
  const index = year * 12 + month - 1 + amount
  const next = {year: Math.floor(index / 12), month: (index % 12) + 1}
  return next.year < MIN_YEAR || next.year > MAX_YEAR ? {year, month} : next
}

// Semanas de domingo a sábado; null fora do mês.
export function monthWeeks({year, month}) {
  const cells = [
    ...Array(utc({year, month, day: 1}).getUTCDay()).fill(null),
    ...Array.from({length: daysInMonth(year, month)}, (_, index) => index + 1),
  ]
  while (cells.length % 7) cells.push(null)
  return Array.from({length: cells.length / 7}, (_, index) => cells.slice(index * 7, index * 7 + 7))
}

export const periodOf = hour => PERIODS.findLast(period => hour >= period.from)

export const hourLabel = ({hour, minute}) => `${hour}h${minute ? pad(minute) : ''}`

function aroundLabel(parts) {
  if (!parts.minute && parts.hour === 0) return 'da meia-noite'
  if (!parts.minute && parts.hour === 12) return 'do meio-dia'
  return (parts.hour === 1 ? 'da ' : 'das ') + hourLabel(parts)
}

export function describeMoment(text, approximate) {
  const parts = readMoment(text)
  if (!parts) return null
  const {year, month, day, weekday, hour} = parts
  const clock = hourLabel(parts)
  return {
    parts,
    short: `${WEEKDAYS[weekday].slice(0, 3)}, ${day} ${MONTHS[month - 1].slice(0, 3)} ${year}`,
    long: `${WEEKDAYS[weekday]}, ${day} de ${MONTHS[month - 1]} de ${year}`,
    clock: approximate ? '~' + clock : clock,
    clockLong: approximate ? 'por volta ' + aroundLabel(parts) : clock,
    period: periodOf(hour),
  }
}
