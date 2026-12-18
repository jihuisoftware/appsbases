import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {migrate} from './migrations.ts'

test('旧库升级中断后可重试，重复执行保留任务、成员与发布指针',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
  const team=randomUUID(),actor=randomUUID()
  await db.query("INSERT INTO teams VALUES ($1,'测试')",[team])
  await db.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash) VALUES($1,$2,'fixture','甲','test')",[actor,team])
  await db.query("INSERT INTO tasks(id,team_id,title,stage,version,assignee) VALUES(gen_random_uuid(),$1,'交接','已完成',7,$2)",[team,actor])
  await db.query("INSERT INTO works(id,team_id,author,draft,published) VALUES(gen_random_uuid(),$1,$2,3,2)",[team,actor])
  const upgrade=(fail=false)=>db.transaction(tx=>migrate(tx,async script=>{
    await tx.exec(script)
    if(fail && script.includes('ADD COLUMN disabled'))throw Error('模拟中断')
  }))
  await assert.rejects(upgrade(true),/模拟中断/)
  assert.deepEqual((await db.query("SELECT to_regclass('schema_migrations') AS ledger")).rows,[{ledger:null}])
  await upgrade()
  await upgrade()
  assert.equal((await db.query('SELECT version FROM schema_migrations')).rows.length,4)
  assert.deepEqual((await db.query(`SELECT a.team_id,a.disabled,t.version,w.published,w.draft
    FROM accounts a JOIN tasks t ON a.id=t.assignee JOIN works w ON w.author=a.id`)).rows,
    [{team_id:team,disabled:false,version:7,published:2,draft:3}])
  await db.query("UPDATE schema_migrations SET checksum='invalid' WHERE version=2")
  await assert.rejects(upgrade(),/迁移历史/)
})
