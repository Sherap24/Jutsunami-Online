import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

export function createEdgeDb() {
  const data = new DatabaseSync(':memory:')
  data.exec(readFileSync('drizzle/0000_playtest.sql', 'utf8'))
  const DB = {
    prepare: (sql: string) => ({
      bind: (...args: (number | string)[]) => ({
        first: async <T>() => (data.prepare(sql).get(...args) ?? null) as T | null,
        run: async () => ({ meta: { changes: Number(data.prepare(sql).run(...args).changes) } }),
      }),
    }),
  }
  return { DB, data }
}
