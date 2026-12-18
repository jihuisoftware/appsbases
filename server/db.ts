import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

export interface Sql {
  query<T = Record<string, unknown>>(query: string, params?: unknown[]): Promise<{rows: T[]}>
}
export interface Database {
  transaction<T>(work: (client: Sql) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export async function database(directory?: string, url?: string): Promise<Database> {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  if (!url) {
    const db = new PGlite(directory)
    await db.exec(schema)
    return {transaction: fn => db.transaction(tx => fn(tx)), close: () => db.close()}
  }
  const pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 5000 })
  pool.on('error', () => console.error('数据库空闲连接中断'))
  const result: Database = {
    async transaction(fn) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const result = await fn(client as Sql)
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally { client.release() }
    },
    close: () => pool.end()
  }
  await result.transaction(async sql => {
    await sql.query('SELECT pg_advisory_xact_lock(236184)')
    await sql.query(schema)
  })
  return result
}
