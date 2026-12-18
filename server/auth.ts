import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Sql } from './db.ts'

const derive = promisify(scrypt)
export const token = () => randomBytes(32).toString('base64url')
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export class Failure extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export function requireValue(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new Failure(status, message)
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + ((await derive(password, salt, 64)) as Buffer).toString('hex')
}
export async function matches(password: string, hash?: string) {
  const [salt, hex] = (hash ?? '00000000000000000000000000000000:' + '0'.repeat(128)).split(':')
  return timingSafeEqual(await derive(password, salt, 64) as Buffer, Buffer.from(hex, 'hex')) && Boolean(hash)
}
export type Account = {id:string, team_id:string, login:string, display_name:string, can_edit:boolean, admin:boolean, editorial_role:'none'|'editor'|'publisher'}
export async function currentAccount(sql: Sql, cookie: string, lock:boolean | 'update' = false) {
  const value = cookie.match(/(?:^|;\s*)appsbases_session=([A-Za-z0-9_-]+)/)?.[1] ?? ''
  const {rows} = await sql.query<Account>(`SELECT a.id,a.team_id,a.login,a.display_name,a.can_edit,a.admin,a.editorial_role
    FROM sessions s JOIN accounts a ON a.id=s.account_id
    WHERE s.digest=$1 AND s.expires_at>now() AND NOT a.disabled ${lock==='update'?'FOR UPDATE OF a':lock ? 'FOR SHARE OF a' : ''}`, [digest(value)])
  requireValue(rows[0], 401, '请先登录团队工作区')
  if(lock){
    // A writer may have waited on a concurrent password reset. Recheck the session
    // after acquiring the account lock before accepting its mutation.
    const active=await sql.query('SELECT 1 FROM sessions WHERE digest=$1 AND account_id=$2 AND expires_at>now()',[digest(value),rows[0].id])
    requireValue(active.rows.length,401,'请重新登录团队工作区')
  }
  return rows[0]
}
export async function issueInvite(sql: Sql, team: string, edit: boolean, admin = false) {
  const value = token()
  await sql.query("INSERT INTO invitations(digest,team_id,can_edit,admin,expires_at) VALUES ($1,$2,$3,$4,now()+interval '24 hours')", [digest(value),team,edit,admin])
  return value
}
export async function session(sql: Sql, id: string) {
  const value = token()
  await sql.query("INSERT INTO sessions(digest,account_id,expires_at) VALUES ($1,$2,now()+interval '7 days')",[digest(value),id])
  return value
}

export async function cleanupExpired(sql:Sql){
  await sql.query("DELETE FROM login_limits WHERE starts_at <= now() - interval '10 minutes'")
  await sql.query('DELETE FROM pet_exports WHERE expires_at<=now()')
  await sql.query("DELETE FROM media_leases WHERE expires_at < now()-interval '1 day'")
  await sql.query('DELETE FROM sessions WHERE expires_at<=now()')
  await sql.query('DELETE FROM invitations WHERE expires_at<=now()')
}
