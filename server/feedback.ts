import {randomUUID} from 'node:crypto'
import {currentAccount,requireValue} from './auth.ts'
import {countAttempt} from './rate-limit.ts'
import type {Database,Sql} from './db.ts'
import {projects} from '../shared/projects.ts'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
type Body=Record<string,unknown>

async function submit(sql:Sql,body:Body,source:string){
  const {requestId,product,message,channel}=body
  requireValue(typeof requestId==='string' && uuid.test(requestId) && typeof channel==='string' && uuid.test(channel),400,'提交编号无效')
  requireValue(product==='portal' || projects.some(p=>p.slug===product),400,'请选择对应的产品')
  requireValue(typeof message==='string' && message.trim() && message.length<=1500 && !/[\u0000\ud800-\udfff]/u.test(message),400,'请填写 1 至 1500 字的问题描述')
  const text=message.trim()
  const active=await sql.query<{id:string}>('SELECT id FROM teams WHERE editorial AND feedback_channel=$1 FOR SHARE',[channel])
  requireValue(active.rows[0],409,'此反馈入口已关闭，请刷新页面')
  const team=active.rows[0].id
  const result=await sql.query<{id:string}>(`INSERT INTO site_feedback(id,team_id,request_id,channel,product,message)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(request_id) DO NOTHING RETURNING id`,[randomUUID(),team,requestId,channel,product,text])
  if(result.rows.length){
    await countAttempt(sql,'feedback:'+source,5)
    return result.rows[0]
  }
  const previous=await sql.query<{id:string}>(`SELECT id FROM site_feedback
    WHERE team_id=$1 AND request_id=$2 AND channel=$3 AND product=$4 AND message=$5`,[team,requestId,channel,product,text])
  requireValue(previous.rows[0],409,'本次提交内容有变化，请重新提交')
  return previous.rows[0]
}

export function feedback(db:Database,method:string,path:string,body:Body,cookie:string,query:URLSearchParams,source:string){
  return db.transaction(async sql=>{
    if(method==='GET' && path==='/'){
      const result=await sql.query<{channel:string}>('SELECT feedback_channel AS channel FROM teams WHERE editorial AND feedback_channel IS NOT NULL')
      return {channel:result.rows[0]?.channel??null}
    }
    if(method==='POST' && path==='/')return submit(sql,body,source)
    const user=await currentAccount(sql,cookie,true)
    requireValue(user.admin,403,'需要官网维护团队管理员权限')
    const team=user.team_id
    const updating=method==='PATCH' && path==='/channel'
    if(updating)await sql.query('SELECT pg_advisory_xact_lock(236186)')
    const {rows}=await sql.query<{channel:string|null}>('SELECT feedback_channel AS channel FROM teams WHERE id=$1 AND editorial FOR '+(updating?'UPDATE':'SHARE'),[team])
    requireValue(rows[0],403,'需要官网维护团队管理员权限')
    const {channel}=rows[0]
    if(method==='GET' && path==='/inbox'){
      const after=query.get('after')
      const state=query.get('state')??'open'
      requireValue(state==='open'||state==='resolved',400,'筛选状态无效')
      requireValue(after===null || uuid.test(after),400,'分页位置无效')
      const result=await sql.query<{id:string}>(`SELECT id,product,message,created_at,resolved_at FROM site_feedback
        WHERE team_id=$1 AND (resolved_at IS NULL)=$2
        ${after?'AND (created_at,id)<(SELECT created_at,id FROM site_feedback WHERE team_id=$1 AND id=$3)':''}
        ORDER BY created_at DESC,id DESC LIMIT 21`,after?[team,state==='open',after]:[team,state==='open'])
      return {channel,actorId:user.id,items:result.rows.slice(0,20),next:result.rows.length>20?result.rows[19].id:null}
    }
    requireValue(body.actorId===user.id,409,'账号已更换，请刷新团队看板')
    if(updating){
      requireValue(typeof body.enabled==='boolean' && body.channel===channel,409,'反馈入口已变化，请刷新')
      if(body.enabled && !channel){
        const other=await sql.query('SELECT id FROM teams WHERE feedback_channel IS NOT NULL')
        requireValue(!other.rows.length,409,'已有其他团队接收官网反馈')
      }
      const next=body.enabled?channel??randomUUID():null
      await sql.query('UPDATE teams SET feedback_channel=$1 WHERE id=$2',[next,team])
      return {channel:next}
    }
    const id=path.match(/^\/inbox\/([^/]+)$/)?.[1]
    requireValue(method==='PATCH' && id && uuid.test(id),404,'反馈不存在')
    requireValue(typeof body.resolved==='boolean',400,'处理状态无效')
    const updated=await sql.query(`UPDATE site_feedback SET
      resolved_at=CASE WHEN $3 THEN coalesce(resolved_at,now()) ELSE NULL END,
      resolved_by=CASE WHEN $3 THEN coalesce(resolved_by,$4) ELSE NULL END
      WHERE team_id=$1 AND id=$2 RETURNING id`,[team,id,body.resolved,user.id])
    requireValue(updated.rows.length,404,'反馈不存在')
    return {id}
  })
}
