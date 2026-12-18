import type {IncomingMessage,ServerResponse} from 'node:http'
import {currentAccount,Failure,requireValue,type Account} from './auth.ts'
import type {Database,Sql} from './db.ts'
import {id,text,day,type Body} from './fields.ts'
import {fileLimit,quota} from '../shared/hub.ts'

export async function unread(sql:Sql,actor:Account){
  const {rows}=await sql.query<{channel:string,n:number}>(`SELECT
    CASE WHEN m.recipient IS NULL THEN 'team' ELSE m.sender::text END AS channel,count(*)::int AS n
    FROM hub_messages m LEFT JOIN hub_reads r ON r.actor=$1 AND r.channel=CASE WHEN m.recipient IS NULL THEN 'team' ELSE m.sender::text END
    WHERE m.team_id=$2 AND (m.recipient IS NULL OR m.recipient=$1) AND m.sender<>$1
      AND (m.recipient IS NULL OR EXISTS(SELECT 1 FROM accounts a WHERE a.id=m.sender AND NOT a.disabled))
      AND NOT m.recalled AND m.seq>coalesce(r.through_seq,0)
    GROUP BY 1`,[actor.id,actor.team_id])
  return Object.fromEntries(rows.map(row=>[row.channel,row.n]))
}

export async function putFile(db:Database,req:IncomingMessage){
  const size=Number(req.headers['content-length'])
  requireValue(Number.isInteger(size)&&size>0&&size<=fileLimit,413,'请选择 10 MiB 以内的非空文件')
  requireValue(req.headers['content-type']==='application/octet-stream',415,'文件格式无效')
  const actor=id(req.headers['x-owner-id'])
  const key=id(req.headers['x-file-id'])
  let raw:string
  try{raw=decodeURIComponent(String(req.headers['x-file-name']??''))}catch{throw new Failure(400,'文件名无效')}
  const title=fileName(raw)
  const cookie=req.headers.cookie??''
  requireValue((await db.transaction(sql=>currentAccount(sql,cookie))).id===actor,409,'登录账号已变化')
  const chunks:Buffer[]=[]
  let received=0
  for await(const chunk of req){
    received+=chunk.length
    requireValue(received<=size,413,'文件大小不符')
    chunks.push(chunk)
  }
  requireValue(size===received,400,'文件不完整')
  return db.transaction(async sql=>{
    const user=await currentAccount(sql,cookie,true)
    requireValue(user.id===actor,409,'登录账号已变化')
    await sql.query('SELECT pg_advisory_xact_lock(701,hashtext($1))',[actor])
    const {rows:[total]}=await sql.query<{size:number}>('SELECT coalesce(sum(size),0)::float8 AS size FROM hub_files WHERE owner=$1',[actor])
    requireValue(total.size+size<=quota,413,'个人文件容量不足')
    const added=await sql.query(`INSERT INTO hub_files(id,team_id,owner,title,size,bytes)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,[key,user.team_id,user.id,title,size,Buffer.concat(chunks)])
    requireValue(added.rows.length,409,'文件编号已使用，请刷新')
    return {id:key}
  })
}

function fileName(raw:unknown){
  const title=text(raw,180)
  requireValue(!/[\x00-\x1f\x7f/\\]/u.test(title) && title!=='.' && title!=='..',400,'文件名无效')
  return title
}

export async function downloadFile(db:Database,key:string,req:IncomingMessage,res:ServerResponse){
  const file=await db.transaction(async sql=>{
    const user=await currentAccount(sql,req.headers.cookie??'')
    const {rows}=await sql.query<{bytes:Uint8Array,title:string}>(`SELECT f.bytes,f.title FROM hub_files f JOIN accounts a ON a.id=f.owner
      WHERE f.id=$1 AND f.team_id=$2 AND NOT a.disabled AND (f.owner=$3 OR f.shared)`,[id(key),user.team_id,user.id])
    requireValue(rows[0],404,'文件不存在或已取消共享')
    return rows[0]
  })
  res.setHeader('Content-Type','application/octet-stream')
  res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(file.title).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)))
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'none'")
  res.setHeader('Content-Length',file.bytes.byteLength)
  res.end(req.method==='HEAD'?undefined:file.bytes)
}

async function files(sql:Sql,user:Account,method:string,body:Body){
  if(method==='GET'){
    const {rows}=await sql.query(`SELECT f.id,f.owner,a.display_name AS name,f.title,f.size,f.created_at,f.version,f.shared,
      CASE WHEN f.owner=$1 THEN f.folder ELSE '' END AS folder
      FROM hub_files f JOIN accounts a ON a.id=f.owner WHERE f.team_id=$2 AND (f.owner=$1 OR f.shared)
      AND NOT a.disabled ORDER BY f.created_at DESC,f.id`,[user.id,user.team_id])
    return {actorId:user.id,files:rows}
  }
  requireValue(Number.isInteger(body.version),400,'文件版本无效')
  const params=[id(body.id),user.id,body.version]
  if(method==='DELETE'){
    const r=await sql.query('DELETE FROM hub_files WHERE id=$1 AND owner=$2 AND version=$3 RETURNING id',params)
    requireValue(r.rows.length,409,'文件已变化或不可操作，请刷新')
  }else{
    requireValue(method==='PATCH' && typeof body.shared==='boolean',400,'共享设置无效')
    const r=await sql.query(`UPDATE hub_files SET title=$4,folder=$5,shared=$6,version=version+1
      WHERE id=$1 AND owner=$2 AND version=$3 RETURNING id`,[...params,fileName(body.title),text(body.folder,48,true),body.shared])
    requireValue(r.rows.length,409,'文件已变化或不可操作，请刷新')
  }
  return {ok:true}
}

function seq(value:unknown){
  requireValue(typeof value==='string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value)<=9223372036854775807n,400,'消息位置无效')
  return value
}
async function messages(sql:Sql,user:Account,method:string,channel:string,body:Body,before:string|null){
  const peer=channel==='team'?null:id(channel)
  if(peer){
    requireValue(peer!==user.id,400,'请选择其他成员')
    const found=await sql.query('SELECT id FROM accounts WHERE id=$1 AND team_id=$2 AND NOT disabled',[peer,user.team_id])
    requireValue(found.rows.length,404,'成员不可用')
  }
  const params=[user.team_id,user.id,peer]
  const scope=`m.team_id=$1 AND (($3::uuid IS NULL AND m.recipient IS NULL) OR
    ($3 IS NOT NULL AND ((m.sender=$2 AND m.recipient=$3) OR (m.sender=$3 AND m.recipient=$2))))`
  if(method==='GET'){
    const {rows}=await sql.query(`SELECT m.seq::text AS seq,m.id,m.sender,a.display_name AS name,m.sent_at,m.recalled,m.content,
      m.attachment,f.title AS file_name FROM hub_messages m JOIN accounts a ON a.id=m.sender
      LEFT JOIN hub_files f ON f.id=m.attachment AND f.shared AND f.team_id=m.team_id
        AND EXISTS(SELECT 1 FROM accounts WHERE id=f.owner AND NOT disabled)
      WHERE ${scope} AND ($4::bigint IS NULL OR m.seq<$4) ORDER BY m.seq DESC LIMIT 51`,[...params,before===null?null:seq(before)])
    return {actorId:user.id,messages:rows.slice(0,50).reverse(),more:rows.length>50}
  }
  if(method==='PUT'){
    const through=seq(body.through)
    const visible=await sql.query('SELECT m.seq FROM hub_messages m WHERE '+scope+' AND m.seq=$4',[...params,through])
    requireValue(visible.rows.length,404,'消息不可见')
    await sql.query(`INSERT INTO hub_reads(actor,channel,through_seq) VALUES($1,$2,$3)
      ON CONFLICT(actor,channel) DO UPDATE SET through_seq=greatest(hub_reads.through_seq,excluded.through_seq)`,[user.id,channel,through])
    return {ok:true}
  }
  if(method==='DELETE'){
    const deleted=await sql.query(`UPDATE hub_messages m SET content='',attachment=NULL,recalled=true
      WHERE ${scope} AND m.sender=$2 AND m.id=$4 RETURNING seq`,[...params,id(body.id)])
    requireValue(deleted.rows.length,404,'只能撤回自己的消息')
    return {ok:true}
  }
  requireValue(method==='POST',404,'操作不存在')
  const attachment=body.attachment?id(body.attachment):null
  const content=text(body.content,2000,!!attachment)
  if(attachment){
    const visible=await sql.query(`SELECT f.id FROM hub_files f JOIN accounts a ON a.id=f.owner
      WHERE f.id=$1 AND f.team_id=$2 AND f.shared AND NOT a.disabled FOR SHARE OF f`,[attachment,user.team_id])
    requireValue(visible.rows.length,404,'请先在文件中心共享此文件')
  }
  const key=id(body.id)
  await sql.query('SELECT pg_advisory_xact_lock(702,hashtext($1))',[user.team_id])
  const result=await sql.query(`INSERT INTO hub_messages(team_id,sender,recipient,id,content,attachment) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(sender,id) DO NOTHING RETURNING seq`,[...params,key,content,attachment])
  if(!result.rows.length){
    const replay=await sql.query(`SELECT m.id FROM hub_messages m WHERE ${scope} AND m.sender=$2 AND m.id=$4
      AND NOT m.recalled AND m.content=$5 AND m.attachment IS NOT DISTINCT FROM $6::uuid`,[...params,key,content,attachment])
    requireValue(replay.rows.length,409,'消息编号已用于其他内容')
  }
  return {ok:true}
}

async function calendar(sql:Sql,user:Account,method:string,body:Body,from:string|null){
  if(method==='GET'){
    const start=day(from)
    const params=[user.team_id,user.id,start]
    const {rows:events}=await sql.query(`SELECT e.*,a.display_name AS name FROM hub_events e JOIN accounts a ON a.id=e.owner
      WHERE e.team_id=$1 AND (e.owner=$2 OR e.shared) AND NOT a.disabled
      AND e.starts<(($3::date+42)::timestamp AT TIME ZONE 'Asia/Shanghai')
      AND e.ends>($3::date::timestamp AT TIME ZONE 'Asia/Shanghai') ORDER BY e.starts,e.id`,params)
    const {rows:tasks}=await sql.query(`SELECT id,title,stage,due::text FROM tasks WHERE team_id=$1
      AND due>=$2::date AND due<$2::date+42 ORDER BY due,created_at`,[user.team_id,start])
    const {rows:reminders}=await sql.query(`SELECT p.id,p.name,c.day::text,c.note FROM pet_care c JOIN pets p ON c.pet=p.id JOIN accounts a ON a.id=p.owner
      WHERE a.team_id=$1 AND NOT a.disabled AND (p.owner=$2 OR EXISTS(SELECT 1 FROM pet_family WHERE pet=p.id AND member=$2))
      AND c.kind='提醒' AND NOT c.done AND c.day>=$3::date AND c.day<$3::date+42 ORDER BY c.day,c.created_at`,params)
    return {actorId:user.id,events,tasks,reminders}
  }
  const key=id(body.id)
  requireValue(Number.isInteger(body.version),400,'日程版本无效')
  if(method==='DELETE'){
    const result=await sql.query('DELETE FROM hub_events WHERE id=$1 AND owner=$2 AND version=$3 RETURNING id',[key,user.id,body.version])
    requireValue(result.rows.length,409,'日程已变化或不可操作，请刷新')
    return {ok:true}
  }
  requireValue(method==='POST' && typeof body.shared==='boolean',400,'日程设置无效')
  function instant(raw:unknown){
    const value=text(raw,16)
    requireValue(/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(value),400,'时间无效')
    day(value.slice(0,10))
    return value+':00+08:00'
  }
  const start=instant(body.starts),end=instant(body.ends)
  requireValue(end>start,400,'结束时间必须晚于开始时间')
  const values=[key,user.id,text(body.title,140),text(body.note,1000,true),body.shared,start,end]
  const result=body.version===0?
    await sql.query(`INSERT INTO hub_events(id,owner,title,note,shared,starts,ends,team_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT DO NOTHING RETURNING id`,[...values,user.team_id]):
    await sql.query(`UPDATE hub_events SET title=$3,note=$4,shared=$5,starts=$6,ends=$7,version=version+1
      WHERE id=$1 AND owner=$2 AND version=$8 RETURNING id`,[...values,body.version])
  requireValue(result.rows.length,409,'日程已变化或不可操作，请刷新')
  return {ok:true}
}

export async function hub(sql:Sql,user:Account,method:string,path:string,body:Body,after:string|null){
  if(method!=='GET')requireValue(body.actorId===user.id,409,'登录账号已改变，请刷新')
  if(path==='/hub' && method==='GET'){
    const {rows:members}=await sql.query("SELECT id,display_name AS name FROM accounts WHERE team_id=$1 AND NOT disabled AND id<>$2 ORDER BY display_name,id",[user.team_id,user.id])
    const {rows:[team]}=await sql.query('SELECT name FROM teams WHERE id=$1',[user.team_id])
    return {id:user.id,name:user.display_name,team:team.name,canEdit:user.can_edit,members,unread:await unread(sql,user)}
  }
  if(path==='/hub/files')return files(sql,user,method,body)
  if(path==='/hub/calendar')return calendar(sql,user,method,body,after)
  if(path.startsWith('/hub/messages/'))return messages(sql,user,method,path.slice('/hub/messages/'.length),body,after)
  throw new Failure(404,'操作不存在')
}
