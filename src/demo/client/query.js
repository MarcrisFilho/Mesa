// Consulta encadeável com a parte da API do Supabase que os componentes usam. Lê e grava só o
// estado local: não existe endereço, chave nem fetch aqui.
export const unavailable = {message: 'Indisponível na demonstração.', code: 'DEMO'}
const at = (row, path) => path.split(/->>?/).reduce((value, key) => value?.[key], row)

export function createQuery(table, {read, write}) {
  const filters = []
  let op = 'select',
    payload,
    orders = [],
    max = Infinity
  const add = test => {
    filters.push(test)
    return query
  }
  async function run(shape) {
    try {
      const rows = ((await read(table)) ?? []).filter(row => filters.every(test => test(row)))
      let data
      if (op === 'select') {
        data = structuredClone(rows)
        for (const {key, ascending} of [...orders].reverse())
          data.sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (ascending ? 1 : -1))
        data = data.slice(0, max)
      } else data = structuredClone(await write(table, op, rows, payload))
      if (shape) {
        const row = Array.isArray(data) ? data[0] : data
        if (!row && shape === 'one') return {data: null, error: {message: 'Registro não encontrado.', code: 'PGRST116'}}
        return {data: row ?? null, error: null}
      }
      return {data: Array.isArray(data) ? data : data ? [data] : [], error: null, count: rows.length}
    } catch (error) {
      return {data: null, error: {message: error.message, code: error.code ?? unavailable.code}}
    }
  }
  const change = name => value => {
    op = name
    payload = value
    return query
  }
  const query = {
    select: () => query,
    eq: (key, value) => add(row => String(at(row, key)) === String(value)),
    neq: (key, value) => add(row => at(row, key) !== value),
    is: (key, value) => add(row => (at(row, key) ?? null) === value),
    in: (key, values) => add(row => values.includes(at(row, key))),
    not: (key, operator, value) =>
      add(row => {
        const current = at(row, key)
        if (operator === 'is') return (current ?? null) !== value
        return operator !== 'in' || !String(value).replace(/[()"]/g, '').split(',').includes(String(current))
      }),
    or: () => query,
    contains: () => query,
    order: (key, {ascending = true} = {}) => {
      orders = [...orders, {key, ascending}]
      return query
    },
    limit: value => {
      max = value
      return query
    },
    abortSignal: () => query,
    insert: change('insert'),
    update: change('update'),
    upsert: change('upsert'),
    delete: change('delete'),
    single: () => run('one'),
    maybeSingle: () => run('maybe'),
    then: (resolve, reject) => run().then(resolve, reject),
  }
  return query
}
