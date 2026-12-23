// Saída curta para node --test: só falhas (com o erro) e o resumo.
export default async function* reporter(source) {
  const counts = {pass: 0, fail: 0, skip: 0}
  const started = Date.now()
  for await (const {type, data} of source) {
    const isFile = data?.nesting === 0 && data.name && data.file?.endsWith(data.name)
    if (type === 'test:pass' && !isFile) counts[data.skip ? 'skip' : 'pass'] += 1
    if (type === 'test:fail') {
      counts.fail += 1
      const error = data.details?.error
      const text = String(error?.cause?.stack ?? error?.cause ?? error?.message ?? 'sem detalhe')
      const where = data.file ? `${data.file.replace(`${process.cwd()}/`, '')}:${data.line ?? ''}` : ''
      yield `FALHOU ${data.name} (${where})\n${text.split('\n').slice(0, 25).join('\n')}\n\n`
    }
  }
  const seconds = Math.round((Date.now() - started) / 1000)
  yield `${counts.pass} passaram, ${counts.fail} falharam, ${counts.skip} pulados em ${seconds} s\n`
}
