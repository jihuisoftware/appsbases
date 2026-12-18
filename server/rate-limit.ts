import { isIP } from 'node:net'
import { digest, Failure } from './auth.ts'
import type { Database,Sql } from './db.ts'

export function clientAddress(peer: string | undefined, forwarded: string | string[] | undefined, trustProxy: boolean) {
  const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1'
  if (trustProxy && local && typeof forwarded === 'string' && isIP(forwarded)) return forwarded
  return peer ?? 'unknown'
}

export async function countLoginAttempt(db: Database, address: string) {
  await db.transaction(sql=>countAttempt(sql,address,60))
}

export async function countAttempt(sql:Sql,source:string,limit:number){
  const {rows} = await sql.query(`INSERT INTO login_limits AS lim (source, starts_at, attempts)
      VALUES ($1, now(), 1) ON CONFLICT (source) DO UPDATE SET
        starts_at = CASE WHEN lim.starts_at <= now() - interval '10 minutes' THEN now() ELSE lim.starts_at END,
        attempts = CASE WHEN lim.starts_at <= now() - interval '10 minutes' THEN 1 ELSE lim.attempts + 1 END
      WHERE lim.starts_at <= now() - interval '10 minutes' OR lim.attempts < $2
      RETURNING attempts`, [digest(source),limit])
  if (!rows.length) throw new Failure(429, '尝试次数较多，请稍后重试')
}
