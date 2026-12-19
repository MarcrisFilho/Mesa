import test from 'node:test'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {mesaDatabase, testId as id} from './helpers/mesa-database.mjs'

// 1 mestre, 2 jogadores na campanha e 1 pessoa de fora.
const MASTER = 1,
  ANA = 2,
  BETO = 3,
  OUTSIDER = 4
const CASE = id(100),
  OTHER = id(101)

async function fixture() {
  const db = await mesaDatabase()
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0]
  const reset = () => db.exec('reset role')
  const as = n =>
    db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false)`)
  for (const n of [MASTER, ANA, BETO, OUTSIDER]) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), n + '@x.test'])
    await db.query(
      `insert into public.managed_accounts(user_id,username,display_name,role,active,must_change_password)
       values($1,$2,$3,$4,true,false) on conflict(user_id) do update set role=excluded.role,active=true,must_change_password=false`,
      [id(n), 'conta' + n, 'Conta ' + n, n === MASTER || n === OUTSIDER ? 'master' : 'player']
    )
  }
  await db.query('insert into public.campaigns(id,owner_id,name) values($1,$2,$3),($4,$5,$6)', [
    CASE,
    id(MASTER),
    'A Obsessão',
    OTHER,
    id(OUTSIDER),
    'Outra',
  ])
  await db.query('insert into public.campaign_members(campaign_id,user_id) values($1,$2),($1,$3)', [
    CASE,
    id(ANA),
    id(BETO),
  ])
  let counter = 5000
  const next = () => id(++counter)
  const sync = async (n, since = null, seeAs = null) => {
    await as(n)
    return (await one('select public.case_sync($1,$2,$3) r', [CASE, since, seeAs])).r
  }
  const apply = async (n, ops, op = next()) => {
    await as(n)
    return (await one('select public.case_apply($1,$2,$3) r', [CASE, op, JSON.stringify(ops)])).r
  }
  const feed = async n => {
    await as(n)
    return (await db.query('select seq,payload from public.case_feed')).rows
  }
  const asset = async n => {
    await reset()
    const row = await one(
      `insert into public.media_assets(uploaded_by,campaign_id,slot,visibility,mime_type,byte_size)
       values($1,$2,'image','private','image/webp',100) returning id,object_path`,
      [id(MASTER), n ?? CASE]
    )
    await db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [row.object_path])
    return row
  }
  const document = async (title, pages) => {
    await as(MASTER)
    const doc = (
      await one('insert into public.case_documents(campaign_id,title,master_note) values($1,$2,$3) returning id', [
        CASE,
        title,
        'SEGREDO DO MESTRE',
      ])
    ).id
    const saved = (
      await db.query('select * from public.case_save_pages($1,$2) order by position', [doc, JSON.stringify(pages)])
    ).rows
    return {doc, pages: saved}
  }
  const deliver = async (doc, spec, delivery = next()) => {
    await as(MASTER)
    const r = (await one('select public.case_deliver($1,$2,$3) r', [doc, delivery, JSON.stringify(spec)])).r
    return {delivery, r}
  }
  const update = async (delivery, patch) => {
    await as(MASTER)
    return (await one('select public.case_update_delivery($1,$2) r', [delivery, JSON.stringify(patch)])).r
  }
  const readable = async (n, path) => {
    await as(n)
    return (
      (await one("select count(*)::int n from storage.objects where bucket_id='mesa-images' and name=$1", [path])).n > 0
    )
  }
  return {db, one, as, reset, next, sync, apply, feed, asset, document, deliver, update, readable}
}
const note = (id, v = {}) => ({t: 'item', op: 'add', id, v: {kind: 'note', x: 0, y: 0, w: 200, h: 160, ...v}})
const place = (id, v = {}) => ({id, x: 10, y: 20, w: 240, h: 280, ...v})

test('sigilo: pista não entregue nunca chega a outro jogador por nenhum caminho', async () => {
  const f = await fixture()
  try {
    const front = await f.asset(),
      hidden = await f.asset()
    const {doc, pages} = await f.document('Laudo PALAVRASECRETA', [
      {asset: front.id, w: 800, h: 1000, body: 'texto visivel da capa'},
      {asset: hidden.id, w: 800, h: 1000, body: 'CULPADO mordomo'},
    ])
    for (const n of [MASTER, ANA, BETO]) await f.sync(n)
    // Nada entregue: nem existência, nem arquivo.
    for (const n of [ANA, BETO]) {
      const text = JSON.stringify(await f.sync(n))
      assert.ok(!text.includes('PALAVRASECRETA') && !text.includes(doc) && !text.includes(front.id))
      assert.equal(await f.readable(n, front.object_path), false)
    }
    // Só a primeira página, só para Ana.
    const item = f.next()
    const {delivery} = await f.deliver(doc, {
      title: 'Laudo',
      audience: 'some',
      readers: [id(ANA)],
      pages: [{page: pages[0].id, text: true}],
      place: place(item),
    })
    const ana = await f.sync(ANA)
    assert.equal(ana.change.deliveries.length, 1)
    assert.equal(ana.change.deliveries[0].pages.length, 1)
    assert.equal(ana.change.items[0].id, item)
    const anaText = JSON.stringify(ana)
    for (const leak of [
      'PALAVRASECRETA',
      'SEGREDO DO MESTRE',
      'CULPADO',
      doc,
      pages[0].id,
      pages[1].id,
      hidden.id,
      'readers',
    ])
      assert.ok(!anaText.includes(leak), 'vazou ' + leak)
    assert.equal(ana.change.deliveries[0].reserved, true)
    assert.equal(await f.readable(ANA, front.object_path), true)
    assert.equal(await f.readable(ANA, hidden.object_path), false, 'página não entregue')
    // Beto: snapshot, aviso, busca, leitura, arquivo e metadado.
    const beto = JSON.stringify(await f.sync(BETO))
    for (const leak of [delivery, item, front.id, 'Laudo']) assert.ok(!beto.includes(leak), 'vazou para Beto: ' + leak)
    assert.equal((await f.feed(BETO))[0].seq, 0, 'a sequência dele não anda com movimento secreto')
    assert.equal((await f.feed(ANA)).length, 1, 'cada um lê só a própria linha')
    assert.equal(await f.readable(BETO, front.object_path), false)
    await f.as(BETO)
    assert.equal((await f.db.query('select id from public.media_assets where id=$1', [front.id])).rows.length, 0)
    assert.deepEqual((await f.one("select public.case_search($1,'visivel') r", [CASE])).r, [])
    await assert.rejects(f.db.query('select public.case_read_delivery($1)', [delivery]), /indisponível/)
    for (const table of ['documents', 'pages', 'folders'])
      assert.equal((await f.db.query(`select * from public.case_${table}`)).rows.length, 0)
    for (const table of [
      'deliveries',
      'delivery_pages',
      'delivery_readers',
      'items',
      'links',
      'marks',
      'comments',
      'boards',
      'operations',
    ])
      await assert.rejects(f.db.query(`select * from public.case_${table}`), /permission denied/)
    // Tentar agir sobre o que não vê responde igual a "não existe".
    const tries = await f.apply(BETO, [
      {t: 'item', op: 'set', id: item, v: {x: 1}},
      {t: 'item', op: 'del', id: item},
      {t: 'item', op: 'set', id: f.next(), v: {x: 1}},
      {t: 'item', op: 'add', id: f.next(), v: {kind: 'evidence', delivery, x: 0, y: 0, w: 10, h: 10}},
      {t: 'comment', op: 'add', id: f.next(), v: {item, body: 'oi'}},
    ])
    assert.deepEqual(
      tries.results.map(r => r.error),
      Array(5).fill('missing')
    )
    // Ana liga a pista reservada a uma nota comum: Beto recebe a nota, nunca o fio.
    const shared = f.next(),
      link = f.next(),
      comment = f.next()
    await f.apply(ANA, [
      note(shared, {data: {text: 'nota aberta'}}),
      {t: 'link', op: 'add', id: link, v: {from: shared, to: item, title: 'ELO'}},
      {t: 'comment', op: 'add', id: comment, v: {item, body: 'COCHICHO'}},
    ])
    const after = JSON.stringify([await f.sync(BETO), await f.feed(BETO)])
    assert.ok(after.includes('nota aberta'))
    for (const leak of [link, 'ELO', 'COCHICHO', item]) assert.ok(!after.includes(leak), 'vazou ' + leak)
    // Busca de quem tem acesso encontra o texto entregue e só ele.
    await f.as(ANA)
    assert.equal((await f.one("select public.case_search($1,'VISÍVEL') r", [CASE])).r.length, 1)
    assert.deepEqual((await f.one("select public.case_search($1,'culpado') r", [CASE])).r, [])
    // Quem é de fora não entra.
    await assert.rejects(f.sync(OUTSIDER), /indisponível/)
    await assert.rejects(f.apply(OUTSIDER, [note(f.next())]), /indisponível/)
    await f.as(ANA)
    await assert.rejects(f.db.query('select public.case_deliver($1,$2,$3)', [doc, f.next(), '{}']), /indisponível/)
    await assert.rejects(
      f.db.query('select public.case_update_delivery($1,$2)', [delivery, '{"audience":"all"}']),
      /indisponível/
    )
    await assert.rejects(f.sync(ANA, null, id(BETO)), /indisponível/, 'jogador não usa "ver como"')
  } finally {
    await f.db.close()
  }
})

test('ver como jogador, revelar a todos e revogar', async () => {
  const f = await fixture()
  try {
    const image = await f.asset()
    const {doc, pages} = await f.document('Foto', [
      {asset: image.id, w: 800, h: 600, body: 'TEXTO OCR'},
      {asset: image.id, side: 'back', body: 'VERSO'},
    ])
    for (const n of [MASTER, ANA, BETO]) await f.sync(n)
    const item = f.next()
    const {delivery} = await f.deliver(doc, {
      audience: 'some',
      readers: [],
      pages: [{page: pages[0].id}],
      place: place(item),
    })
    assert.ok(!('deliveries' in (await f.sync(ANA)).change), 'preparada não aparece')
    await f.update(delivery, {audience: 'all'})
    const delta = (await f.feed(BETO))[0].payload
    assert.equal(delta.deliveries[0].id, delivery)
    assert.equal(delta.items[0].id, item)
    assert.ok(!JSON.stringify(delta).includes('TEXTO OCR'))
    assert.ok(!('text' in delta.deliveries[0].pages[0]), 'texto só vai quando marcado')
    // O que o mestre confere é o que a pessoa recebe.
    const preview = await f.sync(MASTER, null, id(BETO)),
      real = await f.sync(BETO)
    assert.deepEqual(preview.change.deliveries, real.change.deliveries)
    assert.deepEqual(preview.change.items, real.change.items)
    // Virar a foto depois.
    await f.update(delivery, {add_pages: [{page: pages[1].id, text: true}]})
    assert.deepEqual(
      (await f.sync(BETO)).change.deliveries[0].pages.map(p => p.side ?? 'front'),
      ['front', 'back']
    )
    // Recorte, marcação e comentário do jogador sobrevivem à revogação, mas ninguém mais lê.
    const page = (await f.sync(ANA)).change.deliveries[0].pages[0].id
    const crop = f.next(),
      mark = f.next()
    const made = await f.apply(ANA, [
      {
        t: 'item',
        op: 'add',
        id: crop,
        v: {kind: 'crop', delivery, page, x: 0, y: 0, w: 100, h: 80, data: {rect: [0.1, 0.1, 0.2, 0.2]}},
      },
      {t: 'mark', op: 'add', id: mark, v: {page, kind: 'rect', shape: {r: [0, 0, 1, 1]}}},
    ])
    assert.ok(made.results.every(r => r.ok))
    const before = await f.sync(BETO)
    await f.update(delivery, {revoked: true})
    assert.deepEqual((await f.feed(BETO))[0].payload, {reset: true}, 'sem lista do que sumiu')
    const gone = await f.sync(BETO, before.at)
    assert.equal(gone.full, true, 'sincronização antiga vira carga completa')
    assert.ok(!('items' in gone.change) && !('marks' in gone.change) && !('deliveries' in gone.change))
    assert.equal(await f.readable(BETO, image.object_path), false)
    await assert.rejects(f.db.query('select public.case_read_delivery($1)', [delivery]), /indisponível/)
    assert.equal((await f.sync(MASTER)).change.items.length, 2, 'o mestre ainda vê')
    // Apagar o original exige revogar; cartão apagado não apaga documento.
    await f.update(delivery, {revoked: false})
    assert.equal((await f.sync(BETO)).change.items.length, 2)
    await f.apply(MASTER, [{t: 'item', op: 'del', id: item}])
    assert.equal((await f.one('select count(*)::int n from public.case_documents')).n, 1)
    await assert.rejects(f.db.query('select public.case_delete_document($1)', [doc]), /Revogue/)
    await f.update(delivery, {revoked: true})
    await f.db.query('select public.case_delete_document($1)', [doc])
    assert.deepEqual(
      (await f.db.query('select * from public.pending_tabletop_images()')).rows.map(r => r.object_path),
      [image.object_path],
      'arquivo órfão entra na fila de limpeza'
    )
  } finally {
    await f.db.close()
  }
})

test('anotação pessoal é só do autor, inclusive para o mestre', async () => {
  const f = await fixture()
  try {
    for (const n of [MASTER, ANA, BETO]) await f.sync(n)
    const own = f.next()
    await f.apply(ANA, [note(own, {private: true, data: {text: 'DIARIO'}})])
    for (const n of [MASTER, BETO]) {
      assert.ok(!JSON.stringify([await f.sync(n), await f.feed(n)]).includes('DIARIO'))
      assert.equal((await f.apply(n, [{t: 'item', op: 'set', id: own, v: {x: 5}}])).results[0].error, 'missing')
    }
    assert.ok(
      !JSON.stringify(await f.sync(MASTER, null, id(ANA))).includes('DIARIO'),
      '"ver como" não abre nota pessoal'
    )
    await f.apply(ANA, [{t: 'item', op: 'set', id: own, v: {private: false}, was: {private: true}}])
    assert.equal((await f.feed(BETO))[0].payload.items[0].id, own)
    const at = (await f.sync(BETO)).at
    await f.apply(ANA, [{t: 'item', op: 'set', id: own, v: {private: true}, was: {private: false}}])
    assert.deepEqual((await f.feed(BETO))[0].payload, {reset: true})
    assert.ok(!('items' in (await f.sync(BETO, at)).change))
  } finally {
    await f.db.close()
  }
})

test('escrita: idempotência, conflito por campo, trava, permissões e desfazer', async () => {
  const f = await fixture()
  try {
    for (const n of [MASTER, ANA, BETO]) await f.sync(n)
    const a = f.next(),
      b = f.next(),
      link = f.next(),
      op = f.next()
    const ops = [
      note(a, {data: {text: 'um', color: 'kraft'}}),
      note(b, {x: 300}),
      {t: 'link', op: 'add', id: link, v: {from: a, to: b}},
    ]
    const first = await f.apply(ANA, ops, op)
    assert.ok(first.results.every(r => r.ok))
    assert.equal((await f.apply(ANA, ops, op)).repeated, true)
    assert.equal((await f.sync(BETO)).change.items.length, 2, 'repetir não duplica')
    await assert.rejects(f.apply(ANA, [note(f.next())], op), /outro conteúdo/)
    // Beto move, Ana edita o texto com a revisão antiga: campos diferentes convivem.
    assert.ok((await f.apply(BETO, [{t: 'item', op: 'set', id: a, rev: 1, v: {x: 50}, was: {x: 0}}])).results[0].ok)
    assert.ok(
      (
        await f.apply(ANA, [
          {t: 'item', op: 'set', id: a, rev: 1, v: {data: {text: 'dois'}}, was: {data: {text: 'um'}}},
        ])
      ).results[0].ok
    )
    // Ana tenta mover partindo de um x que já mudou.
    assert.equal(
      (await f.apply(ANA, [{t: 'item', op: 'set', id: a, rev: 1, v: {x: 9}, was: {x: 0}}])).results[0].error,
      'conflict'
    )
    const now = (await f.sync(ANA)).change.items.find(i => i.id === a)
    assert.deepEqual([now.x, now.data.text, now.data.color, now.by], [50, 'dois', 'kraft', undefined])
    // Autoria e permissão.
    assert.equal(
      (await f.apply(BETO, [{t: 'item', op: 'set', id: a, rev: now.rev, v: {data: {text: 'x'}}}])).results[0].error,
      'denied'
    )
    assert.equal((await f.apply(BETO, [{t: 'item', op: 'del', id: a}])).results[0].error, 'denied')
    await f.as(ANA)
    await assert.rejects(f.db.query("select public.case_settings($1,'{}')", [CASE]), /indisponível/)
    await f.as(MASTER)
    await f.db.query('select public.case_settings($1,$2)', [
      CASE,
      JSON.stringify({permissions: {users: {[id(BETO)]: {move: false, link: false}}}}),
    ])
    assert.deepEqual((await f.feed(BETO))[0].payload.board.rights.move, false)
    assert.ok(!('permissions' in (await f.feed(BETO))[0].payload.board), 'jogador não vê a regra dos outros')
    assert.equal(
      (await f.apply(BETO, [{t: 'item', op: 'set', id: a, rev: now.rev, v: {x: 1}}])).results[0].error,
      'denied'
    )
    assert.equal(
      (await f.apply(BETO, [{t: 'link', op: 'add', id: f.next(), v: {from: a, to: b}}])).results[0].error,
      'denied'
    )
    // Trava do mestre.
    await f.apply(MASTER, [{t: 'item', op: 'set', id: b, rev: 1, v: {lock: 2}}])
    assert.equal((await f.apply(ANA, [{t: 'item', op: 'set', id: b, rev: 2, v: {x: 1}}])).results[0].error, 'locked')
    assert.equal((await f.apply(ANA, [{t: 'item', op: 'set', id: b, rev: 2, v: {lock: 0}}])).results[0].error, 'locked')
    // Apagar um cartão esconde o fio; desfazer devolve os dois.
    const at = (await f.sync(BETO)).at
    await f.apply(ANA, [{t: 'item', op: 'del', id: a}])
    const gone = await f.sync(BETO, at)
    assert.deepEqual(gone.change.gone, [a])
    assert.ok(!('links' in (await f.sync(BETO)).change))
    await f.apply(ANA, [{t: 'item', op: 'undel', id: a}])
    const back = (await f.feed(BETO))[0].payload
    assert.equal(back.items[0].id, a)
    assert.equal(back.links[0].id, link)
    // Entrada inválida não derruba o lote nem grava lixo.
    const mixed = await f.apply(ANA, [
      note(f.next(), {w: -5}),
      {t: 'item', op: 'add', id: 'não é uuid', v: {}},
      {t: 'zzz', op: 'add', id: f.next()},
      {t: 'link', op: 'add', id: f.next(), v: {from: a, to: a}},
      note(f.next(), {data: {text: 'ok'}}),
    ])
    assert.deepEqual(
      mixed.results.map(r => r.error ?? 'ok'),
      ['invalid', 'invalid', 'invalid', 'missing', 'ok']
    )
    // Comentários, respostas e menções.
    const c = f.next(),
      r = f.next()
    await f.apply(ANA, [
      {t: 'comment', op: 'add', id: c, v: {item: a, body: 'E se?', mentions: [id(BETO), id(OUTSIDER)]}},
    ])
    await f.apply(BETO, [{t: 'comment', op: 'add', id: r, v: {item: a, parent: c, body: 'Será'}}])
    const talk = (await f.sync(ANA)).change.comments
    assert.deepEqual(talk.find(x => x.id === c).mentions, [id(BETO)], 'menção só a participante')
    assert.equal(talk.find(x => x.id === r).parent, c)
    assert.equal(
      (await f.apply(BETO, [{t: 'comment', op: 'set', id: c, rev: 1, v: {body: 'troquei'}}])).results[0].error,
      'denied'
    )
    // Desativar o módulo fecha para os jogadores.
    await f.as(MASTER)
    await f.db.query(`select public.case_settings($1,'{"enabled":false}')`, [CASE])
    assert.deepEqual(await f.sync(ANA), {disabled: true})
    await assert.rejects(f.apply(ANA, [note(f.next())]), /indisponível/)
    assert.equal((await f.sync(MASTER)).role, 'master')
  } finally {
    await f.db.close()
  }
})

test('acervo: versões, importação de pistas, pastas, canal e exclusão da campanha', async () => {
  const f = await fixture()
  try {
    const image = await f.asset(),
      foreign = await f.asset(OTHER)
    const {doc, pages} = await f.document('Relatório', [{asset: image.id, body: 'v1'}])
    await assert.rejects(
      f.db.query('select public.case_save_pages($1,$2)', [doc, JSON.stringify([{asset: foreign.id}])]),
      /Imagem/
    )
    const {delivery} = await f.deliver(doc, {audience: 'all', pages: [{page: pages[0].id, text: true}]})
    await f.db.query('select * from public.case_save_pages($1,$2,true)', [doc, JSON.stringify([{body: 'v2'}])])
    await f.as(ANA)
    assert.deepEqual(
      Object.values((await f.one('select public.case_read_delivery($1) r', [delivery])).r),
      ['v1'],
      'entrega guarda a versão dela'
    )
    await f.as(MASTER)
    await assert.rejects(f.db.query('select public.case_delete_page($1)', [pages[0].id]), /já foi entregue/)
    await f.db.query(
      "insert into public.campaign_clues(campaign_id,title,description) values($1,'Chave','Enferrujada')",
      [CASE]
    )
    assert.equal((await f.one('select public.case_import_clues($1) n', [CASE])).n, 1)
    assert.equal((await f.one('select public.case_import_clues($1) n', [CASE])).n, 0, 'importar de novo não duplica')
    const folder = async (parent, campaign = CASE) =>
      (
        await f.one("insert into public.case_folders(campaign_id,parent_id,name) values($1,$2,'P') returning id", [
          campaign,
          parent,
        ])
      ).id
    let parent = await folder(null)
    const root = parent
    for (let n = 0; n < 3; n++) parent = await folder(parent)
    await assert.rejects(folder(parent), /quatro níveis/)
    await assert.rejects(
      f.db.query('update public.case_folders set parent_id=$1 where id=$2', [parent, root]),
      /dentro dela/
    )
    await assert.rejects(folder(null, OTHER), /row-level security/)
    for (const [n, expected] of [
      [MASTER, true],
      [ANA, true],
      [OUTSIDER, false],
    ]) {
      await f.as(n)
      assert.equal((await f.one("select private.case_channel('case:'||$1) ok", [CASE])).ok, expected)
      assert.equal((await f.one("select private.case_channel('case:x') ok")).ok, false)
    }
    // Sair da campanha corta tudo na hora.
    await f.sync(ANA)
    await f.reset()
    await f.db.query('delete from public.campaign_members where user_id=$1', [id(ANA)])
    await assert.rejects(f.sync(ANA), /indisponível/)
    assert.equal(await f.readable(ANA, image.object_path), false)
    await f.reset()
    await f.db.query('delete from public.campaigns where id=$1', [CASE])
    for (const table of ['documents', 'items', 'deliveries', 'feed', 'boards'])
      assert.equal((await f.one(`select count(*)::int n from public.case_${table}`)).n, 0)
  } finally {
    await f.db.close()
  }
})

test('jogador põe o próprio arquivo na mesa, sem alcançar o que é do mestre', async () => {
  const f = await fixture()
  try {
    for (const n of [MASTER, ANA, BETO]) await f.sync(n)
    const draft = async n => {
      await f.as(n)
      const row = await f.one(
        `insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size)
         values($1,'image','private','image/webp',100) returning id,object_path`,
        [CASE]
      )
      await f.db.query("insert into storage.objects(bucket_id,name) values('mesa-images',$1)", [row.object_path])
      return row
    }
    const upload = async (n, pages, delivery = f.next(), spec = {}) => {
      await f.as(n)
      const item = f.next()
      const body = {title: 'Foto do bar', kind: 'photo', pages, place: place(item), ...spec}
      const {r} = await f.one('select public.case_upload($1,$2,$3) r', [CASE, delivery, JSON.stringify(body)])
      return {delivery, item, r}
    }
    const photo = await draft(ANA)
    assert.equal(await f.readable(BETO, photo.object_path), false, 'rascunho é só de quem enviou')
    assert.equal(await f.readable(ANA, photo.object_path), true)
    const {delivery, item} = await upload(ANA, [{asset: photo.id, w: 80, h: 60, body: 'LEGENDA'}])
    const seen = (await f.feed(BETO))[0].payload
    assert.equal(seen.deliveries[0].author, id(ANA))
    assert.equal(seen.deliveries[0].download, true)
    assert.equal(seen.items[0].id, item)
    assert.equal(await f.readable(BETO, photo.object_path), true)
    await f.as(ANA)
    assert.equal((await f.one("select public.case_search($1,'legenda') r", [CASE])).r.length, 1)
    assert.equal((await upload(ANA, [{asset: photo.id}], delivery)).r.repeated, true, 'repetir não duplica')
    // O documento entra no acervo do mestre, e só dele.
    await f.as(MASTER)
    assert.equal((await f.one('select author_id from public.case_documents')).author_id, id(ANA))
    await f.as(BETO)
    assert.equal((await f.db.query('select * from public.case_documents')).rows.length, 0)
    // Publicada, a imagem deixa de ser rascunho.
    await f.as(ANA)
    assert.equal((await f.db.query('delete from public.media_assets where id=$1', [photo.id])).affectedRows, 0)
    // O id de uma imagem secreta, ou de outra pessoa, não vira documento.
    const secret = await f.asset(),
      other = await draft(BETO),
      foreign = await f.asset(OTHER)
    for (const row of [secret, other, foreign, photo])
      for (const key of ['asset', 'preview'])
        await assert.rejects(upload(ANA, [{[key]: row.id, body: 'x'}]), /Imagem indisponível/)
    await assert.rejects(upload(ANA, []), /Arquivo inválido/)
    await assert.rejects(upload(OUTSIDER, [{body: 'x'}]), /indisponível/)
    await assert.rejects(upload(BETO, [{body: 'x'}], delivery), /./, 'id de entrega alheia')
    // Jogador não envia para outra campanha nem com outro tipo de vínculo.
    await f.as(ANA)
    for (const [campaign, slot, visibility] of [
      [OTHER, 'image', 'private'],
      [CASE, 'cover', 'private'],
      [CASE, 'image', 'target'],
    ])
      await assert.rejects(
        f.db.query(
          "insert into public.media_assets(campaign_id,slot,visibility,mime_type,byte_size) values($1,$2,$3,'image/webp',9)",
          [campaign, slot, visibility]
        ),
        /row-level security/
      )
    // Envio abandonado: cada um só devolve o que é seu.
    await f.db.query('select public.case_discard_uploads($1,$2)', [CASE, [other.id, secret.id, photo.id]])
    await f.reset()
    assert.equal(
      (
        await f.one('select count(*)::int n from public.media_assets where id=any($1)', [
          [other.id, secret.id, photo.id],
        ])
      ).n,
      3
    )
    // O mestre desliga o envio.
    await f.as(MASTER)
    await f.db.query('select public.case_settings($1,$2)', [CASE, '{"permissions":{"all":{"upload":false}}}'])
    await assert.rejects(upload(ANA, [{body: 'x'}]), /não liberou/)
    await assert.rejects(draft(ANA), /row-level security/)
    await f.as(MASTER)
    await f.db.query('select public.case_settings($1,$2)', [CASE, '{"permissions":{}}'])
    // Só o autor apaga, e a tela dos outros recarrega.
    await f.as(BETO)
    await assert.rejects(f.db.query('select public.case_delete_upload($1)', [delivery]), /indisponível/)
    await f.as(ANA)
    await f.db.query('select public.case_delete_upload($1)', [delivery])
    assert.deepEqual((await f.feed(BETO))[0].payload, {reset: true})
    assert.ok(!('items' in (await f.sync(BETO)).change))
    assert.equal(await f.readable(BETO, photo.object_path), false)
    // Depois que o mestre recorta, o documento não some por baixo dele.
    const kept = await upload(ANA, [{body: 'carta'}])
    await f.as(MASTER)
    const doc = (await f.one('select id from public.case_documents')).id
    await f.db.query('select * from public.case_save_pages($1,$2)', [doc, '[{"body":"parte","origin":"crop"}]'])
    await f.as(ANA)
    await assert.rejects(f.db.query('select public.case_delete_upload($1)', [kept.delivery]), /Peça para ele/)
    // Do mestre: sem autor, e o texto escondido do arquivo não vai junto.
    const own = await draft(MASTER)
    await upload(MASTER, [{asset: own.id, body: 'OCULTO'}])
    const last = JSON.stringify((await f.feed(BETO))[0].payload)
    assert.ok(!last.includes('author_id') && !last.includes('"text"') && !last.includes('OCULTO'))
  } finally {
    await f.db.close()
  }
})

test('a reversão devolve o esquema anterior e põe as imagens na fila de limpeza', async () => {
  const name = '20261222120000_case_mural.sql'
  const db = await mesaDatabase({before: name})
  const file = folder => readFile(new URL(`../supabase/${folder}/${name}`, import.meta.url), 'utf8')
  const picture = async () =>
    (
      await db.query(`select 'f' k,p.oid::regprocedure::text n,pg_get_functiondef(p.oid)||coalesce(array_to_string(array(select a::text from unnest(p.proacl) a order by 1),' '),'') v
       from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname in ('public','private') and p.prokind='f'
       union all select 't',c.oid::regclass::text,c.relkind::text from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname in ('public','private')
       union all select 'p',tablename||'.'||policyname,coalesce(qual,'')||coalesce(with_check,'') from pg_policies
       union all select 'r',tablename,pubname from pg_publication_tables order by 1,2,3`)
    ).rows
  const before = await picture()
  await db.exec(await file('migrations'))
  assert.notDeepEqual(await picture(), before)
  await db.query('insert into auth.users(id,email) values($1,$2)', [id(1), 'm@x.test'])
  await db.query(
    "insert into public.managed_accounts(user_id,username,display_name,role,active) values($1,'mestre','Mestre','master',true) on conflict(user_id) do update set role='master',active=true",
    [id(1)]
  )
  await db.query("insert into public.campaigns(id,owner_id,name) values($1,$2,'Caso')", [CASE, id(1)])
  const asset = (
    await db.query(
      "insert into public.media_assets(campaign_id,uploaded_by,slot,mime_type,byte_size,visibility) values($1,$2,'image','image/webp',10,'private') returning id",
      [CASE, id(1)]
    )
  ).rows[0].id
  const doc = (
    await db.query("insert into public.case_documents(campaign_id,title,kind) values($1,'x','photo') returning id", [
      CASE,
    ])
  ).rows[0].id
  await db.query('insert into public.case_pages(campaign_id,document_id,position,asset_id) values($1,$2,1,$3)', [
    CASE,
    doc,
    asset,
  ])
  await db.exec(await file('rollbacks'))
  assert.deepEqual(await picture(), before)
  assert.equal((await db.query('select count(*)::int n from private.tabletop_image_cleanup')).rows[0].n, 1)
  // E a migração pode ser aplicada de novo.
  await db.exec(await file('migrations'))
})

test('a reversão do envio de arquivos devolve as funções anteriores', async () => {
  const name = '20261223120000_case_mural_uploads.sql'
  const db = await mesaDatabase({before: name})
  const file = folder => readFile(new URL(`../supabase/${folder}/${name}`, import.meta.url), 'utf8')
  const picture = async () =>
    (
      await db.query(`select p.oid::regprocedure::text n,pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') v from pg_proc p
       join pg_namespace s on s.oid=p.pronamespace where s.nspname in ('public','private') and p.prokind='f'
       union all select table_name||'.'||column_name,data_type from information_schema.columns where table_schema='public' order by 1,2`)
    ).rows
  const before = await picture()
  await db.exec(await file('migrations'))
  assert.notDeepEqual(await picture(), before)
  await db.exec(await file('rollbacks'))
  assert.deepEqual(await picture(), before)
  await db.exec(await file('migrations'))
})
