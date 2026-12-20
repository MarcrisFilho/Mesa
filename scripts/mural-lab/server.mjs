// Supabase de bancada: Postgres em memória (PGlite) com todas as migrações do projeto, e por
// cima a parte de REST, RPC, Storage e Realtime que o MESA usa. Serve também o app compilado.
// Só escuta em 127.0.0.1 e nunca fala com o Supabase real.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname, join, normalize} from 'node:path'
import {WebSocketServer} from 'ws'
import {mesaDatabase} from '../../tests/helpers/mesa-database.mjs'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
const lit = value => "'" + String(value).replaceAll("'", "''") + "'"
const name = value => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw Object.assign(new Error('Nome inválido: ' + value), {code: '42601'})
  return '"' + value + '"'
}
export function tokenFor(user) {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 86400
  return (
    part({alg: 'HS256', typ: 'JWT'}) +
    '.' +
    part({sub: user.id, role: 'authenticated', email: user.email, exp}) +
    '.bGFi'
  )
}
const userOf = token => {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub ?? null
  } catch {
    return null
  }
}

// "a,b:c->>d,campaigns!inner(id,name)" -> árvore
function parseSelect(text) {
  const out = []
  let depth = 0,
    start = 0
  const push = end => {
    const piece = text.slice(start, end).trim()
    if (piece) out.push(piece)
    start = end + 1
  }
  for (let n = 0; n < text.length; n++) {
    if (text[n] === '(') depth++
    else if (text[n] === ')') depth--
    else if (text[n] === ',' && !depth) push(n)
  }
  push(text.length)
  return out.map(piece => {
    const open = piece.indexOf('(')
    if (open < 0) {
      const colon = piece.match(/^([a-z_]+):(.+)$/)
      return {alias: colon?.[1], column: colon?.[2] ?? piece}
    }
    const [head, hint] = piece.slice(0, open).split('!')
    const colon = head.split(':')
    return {
      alias: colon.length > 1 ? colon[0] : undefined,
      relation: colon.at(-1),
      inner: hint === 'inner',
      children: parseSelect(piece.slice(open + 1, -1)),
    }
  })
}
const columnSql = (table, column) => {
  const [base, ...path] = column.split(/(->>?)/)
  return `${table}.${name(base)}` + path.map(p => (p.startsWith('->') ? p : lit(p))).join('')
}

export async function startLab({port = 0, dist, delay = 0} = {}) {
  const db = await mesaDatabase()
  await db.exec(`create schema realtime;
    create table realtime.messages(id bigint generated always as identity,topic text,extension text,payload jsonb,private boolean);
    alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql stable as $$select nullif(current_setting('realtime.topic',true),'')$$;
    grant usage on schema realtime to authenticated;grant select,insert on realtime.messages to authenticated;
    grant execute on function realtime.topic() to authenticated;`)
  // As políticas do canal privado são as da própria migração.
  const migration = await readFile(
    new URL('../../supabase/migrations/20261222120000_case_mural.sql', import.meta.url),
    'utf8'
  )
  for (const [, sql] of migration.matchAll(/execute \$p\$(create policy case_channel[\s\S]*?)\$p\$/g))
    await db.exec(sql)
  // No lugar do WAL: gatilho que anota a linha das tabelas publicadas.
  await db.exec(`create table public.lab_changes(id bigint generated always as identity,tab text,op text,new_row jsonb,old_row jsonb);
    create function public.lab_note() returns trigger language plpgsql security definer set search_path='' as $$begin
      insert into public.lab_changes(tab,op,new_row,old_row) values(tg_table_name,tg_op,
        case when tg_op<>'DELETE' then to_jsonb(new) end,case when tg_op<>'INSERT' then to_jsonb(old) end);return null;end $$;
    do $$declare t text;begin for t in select tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' loop
      execute format('create trigger lab_note after insert or update or delete on public.%I for each row execute function public.lab_note()',t);end loop;end $$;`)
  const published = new Set(
    (await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime'")).rows.map(
      r => r.tablename
    )
  )
  const columns = new Map()
  for (const row of (
    await db.query(`select c.relname t,a.attname c,format_type(a.atttypid,null) k from pg_attribute a join pg_class c on c.oid=a.attrelid
      where c.relnamespace='public'::regnamespace and a.attnum>0 and not a.attisdropped and c.relkind in('r','v')`)
  ).rows)
    columns.set(row.t, [...(columns.get(row.t) ?? []), {name: row.c, type: row.k === 'bigint' ? 'int8' : row.k}])
  const links = (
    await db.query(`select con.conrelid::regclass::text a,con.confrelid::regclass::text b,
      (select attname from pg_attribute where attrelid=con.conrelid and attnum=con.conkey[1]) ac,
      (select attname from pg_attribute where attrelid=con.confrelid and attnum=con.confkey[1]) bc
      from pg_constraint con where contype='f' and connamespace='public'::regnamespace and cardinality(conkey)=1`)
  ).rows
  const functions = new Map()
  for (const row of (
    await db.query(`select p.proname n,p.proretset s,t.typtype k,t.typname r,
      coalesce((select json_agg(json_build_object('name',p.proargnames[i],'type',format_type(p.proargtypes[i-1],null)) order by i)
        from generate_series(1,p.pronargs) i),'[]') args from pg_proc p join pg_type t on t.oid=p.prorettype where p.pronamespace='public'::regnamespace`)
  ).rows)
    functions.set(row.n, [...(functions.get(row.n) ?? []), row])

  const files = new Map()
  const people = new Map()
  const stats = new Map()
  const log = []
  const offline = new Set()
  const meter = user => {
    if (!stats.has(user))
      stats.set(user, {
        http: 0,
        down: 0,
        up: 0,
        image: 0,
        imageBytes: 0,
        rpc: {},
        wsIn: 0,
        wsOut: 0,
        wsInBytes: 0,
        wsOutBytes: 0,
        feedBytes: 0,
      })
    return stats.get(user)
  }

  // PGlite tem uma conexão só: tudo entra em fila, uma transação por vez.
  let queue = Promise.resolve()
  const exclusive = work => {
    const run = queue.then(work)
    queue = run.catch(() => {})
    return run
  }
  const asUser = (user, work, rollback = false) =>
    exclusive(async () => {
      let changes = []
      const result = await db
        .transaction(async tx => {
          await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user ?? ''])
          await tx.exec('set local role ' + (user ? 'authenticated' : 'anon'))
          const value = await work(tx)
          if (rollback) throw {rollback: value}
          return value
        })
        .catch(error => {
          if (error && 'rollback' in error) return error.rollback
          throw error
        })
      if (!rollback) {
        changes = (await db.query('delete from public.lab_changes returning *')).rows
        if (changes.length) setImmediate(() => void publish(changes))
      }
      return result
    })

  // ------------------------------------------------------------ REST
  const relationTo = (table, relation) => {
    const one = links.find(l => l.a === table && l.b === relation)
    if (one) return {many: false, on: `${relation}.${name(one.bc)}=${table}.${name(one.ac)}`}
    const many = links.find(l => l.b === table && l.a === relation)
    if (many) return {many: true, on: `${relation}.${name(many.ac)}=${table}.${name(many.bc)}`}
    throw Object.assign(new Error(`Sem relação ${table} -> ${relation}`), {code: 'PGRST200'})
  }
  const list = (table, tree) =>
    tree
      .map(node => {
        if (!node.relation) {
          if (node.column === '*') return table + '.*'
          const alias = node.alias ?? node.column.split(/->>?/).at(-1)
          return `${columnSql(table, node.column)} as ${name(alias)}`
        }
        const {many, on} = relationTo(table, node.relation)
        const inner = `select ${list(node.relation, node.children)} from public.${name(node.relation)} where ${on}`
        return (
          (many
            ? `(select coalesce(json_agg(e),'[]'::json) from (${inner}) e)`
            : `(select row_to_json(e) from (${inner} limit 1) e)`) + ` as ${name(node.alias ?? node.relation)}`
        )
      })
      .join(',')
  const SIGN = {eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<='}
  const compare = (column, raw) => {
    let [, not, op, value] = raw.match(/^(not\.)?([a-z]+)\.([\s\S]*)$/) ?? []
    let sql
    if (SIGN[op]) sql = `${column} ${SIGN[op]} ${lit(value)}`
    else if (op === 'is') sql = `${column} is ${/^(null|true|false)$/.test(value) ? value : 'null'}`
    else if (op === 'in')
      sql =
        value === '()'
          ? 'false'
          : `${column} in (${value
              .slice(1, -1)
              .split(',')
              .map(v => lit(v.replace(/^"|"$/g, '')))
              .join(',')})`
    else if (op === 'like' || op === 'ilike') sql = `${column} ${op} ${lit(value.replaceAll('*', '%'))}`
    else if (op === 'cs') sql = `${column} @> ${lit(value)}`
    else throw Object.assign(new Error('Filtro não coberto: ' + raw), {code: 'PGRST100'})
    return not ? `not (${sql})` : sql
  }
  const where = (table, query, tree) => {
    const parts = []
    for (const [key, value] of query) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) continue
      if (key === 'or') {
        parts.push(
          '(' +
            value
              .slice(1, -1)
              .split(/,(?![^(]*\))/)
              .map(piece => {
                const dot = piece.indexOf('.')
                return compare(columnSql(table, piece.slice(0, dot)), piece.slice(dot + 1))
              })
              .join(' or ') +
            ')'
        )
      } else if (/^[a-z_]+\./.test(key)) {
        const [relation, column] = key.split('.')
        parts.push(
          `exists(select 1 from public.${name(relation)} where ${relationTo(table, relation).on} and ${compare(columnSql(relation, column), value)})`
        )
      } else parts.push(compare(columnSql(table, key), value))
    }
    for (const node of tree)
      if (node.inner)
        parts.push(`exists(select 1 from public.${name(node.relation)} where ${relationTo(table, node.relation).on})`)
    return parts.length ? ' where ' + parts.join(' and ') : ''
  }
  const tail = (table, query) => {
    const order = query.get('order')
    return (
      (order
        ? ' order by ' +
          order
            .split(',')
            .map(piece => {
              const [column, ...rest] = piece.split('.')
              return `${columnSql(table, column)} ${rest.includes('desc') ? 'desc' : 'asc'}${rest.includes('nullsfirst') ? ' nulls first' : rest.includes('nullslast') ? ' nulls last' : ''}`
            })
            .join(',')
        : '') +
      (query.get('limit') ? ' limit ' + Number(query.get('limit')) : '') +
      (query.get('offset') ? ' offset ' + Number(query.get('offset')) : '')
    )
  }
  async function rest(tx, method, table, query, body, prefer) {
    name(table)
    const tree = parseSelect(query.get('select') ?? '*')
    const rows = async sql => (await tx.query(`with ${sql}`)).rows[0].r
    const wantsRows = /return=representation/.test(prefer)
    if (method === 'GET' || method === 'HEAD') {
      const filter = where(table, query, tree)
      const data = await rows(
        `t as (select ${list(table, tree)} from public.${name(table)}${filter}${tail(table, query)}) select coalesce(json_agg(t),'[]'::json) r from t`
      )
      const count = /count=exact/.test(prefer)
        ? (await tx.query(`select count(*)::int n from public.${name(table)}${filter}`)).rows[0].n
        : null
      return {data, count}
    }
    const back = wantsRows
      ? ` returning ${list(
          table,
          tree.filter(n => !n.relation)
        )}`
      : ''
    let sql
    if (method === 'DELETE') sql = `delete from public.${name(table)}${where(table, query, [])}${back}`
    else {
      const input = Array.isArray(body) ? body : [body],
        keys = [...new Set(input.flatMap(Object.keys))]
      const source = `json_populate_recordset(null::public.${name(table)},${lit(JSON.stringify(input))}::json)`
      if (method === 'PATCH')
        sql =
          `update public.${name(table)} set ${keys.map(k => `${name(k)}=v.${name(k)}`).join(',')} from (select ${keys.map(name).join(',')} from ${source}) v` +
          where(table, query, []) +
          back
      else {
        const conflict = query.get('on_conflict')
        sql = `insert into public.${name(table)}(${keys.map(name).join(',')}) select ${keys.map(name).join(',')} from ${source}`
        if (/resolution=merge/.test(prefer))
          sql += ` on conflict${conflict ? `(${conflict.split(',').map(name).join(',')})` : ''} do update set ${keys.map(k => `${name(k)}=excluded.${name(k)}`).join(',')}`
        else if (/resolution=ignore/.test(prefer)) sql += ' on conflict do nothing'
        sql += back
      }
    }
    if (!wantsRows) {
      await tx.query(sql)
      return {data: null}
    }
    return {data: await rows(`t as (${sql}) select coalesce(json_agg(t),'[]'::json) r from t`)}
  }
  async function rpc(tx, fn, args, query) {
    const given = Object.keys(args ?? {})
    const found = (functions.get(fn) ?? []).find(f => given.every(k => f.args.some(a => a.name === k)))
    if (!found) throw Object.assign(new Error(`Função ${fn}(${given}) não existe`), {code: 'PGRST202', http: 404})
    const used = found.args.filter(a => given.includes(a.name))
    const call = `public.${name(fn)}(${used.map(a => `${name(a.name)} => v.${name(a.name)}`).join(',')})`
    const from = used.length
      ? `json_to_record(${lit(JSON.stringify(args))}::json) as v(${used.map(a => `${name(a.name)} ${a.type}`).join(',')}),lateral `
      : ''
    const rows = found.s || found.k === 'c'
    if (rows) {
      const limit = query.get('limit') ? ' limit ' + Number(query.get('limit')) : ''
      const data = (
        await tx.query(`select coalesce(json_agg(t),'[]'::json) r from (select f.* from ${from}${call} f${limit}) t`)
      ).rows[0].r
      return found.s ? data : (data[0] ?? null)
    }
    return (await tx.query(`select to_json(f.x) r from ${from}(select ${call} x) f`)).rows[0].r
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://lab')
    const token = (request.headers.authorization ?? '').replace('Bearer ', ''),
      user = userOf(token)
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const api = /^\/(rest|storage|auth|functions)\/v1\//.test(url.pathname)
    const finish = (status, data, headers = {}) => {
      const payload =
        data === undefined || data === null
          ? Buffer.alloc(0)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(JSON.stringify(data))
      if (api && user) {
        const m = meter(user)
        m.http++
        m.up += body.length
        m.down += payload.length
        const rpcName = url.pathname.match(/\/rpc\/(\w+)/)?.[1]
        if (rpcName) {
          const r = (m.rpc[rpcName] ??= {n: 0, down: 0, up: 0})
          r.n++
          r.down += payload.length
          r.up += body.length
        }
        if (url.pathname.startsWith('/storage') && request.method === 'GET') {
          m.image++
          m.imageBytes += payload.length
        }
        log.push({
          user,
          at: Date.now(),
          method: request.method,
          path: url.pathname + url.search,
          status,
          down: payload.length,
          text: payload.length < 400_000 && !headers['x-file'] ? payload.toString() : '',
        })
      }
      response.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store', ...headers})
      response.end(request.method === 'HEAD' ? undefined : payload)
    }
    try {
      if (!api) {
        // App compilado, com o mesmo desvio de SPA da Vercel.
        let file = normalize(join(dist, decodeURIComponent(url.pathname)))
        if (!file.startsWith(normalize(dist)) || !extname(file)) file = join(dist, 'index.html')
        const data = await readFile(file).catch(() => null)
        response.writeHead(data ? 200 : 404, {
          'content-type': MIME[extname(file)] ?? 'application/octet-stream',
          'cache-control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        })
        return response.end(data ?? '')
      }
      if (offline.has(user)) return request.socket.destroy()
      if (delay) await new Promise(done => setTimeout(done, delay))
      const [, area, , ...parts] = url.pathname.split('/')
      if (area === 'auth') {
        if (parts[0] === 'user') return finish(200, people.get(user) ?? {})
        return finish(204)
      }
      if (area === 'functions') return finish(404, {message: 'Função não disponível na bancada'})
      if (area === 'rest') {
        const prefer = request.headers.prefer ?? ''
        const json = body.length ? JSON.parse(body.toString()) : undefined
        if (parts[0] === 'rpc') {
          const args = request.method === 'GET' ? Object.fromEntries(url.searchParams) : json
          return finish(
            200,
            (await asUser(user, tx => rpc(tx, parts[1], args, url.searchParams))) ?? Buffer.from('null')
          )
        }
        const {data, count} = await asUser(user, tx =>
          rest(tx, request.method, parts[0], url.searchParams, json, prefer)
        )
        const headers = count != null ? {'content-range': `0-${Math.max(0, data.length - 1)}/${count}`} : {}
        if ((request.headers.accept ?? '').includes('vnd.pgrst.object')) {
          if (data?.length !== 1)
            return finish(406, {
              code: 'PGRST116',
              message: 'Cannot coerce the result to a single JSON object',
              details: `The result contains ${data?.length} rows`,
            })
          return finish(200, data[0], headers)
        }
        return finish(data === null ? 204 : request.method === 'POST' ? 201 : 200, data, headers)
      }
      // ---------------------------------------------------------- Storage
      const at = ['authenticated', 'info', 'sign'].includes(parts[1]) ? 3 : 2
      const allowed = path =>
        asUser(user, tx => tx.query("select 1 from storage.objects where bucket_id='mesa-images' and name=$1", [path]))
      if (parts[1] === 'sign') {
        const path = decodeURIComponent(parts.slice(at).join('/'))
        // O endereço assinado vale por si; pedir a assinatura é que passa pela RLS.
        if (request.method === 'GET') return finish(200, files.get(path), {'content-type': 'image/webp', 'x-file': '1'})
        if (!(await allowed(path)).rows.length)
          return finish(400, {statusCode: '404', error: 'not_found', message: 'Object not found'})
        return finish(200, {signedURL: '/object/sign/mesa-images/' + path + '?token=lab'})
      }
      if (request.method === 'POST' || request.method === 'PUT') {
        const path = decodeURIComponent(parts.slice(2).join('/'))
        let bytes = body
        if ((request.headers['content-type'] ?? '').startsWith('multipart/')) {
          const form = await new Request('http://lab', {
            method: 'POST',
            headers: {'content-type': request.headers['content-type']},
            body,
          }).formData()
          bytes = Buffer.from(await [...form.values()].find(v => typeof v !== 'string').arrayBuffer())
        }
        await asUser(user, tx =>
          tx.query('insert into storage.objects(bucket_id,name) values($1,$2)', [parts[1], path])
        )
        files.set(path, bytes)
        return finish(200, {Key: parts[1] + '/' + path, Id: path})
      }
      if (request.method === 'GET') {
        const path = decodeURIComponent(parts.slice(at).join('/'))
        const seen = await allowed(path)
        if (!seen.rows.length || !files.has(path))
          return finish(400, {statusCode: '404', error: 'not_found', message: 'Object not found'})
        if (parts[1] === 'info')
          return finish(200, {
            id: path,
            version: '1',
            name: path,
            size: files.get(path).length,
            content_type: 'image/webp',
            etag: path,
          })
        return finish(200, files.get(path), {'content-type': 'image/webp', 'x-file': '1'})
      }
      if (request.method === 'DELETE') {
        const paths = JSON.parse(body.toString()).prefixes
        const gone = await asUser(user, tx =>
          tx.query("delete from storage.objects where bucket_id='mesa-images' and name=any($1) returning name", [paths])
        )
        for (const row of gone.rows) files.delete(row.name)
        return finish(200, gone.rows)
      }
      finish(405, {message: 'Método não coberto'})
    } catch (error) {
      const status = error.http ?? (error.code === '42501' ? 403 : error.code ? 400 : 500)
      if (!error.code) console.error('[lab]', request.method, request.url, error)
      finish(status, {
        code: error.code ?? 'XX000',
        message: error.message,
        details: error.detail ?? null,
        hint: error.hint ?? null,
      })
    }
  })

  // ------------------------------------------------------------ Realtime
  const sockets = new Set()
  const wss = new WebSocketServer({server, path: '/realtime/v1/websocket'})
  const push = (socket, message) => {
    if (socket.readyState !== 1) return 0
    const text = JSON.stringify(message)
    const m = meter(socket.user)
    m.wsIn++
    m.wsInBytes += Buffer.byteLength(text)
    socket.send(text)
    return Buffer.byteLength(text)
  }
  const canUse = (user, topic) =>
    asUser(
      user,
      async tx => {
        await tx.query("select set_config('realtime.topic',$1,true)", [topic])
        try {
          await tx.query("insert into realtime.messages(topic,extension,private) values($1,'broadcast',true)", [topic])
          return (await tx.query('select 1 from realtime.messages')).rows.length > 0
        } catch {
          return false
        }
      },
      true
    ).catch(() => false)
  const everyone = topic => [...sockets].filter(s => s.topics.has(topic))
  const presence = topic => {
    const state = {}
    for (const s of everyone(topic)) {
      const {key, meta, ref} = s.topics.get(topic)
      if (meta) (state[key] ??= {metas: []}).metas.push({phx_ref: ref, ...meta})
    }
    return state
  }
  const leave = (socket, topic) => {
    const entry = socket.topics.get(topic)
    if (!entry) return
    socket.topics.delete(topic)
    if (entry.meta)
      for (const s of everyone(topic))
        push(s, [
          null,
          null,
          topic,
          'presence_diff',
          {joins: {}, leaves: {[entry.key]: {metas: [{phx_ref: entry.ref, ...entry.meta}]}}},
        ])
  }
  let counter = 0
  wss.on('connection', socket => {
    socket.topics = new Map()
    socket.user = null
    sockets.add(socket)
    socket.on('close', () => {
      sockets.delete(socket)
      for (const topic of [...socket.topics.keys()]) leave(socket, topic)
    })
    socket.on('message', async (raw, binary) => {
      const m = meter(socket.user)
      m.wsOut++
      m.wsOutBytes += raw.length
      if (binary) {
        // Broadcast binário do protocolo 2.0.0.
        const [, a, b, c, d, e, encoding] = raw
        let at = 7 + a + b
        const topic = raw.subarray(at, (at += c)).toString(),
          event = raw.subarray(at, (at += d)).toString()
        at += e
        const payload = encoding === 1 ? JSON.parse(raw.subarray(at).toString()) : null
        if (!socket.topics.has(topic)) return
        for (const s of everyone(topic))
          if (s !== socket) push(s, [null, null, topic, 'broadcast', {type: 'broadcast', event, payload}])
        return
      }
      const [join, ref, topic, event, payload] = JSON.parse(raw.toString())
      const reply = (status, data = {}) => push(socket, [join, ref, topic, 'phx_reply', {status, response: data}])
      if (event === 'heartbeat') return reply('ok')
      if (event === 'access_token') return
      if (event === 'phx_leave') {
        leave(socket, topic)
        return reply('ok')
      }
      if (event === 'phx_join') {
        socket.user = userOf(payload.access_token ?? '') ?? socket.user
        if (offline.has(socket.user)) return socket.terminate()
        const config = payload.config ?? {},
          channel = topic.replace(/^realtime:/, '')
        if (config.private && !(await canUse(socket.user, channel)))
          return reply('error', {
            reason: 'Unauthorized: You do not have permissions to read from this Channel topic: ' + channel,
          })
        const changes = (config.postgres_changes ?? []).map(c => ({...c, id: ++counter}))
        socket.topics.set(topic, {changes, key: config.presence?.key || 'p' + ++counter, ref: String(++counter)})
        reply('ok', {postgres_changes: changes})
        push(socket, [join, null, topic, 'presence_state', presence(topic)])
        return
      }
      if (event === 'presence' && socket.topics.has(topic)) {
        const entry = socket.topics.get(topic)
        entry.meta = payload.event === 'track' ? (payload.payload ?? {}) : null
        reply('ok')
        for (const s of everyone(topic))
          push(s, [
            null,
            null,
            topic,
            'presence_diff',
            {joins: entry.meta ? {[entry.key]: {metas: [{phx_ref: entry.ref, ...entry.meta}]}} : {}, leaves: {}},
          ])
      }
    })
  })
  // Cada assinante só recebe a linha que a RLS dele deixa ler, com as colunas concedidas.
  async function publish(changes) {
    for (const change of changes) {
      if (!published.has(change.tab)) continue
      for (const socket of [...sockets])
        for (const [topic, entry] of socket.topics)
          for (const want of entry.changes) {
            if (want.table !== change.tab || (want.event !== '*' && want.event !== change.op)) continue
            const row = change.new_row ?? change.old_row
            if (want.filter) {
              const [, column, value] = want.filter.match(/^(\w+)=eq\.(.*)$/) ?? []
              if (String(row[column]) !== value) continue
            }
            const keys = columns.get(change.tab)
            const readable = await asUser(
              socket.user,
              async tx => {
                const allowed = (
                  await tx.query(
                    `select a.attname c from pg_attribute a where a.attrelid=$1::regclass and a.attnum>0 and not a.attisdropped
                    and has_column_privilege($1::regclass,a.attnum,'select')`,
                    ['public.' + change.tab]
                  )
                ).rows.map(r => r.c)
                if (change.op === 'DELETE') return allowed
                const id = allowed.includes('id') ? 'id' : allowed.includes('key') ? 'key' : allowed[0]
                if (!id) return null
                const seen = await tx.query(
                  `select 1 from public.${name(change.tab)} where ${name(id)}=${lit(row[id])} limit 1`
                )
                return seen.rows.length ? allowed : null
              },
              true
            ).catch(() => null)
            if (!readable) continue
            const only = source =>
              source && Object.fromEntries(Object.entries(source).filter(([k]) => readable.includes(k)))
            const bytes = push(socket, [
              null,
              null,
              topic,
              'postgres_changes',
              {
                ids: [want.id],
                data: {
                  schema: 'public',
                  table: change.tab,
                  type: change.op,
                  commit_timestamp: new Date().toISOString(),
                  columns: keys.filter(k => readable.includes(k.name)),
                  record: only(change.new_row) ?? {},
                  ...(change.op !== 'INSERT' && {old_record: {}}),
                  errors: null,
                },
              },
            ])
            meter(socket.user).feedBytes += bytes
          }
    }
  }

  await new Promise(done => server.listen(port, '127.0.0.1', done))
  const url = 'http://127.0.0.1:' + server.address().port
  return {
    url,
    db,
    files,
    log,
    stats,
    meter,
    asUser,
    admin: work => exclusive(() => work(db)),
    resetStats: () => {
      stats.clear()
      log.length = 0
    },
    sockets,
    cut: user => {
      offline.add(user)
      for (const s of sockets) if (s.user === user) s.terminate()
    },
    restore: user => offline.delete(user),
    session(person) {
      people.set(person.id, {
        id: person.id,
        email: person.email,
        aud: 'authenticated',
        role: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: '2026-01-01T00:00:00Z',
      })
      return {
        access_token: tokenFor(person),
        refresh_token: 'lab',
        token_type: 'bearer',
        expires_in: 86400,
        expires_at: Math.floor(Date.now() / 1000) + 86400,
        user: people.get(person.id),
      }
    },
    async close() {
      for (const s of sockets) s.terminate()
      wss.close()
      server.closeAllConnections()
      await new Promise(done => server.close(done))
      await db.close()
    },
  }
}
