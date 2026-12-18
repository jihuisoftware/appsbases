import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import type {Sql} from './db.ts'

// The original idempotent schema also initializes unversioned pilot databases.
const files=['schema.sql','migrations/002-members.sql','migrations/003-board.sql','migrations/004-workspace.sql','migrations/005-products.sql','migrations/006-console.sql','migrations/007-collaboration.sql']

export async function migrate(sql:Sql,exec:(script:string)=>Promise<unknown>,steps=files){
  await sql.query('SELECT pg_advisory_xact_lock(236184)')
  await sql.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version integer PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  )`)
  const {rows}=await sql.query<{version:number,checksum:string}>('SELECT version,checksum FROM schema_migrations ORDER BY version')
  if(rows.length>steps.length)throw Error('数据库版本高于当前程序')
  for(const [index,path] of steps.entries()){
    const version=index+1
    const script=await readFile(new URL(path,import.meta.url),'utf8')
    const checksum=createHash('sha256').update(script).digest('hex')
    if(index<rows.length){
      if(rows[index].version!==version || rows[index].checksum!==checksum)throw Error('迁移历史与文件不一致 '+path)
      continue
    }
    await exec(script)
    await sql.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)',[version,checksum])
  }
}
