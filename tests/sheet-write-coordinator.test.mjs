import test from 'node:test'
import assert from 'node:assert/strict'
import {SheetWriteCoordinator} from '../src/lib/sheet-write-coordinator.js'
import {emptySheet, prepareSheetSave} from '../src/domain/character-sheet.js'

const waitFor = async predicate => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  throw new Error('Fila não terminou')
}
const fixture = () => {
  const sheet = emptySheet()
  sheet.resources = {pv: {current: 20, max: 30}, pe: {current: 10, max: 12}, sanidade: {current: 15, max: 20}}
  return {id: 'character', revision: 1, name: 'Agente', concept: '', sheet_data: sheet}
}
const make = (row, overrides = {}) => {
  let server = structuredClone(row)
  const calls = []
  const writer = new SheetWriteCoordinator({
    row,
    draft: {name: row.name, concept: row.concept, sheet_data: structuredClone(row.sheet_data)},
    prepare: draft => ({name: draft.name, concept: draft.concept, sheet_data: draft.sheet_data}),
    save: async (prior, payload) => {
      calls.push(['save', prior.revision, payload.name])
      server = {...server, ...structuredClone(payload), revision: server.revision + 1}
      return structuredClone(server)
    },
    load: async () => structuredClone(server),
    act: async op => {
      calls.push(['action', op.command_id, op.key, op.delta])
      server.sheet_data.resources[op.key].current += op.delta
      server.revision++
      return {id: op.command_id}
    },
    adapt: saved => ({name: saved.name, concept: saved.concept, sheet_data: structuredClone(saved.sheet_data)}),
    onChange: () => {},
    delay: 100000,
    ...overrides,
  })
  return {writer, calls, getServer: () => server}
}

test('cliques rápidos em PV/PE/SAN aparecem imediatamente e são serializados com IDs distintos', async () => {
  const {writer, calls, getServer} = make(fixture())
  try {
    writer.enqueueResource('pv', -1, 'Dano')
    writer.enqueueResource('pv', -1, 'Dano')
    writer.enqueueResource('pe', -2, 'Gasto')
    writer.enqueueResource('sanidade', -3, 'Perda')
    assert.deepEqual(writer.projectResources(), {pv: 18, pe: 8, sanidade: 12})
    await waitFor(() => writer.snapshot().status === 'saved')
    assert.deepEqual(getServer().sheet_data.resources, {
      pv: {current: 18, max: 30},
      pe: {current: 8, max: 12},
      sanidade: {current: 12, max: 20},
    })
    assert.equal(new Set(calls.map(call => call[1])).size, 4)
  } finally {
    writer.dispose()
  }
})

test('edições durante gravação geram nova versão sem resposta antiga sobrescrever o campo', async () => {
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  let saved = fixture(),
    count = 0
  const {writer} = make(saved, {
    save: async (prior, payload) => {
      count++
      if (count === 1) await gate
      saved = {...saved, ...structuredClone(payload), revision: saved.revision + 1}
      return structuredClone(saved)
    },
  })
  try {
    writer.edit(d => {
      d.name = 'Primeiro'
    })
    const first = writer.pump()
    writer.edit(d => {
      d.name = 'Segundo'
    })
    assert.equal(writer.snapshot().draft.name, 'Segundo')
    release()
    await first
    await waitFor(() => writer.snapshot().status === 'saved')
    assert.equal(writer.snapshot().draft.name, 'Segundo')
    assert.equal(saved.name, 'Segundo')
    assert.equal(count, 2)
  } finally {
    writer.dispose()
  }
})

test('autosave descarta retorno ao valor confirmado após normalização e mantém comando de recurso pendente', async () => {
  const row = fixture()
  row.sheet_data = prepareSheetSave(row, row).sheet_data
  const {writer, calls} = make(row, {
    prepare: (draft, prior) => {
      const {name, concept, sheet_data} = prepareSheetSave(draft, prior)
      return {name, concept, sheet_data}
    },
  })
  try {
    writer.edit(draft => {
      draft.name = 'Outro nome'
    })
    writer.edit(draft => {
      draft.name = ' Agente '
      draft.sheet_data = Object.fromEntries(Object.entries(draft.sheet_data).reverse())
    })
    writer.enqueueResource('pv', -1, 'Dano')
    await writer.flush()
    assert.deepEqual(
      calls.map(([kind]) => kind),
      ['action']
    )
    assert.equal(writer.base.name, 'Agente')
    assert.equal(writer.base.sheet_data.resources.pv.current, 19)
  } finally {
    writer.dispose()
  }
})

test('voltar ao valor anterior durante PATCH pendente grava a restauração após a confirmação', async () => {
  const row = fixture()
  const revisions = []
  let release
  const gate = new Promise(resolve => {
    release = resolve
  })
  const {writer} = make(row, {
    save: async (prior, payload) => {
      revisions.push(prior.revision)
      if (revisions.length === 1) await gate
      return {...prior, ...payload, revision: prior.revision + 1}
    },
  })
  try {
    writer.edit(draft => {
      draft.name = 'Enviado'
    })
    const saving = writer.pump()
    writer.edit(draft => {
      draft.name = row.name
    })
    release()
    await saving
    await writer.flush()
    assert.deepEqual(revisions, [1, 2])
    assert.equal(writer.base.name, row.name)
  } finally {
    writer.dispose()
  }
})

test('falha de rede mantém o comando otimista e tenta novamente com o mesmo ID', async () => {
  let attempts = 0,
    server = fixture(),
    firstId
  const {writer} = make(server, {
    act: async op => {
      attempts++
      firstId ??= op.command_id
      assert.equal(op.command_id, firstId)
      if (attempts === 1) throw new Error('Rede indisponível')
      server.sheet_data.resources[op.key].current += op.delta
      server.revision++
      return {id: op.command_id}
    },
    load: async () => structuredClone(server),
  })
  try {
    writer.enqueueResource('pv', -5, 'Dano')
    await waitFor(() => writer.snapshot().status === 'error')
    assert.equal(writer.projectResources().pv, 15)
    assert.equal(writer.snapshot().queue.length, 1)
    writer.retry()
    await waitFor(() => writer.snapshot().status === 'saved')
    assert.equal(attempts, 2)
    assert.equal(server.sheet_data.resources.pv.current, 15)
  } finally {
    writer.dispose()
  }
})

test('conflito externo preserva rascunho e bloqueia sobrescrita', () => {
  const {writer} = make(fixture())
  try {
    writer.edit(d => {
      d.name = 'Meu rascunho'
    })
    const external = fixture()
    external.revision = 2
    external.name = 'Outra sessão'
    external.sheet_data.resources.pv.current = 10
    assert.equal(writer.rebase(external), false)
    assert.equal(writer.snapshot().draft.name, 'Meu rascunho')
    assert.equal(writer.snapshot().conflict, true)
  } finally {
    writer.dispose()
  }
})

test('confirmação da RPC aplica somente o recurso alterado sem buscar a ficha inteira', async () => {
  let reads = 0
  const row = fixture(),
    {writer} = make(row, {
      act: async op => ({id: op.command_id, before_value: 20, after_value: 15, resulting_revision: 2}),
      load: async () => {
        reads++
        throw new Error('Leitura redundante')
      },
    })
  try {
    writer.enqueueResource('pv', -5, 'Dano')
    await waitFor(() => writer.snapshot().status === 'saved')
    assert.equal(reads, 0)
    assert.equal(writer.base.revision, 2)
    assert.equal(writer.base.sheet_data.resources.pv.current, 15)
  } finally {
    writer.dispose()
  }
})

test('alterações simultâneas de recursos são mescladas com rascunho e comando pendente', async () => {
  const {writer} = make(fixture())
  try {
    writer.edit(d => {
      d.name = 'Meu rascunho'
    })
    writer.enqueueResource('pe', -2, 'Gasto')
    const external = fixture()
    external.revision = 2
    external.sheet_data.resources.pv.current = 12
    assert.equal(writer.rebase(external), true)
    assert.equal(writer.snapshot().conflict, false)
    assert.equal(writer.snapshot().draft.name, 'Meu rascunho')
    assert.deepEqual(writer.projectResources(), {pv: 12, pe: 8, sanidade: 15})
  } finally {
    writer.dispose()
  }
})

test('revisão concorrente força releitura e reenvio idempotente do mesmo comando', async () => {
  let server = fixture(),
    reads = 0,
    attempts = 0,
    command
  const {writer} = make(structuredClone(server), {
    act: async op => {
      attempts++
      command ??= op.command_id
      assert.equal(op.command_id, command)
      if (attempts === 1) {
        server.sheet_data.resources.pe.current = 8
        server.revision = 2
        throw new Error('Revisão alterada')
      }
      const before = server.sheet_data.resources.pv.current
      server.sheet_data.resources.pv.current += op.delta
      server.revision++
      return {
        id: op.command_id,
        before_value: before,
        after_value: server.sheet_data.resources.pv.current,
        resulting_revision: server.revision,
      }
    },
    load: async () => {
      reads++
      return structuredClone(server)
    },
  })
  try {
    writer.enqueueResource('pv', -5, 'Dano')
    await waitFor(() => writer.snapshot().status === 'saved' || writer.snapshot().status === 'error')
    assert.equal(writer.snapshot().status, 'saved', writer.snapshot().error)
    assert.equal(attempts, 2)
    assert.equal(reads, 1)
    assert.equal(writer.base.sheet_data.resources.pv.current, 15)
    assert.equal(writer.base.sheet_data.resources.pe.current, 8)
  } finally {
    writer.dispose()
  }
})
