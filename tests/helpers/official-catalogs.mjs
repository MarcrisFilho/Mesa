import {readFile} from 'node:fs/promises'

// Os seeds SQL são a fonte versionada dos catálogos depois da importação inicial.
// Cada registro oficial ocupa uma linha e termina com o JSON da coluna data.
export async function seededCatalog(migration, table) {
  const sql = await readFile(new URL(`../../supabase/migrations/${migration}`, import.meta.url), 'utf8')
  const section = sql.split(`insert into public.${table}(`)[1]?.split(/\non conflict|\ninsert into|\ncommit;/)[0]
  if (!section) throw new Error(`Seed ausente: ${table}`)
  return section
    .split(/\r?\n/)
    .filter(line => line.startsWith("('") && line.includes("'::jsonb"))
    .map(line => {
      const start = line.lastIndexOf(",'{")
      const end = line.lastIndexOf("'::jsonb")
      if (start < 0 || end < start) throw new Error(`Linha inválida no seed ${table}`)
      const data = JSON.parse(line.slice(start + 2, end).replaceAll("''", "'"))
      const prefix = line.slice(0, start + 1)
      const literals = [...prefix.matchAll(/'((?:''|[^'])*)'/g)].map(match => match[1].replaceAll("''", "'"))
      return {id: literals[0], literals, data}
    })
}
