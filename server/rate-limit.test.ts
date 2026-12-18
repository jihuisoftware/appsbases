import test from 'node:test'
import assert from 'node:assert/strict'
import { database } from './db.ts'
import { clientAddress, countLoginAttempt } from './rate-limit.ts'

test('可信网关按客源限流，并发计数在窗口结束后重置',async t=>{
  assert.equal(clientAddress('127.0.0.1','192.0.2.2',true),'192.0.2.2')
  assert.equal(clientAddress('127.0.0.1','192.0.2.2',false),'127.0.0.1')
  assert.equal(clientAddress('192.0.2.3','192.0.2.2',true),'192.0.2.3')
  assert.equal(clientAddress('127.0.0.1','192.0.2.2, 192.0.2.3',true),'127.0.0.1')
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const attempts=await Promise.allSettled(Array.from({length:62},()=>countLoginAttempt(db,'192.0.2.2')))
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,60)
  const denied=attempts.filter(a=>a.status==='rejected')
  assert.deepEqual(denied.map(a=>a.reason.status),[429,429])
  await countLoginAttempt(db,'192.0.2.3')
  await db.transaction(sql=>sql.query("UPDATE login_limits SET starts_at=now()-interval '11 minutes'"))
  await countLoginAttempt(db,'192.0.2.2')
})
