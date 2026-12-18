import {randomUUID,createHash} from 'node:crypto'
import {currentAccount,Failure,requireValue} from './auth.ts'
import type {Database} from './db.ts'
import {snapshotOf,type ArchiveEntry} from '../shared/agent-archive.ts'
import {validSource} from '../shared/task-transfer.ts'

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const columns='id,title,jsonb_array_length(messages) AS count,created_at'
const pageSize=30

export function agentArchive(db:Database,method:string,path:string,body:Record<string,unknown>,cookie:string,after:string|null) {
  return db.transaction(async sql=>{
    const user=await currentAccount(sql,cookie,method!=='GET')
    if(method!=='GET')requireValue(body.ownerId===user.id,409,'登录账号已更换，请重新核对目标账号')
    if(method==='GET' && path==='/'){
      requireValue(!after || uuid.test(after),400,'无效的分页位置')
      const params=after?[user.id,after]:[user.id]
      if(after)requireValue((await sql.query('SELECT 1 FROM agent_archives WHERE owner=$1 AND id=$2 FOR SHARE',params)).rows.length,
        409,'分页位置已失效，请刷新列表')
      const condition=after?' AND (created_at,id)<(SELECT created_at,id FROM agent_archives WHERE owner=$1 AND id=$2)':''
      const {rows}=await sql.query<ArchiveEntry>('SELECT '+columns+' FROM agent_archives WHERE owner=$1'+condition+' ORDER BY created_at DESC,id DESC LIMIT 31',params)
      return {user:{id:user.id,name:user.display_name,login:user.login},entries:rows.slice(0,pageSize),next:rows.length>pageSize?rows[pageSize-1].id:null}
    }
    if(method==='POST' && path==='/topics'){
      requireValue(validSource(body.source),400,'来源站点无效')
      requireValue(typeof body.localId==='string' && /^[A-Za-z0-9:_-]{1,128}$/.test(body.localId),400,'本机主题编号无效')
      let snapshot
      try{snapshot=snapshotOf(body.topic)}catch(e){throw new Failure(400,e instanceof Error?e.message:'记录无效')}
      const hash=createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
      const keys=[user.id,body.source,body.localId,hash]
      const {rows}=await sql.query<ArchiveEntry>('INSERT INTO agent_archives(owner,source,local_id,digest,id,title,messages) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT(owner,source,local_id,digest) DO NOTHING RETURNING '+columns,
        [...keys,randomUUID(),snapshot.title,JSON.stringify(snapshot.messages)])
      if(rows[0])return {entry:rows[0],added:true}
      const existing=await sql.query<ArchiveEntry>('SELECT '+columns+' FROM agent_archives WHERE owner=$1 AND source=$2 AND local_id=$3 AND digest=$4',keys)
      requireValue(existing.rows[0],409,'记录已被移除，请重新保存')
      return {entry:existing.rows[0],added:false}
    }
    const id=path.match(/^\/topics\/([^/]+)$/)?.[1]
    requireValue(id && uuid.test(id),404,'记录不存在')
    if(method==='GET'){
      const {rows}=await sql.query('SELECT '+columns+',source,local_id AS "localId",messages FROM agent_archives WHERE owner=$1 AND id=$2',[user.id,id])
      requireValue(rows[0],404,'记录不存在')
      return rows[0]
    }
    requireValue(method==='DELETE',404,'接口不存在')
    await sql.query('DELETE FROM agent_archives WHERE owner=$1 AND id=$2',[user.id,id])
    return {id}
  })
}
