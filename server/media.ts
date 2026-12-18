import {randomUUID} from 'node:crypto'
import {readFile,readdir,open} from 'node:fs/promises'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import type {IncomingMessage,ServerResponse} from 'node:http'
import type {Database,Sql} from './db.ts'
import {Failure,currentAccount,requireValue,type Account} from './auth.ts'
import type {MediaAsset,MediaItem} from '../shared/media.ts'
import {inspectSource} from '../shared/media-bookmarks.ts'

const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const lifetime="interval '2 minutes'"
type Body=Record<string,unknown>
type Lease={id:string,item:string,preview:boolean,version:number,expires_at:Date}
type Item=MediaItem & {team_id:string}
const videoTypes:Record<string,string>={
  'video.mp4':'video/mp4','master.m3u8':'application/vnd.apple.mpegurl','stream.m3u8':'application/vnd.apple.mpegurl','captions.vtt':'text/vtt; charset=utf-8'
}

async function assetInfo(root:string,team:string,id:unknown):Promise<MediaAsset> {
  requireValue(typeof id==='string' && uuid.test(id),400,'素材编号无效')
  let data
  try {data=JSON.parse(await readFile(join(root,team,id,'asset.json'),'utf8'))}
  catch {throw new Failure(404,'受控素材不可用，请核对素材包')}
  requireValue(typeof data.title==='string' && typeof data.source==='string' && Number.isFinite(data.duration) && data.duration>0 && typeof data.captions==='boolean',400,'素材描述无效')
  return {id,title:data.title,source:data.source,duration:data.duration,captions:data.captions}
}

async function desk(sql:Sql,user:Account,root:string) {
  const {rows:items}=await sql.query(`SELECT i.*,coalesce(p.position,0) AS position FROM media_items i
    LEFT JOIN media_progress p ON p.item=i.id AND p.actor=$1 WHERE team_id=$2 AND
    ($3 OR (published AND (until IS NULL OR until>now()) AND (viewer IS NULL OR viewer=$1))) ORDER BY title,id`,[user.id,user.team_id,user.admin])
  const assets:MediaAsset[]=[]
  let members:unknown[]=[]
  if(user.admin) {
    const packages=await readdir(join(root,user.team_id),{withFileTypes:true}).catch(error=>{
      if(error.code==='ENOENT')return []
      throw error
    })
    for(const p of packages) if(p.isDirectory() && uuid.test(p.name)) assets.push(await assetInfo(root,user.team_id,p.name))
    members=(await sql.query('SELECT id,display_name AS name FROM accounts WHERE team_id=$1 AND NOT disabled ORDER BY display_name,id',[user.team_id])).rows
  }
  const {rows:bookmarks}=await sql.query('SELECT id,title,url,hls FROM media_bookmarks WHERE actor=$1 ORDER BY title,id',[user.id])
  return {user:{id:user.id,team_id:user.team_id,name:user.display_name,admin:user.admin},items,assets,members,bookmarks}
}
async function metadata(sql:Sql,user:Account,body:Body,root:string) {
  const asset=await assetInfo(root,user.team_id,body.assetId)
  requireValue(typeof body.title==='string' && body.title.trim() && body.title.length<=140 && !body.title.includes('\0'),400,'请填写有效片名')
  const viewer=body.viewer || null
  if(viewer) {
    requireValue(typeof viewer==='string' && uuid.test(viewer),400,'观看者无效')
    requireValue((await sql.query('SELECT id FROM accounts WHERE id=$1 AND team_id=$2 AND NOT disabled FOR SHARE',[viewer,user.team_id])).rows.length,400,'请选择本团队账号')
  }
  const until=body.until || null
  if(until)requireValue(typeof until==='string' && Number.isFinite(Date.parse(until)) && new Date(until).toISOString()===until,400,'授权截止时间无效')
  return [asset.id,body.title.trim(),asset.source,asset.duration,asset.captions,viewer,until]
}

async function authorizeLease(sql:Sql,user:Account,id:string,renew=false) {
  const q=await sql.query<Lease & {asset_id:string,team_id:string,captions:boolean,duration:number,live:boolean,allowed:boolean}>(`SELECT l.*,i.asset_id,i.team_id,i.captions,i.duration,l.expires_at>now() AS live,
    (l.version=i.version AND (i.until IS NULL OR i.until>now()) AND
      ((l.preview AND $3) OR (NOT l.preview AND i.published AND (i.viewer IS NULL OR i.viewer=$2)))) AS allowed
    FROM media_leases l JOIN media_items i ON i.id=l.item WHERE l.id=$1 AND l.actor=$2 AND i.team_id=$4
    FOR SHARE OF i`,[id,user.id,user.admin,user.team_id])
  const lease=q.rows[0]
  requireValue(lease,404,'播放会话不存在')
  requireValue(lease.allowed,403,'内容已下架或观看权限已变更')
  requireValue(renew || lease.live,410,'播放授权已到期，请重新验证')
  return lease
}

export async function media(db:Database,root:string,method:string,path:string,body:Body,cookie:string) {
  return db.transaction(async sql=>{
    const user=await currentAccount(sql,cookie,method!=='GET')
    if(method!=='GET')requireValue(body.ownerId===user.id,409,'账号已变化，请刷新媒体库')
    if(method==='GET' && path==='/') return desk(sql,user,root)
    if(method==='POST' && path==='/bookmarks') {
      const candidate=inspectSource(body)
      if('reason' in candidate)throw new Failure(400,candidate.reason)
      const {title,url,hls}=candidate.source
      const result=await sql.query(`INSERT INTO media_bookmarks(id,actor,title,url,hls) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(actor,url,hls) DO NOTHING RETURNING id`,[randomUUID(),user.id,title,url,hls])
      return {added:result.rows.length===1}
    }
    if(method==='DELETE' && path.startsWith('/bookmarks/')) {
      const id=path.slice('/bookmarks/'.length)
      requireValue(uuid.test(id),400,'收藏编号无效')
      await sql.query('DELETE FROM media_bookmarks WHERE actor=$1 AND id=$2',[user.id,id])
      return {id}
    }
    if(method==='POST' && path==='/items') {
      requireValue(user.admin,403,'需要本团队管理员权限')
      requireValue(typeof body.id==='string' && uuid.test(body.id),400,'片目编号无效')
      const values=await metadata(sql,user,body,root)
      const created=await sql.query(`INSERT INTO media_items(id,team_id,asset_id,title,source,duration,captions,viewer,until)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,[body.id,user.team_id,...values])
      if(!created.rows.length) {
        const retry=await sql.query(`SELECT 1 FROM media_items WHERE id=$1 AND team_id=$2 AND version=1
          AND asset_id=$3 AND title=$4 AND source=$5 AND duration=$6 AND captions=$7
          AND viewer IS NOT DISTINCT FROM $8::uuid AND until IS NOT DISTINCT FROM $9::timestamptz`,
          [body.id,user.team_id,...values])
        requireValue(retry.rows.length,409,'片目编号已存在，请刷新媒体库')
      }
      return {id:body.id}
    }
    const m=/^\/(items|leases)\/([a-f\d-]+)\/(edit|publish|withdraw|play|renew|progress)$/.exec(path)
    requireValue(m && uuid.test(m[2]),404,'接口不存在')
    const [,kind,id,action]=m
    if(kind==='leases') {
      const lease=await authorizeLease(sql,user,id,action==='renew')
      if(method==='POST' && action==='renew') {
        if(!lease.preview)requireValue((await sql.query('SELECT 1 FROM media_progress WHERE actor=$1 AND item=$2 AND generation=$3',[user.id,lease.item,id])).rows.length,409,'另一设备已接手续播')
        return (await sql.query(`UPDATE media_leases l SET expires_at=least(now()+${lifetime},i.until)
          FROM media_items i WHERE l.id=$1 AND i.id=l.item RETURNING l.expires_at`,[id])).rows[0]
      }
      requireValue(method==='PUT' && action==='progress' && !lease.preview,404,'接口不存在')
      const {position,sequence}=body
      requireValue(typeof position==='number' && Number.isFinite(position) && position>=0 && position<=lease.duration+1
        && typeof sequence==='number' && Number.isSafeInteger(sequence) && sequence>0 && sequence<2147483647,400,'播放进度无效')
      const result=await sql.query('UPDATE media_progress SET position=$4,sequence=$5 WHERE actor=$1 AND item=$2 AND generation=$3 AND sequence<$5 RETURNING item',
        [user.id,lease.item,id,Math.min(position,lease.duration),sequence])
      if(!result.rows.length)requireValue((await sql.query('SELECT 1 FROM media_progress WHERE actor=$1 AND item=$2 AND generation=$3',[user.id,lease.item,id])).rows.length,409,'另一设备已接手续播')
      return {saved:!!result.rows.length}
    }
    const {rows}=await sql.query<Item & {valid:boolean}>(`SELECT *,until IS NULL OR until>now() AS valid FROM media_items
      WHERE id=$1 AND team_id=$2 FOR ${action==='play'?'SHARE':'UPDATE'}`,[id,user.team_id])
    const item=rows[0]
    requireValue(item,404,'片目不存在')
    if(method==='POST' && action==='play') {
      const preview=body.preview===true
      requireValue(preview?user.admin:(item.published && (!item.viewer || item.viewer===user.id)),403,'当前片目未向此账号开放')
      requireValue(item.valid,403,'素材播放授权已到期')
      const lease=randomUUID()
      let position=0
      if(!preview) {
        const row=await sql.query<{position:number}>(`INSERT INTO media_progress(actor,item,generation) VALUES($1,$2,$3)
          ON CONFLICT(actor,item) DO UPDATE SET generation=excluded.generation,sequence=0 RETURNING position`,[user.id,id,lease])
        position=Math.min(row.rows[0].position,item.duration)
      }
      const saved=await sql.query(`INSERT INTO media_leases(id,actor,item,version,preview,expires_at)
        VALUES($1,$2,$3,$4,$5,least(now()+${lifetime},$6::timestamptz)) RETURNING expires_at`,[lease,user.id,id,item.version,preview,item.until])
      return {id:lease,position,...saved.rows[0]}
    }
    requireValue(user.admin,403,'需要本团队管理员权限')
    requireValue(body.version===item.version,409,'片目已变化，请刷新后重试')
    if(method==='PATCH' && action==='edit') {
      requireValue(!item.published,409,'请先下架再修改')
      const values=await metadata(sql,user,body,root)
      await sql.query('UPDATE media_items SET asset_id=$2,title=$3,source=$4,duration=$5,captions=$6,viewer=$7,until=$8,version=version+1 WHERE id=$1',[id,...values])
    } else {
      requireValue(method==='POST' && (action==='publish'||action==='withdraw'),404,'接口不存在')
      const publish=action==='publish'
      requireValue(item.published!==publish,409,'片目状态已变化')
      if(publish){requireValue(item.valid,400,'素材授权已到期');await assetInfo(root,user.team_id,item.asset_id)}
      await sql.query('UPDATE media_items SET published=$2,version=version+1 WHERE id=$1',[id,publish])
    }
    return {id,version:item.version+1}
  })
}

export function byteRange(header:string|undefined,size:number):{start:number,end:number}|null {
  if(header===undefined)return {start:0,end:size-1}
  const m=/^bytes=(\d*)-(\d*)$/.exec(header)
  if(!m || (!m[1] && !m[2]) || size===0)return null
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
  const end=m[1] && m[2]?Math.min(size-1,Number(m[2])):size-1
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 && start<=end && start<size?{start,end}:null
}

export async function deliverMedia(db:Database,root:string,path:string,req:IncomingMessage,res:ServerResponse) {
  const m=/^\/play\/([a-f\d-]+)\/([a-z0-9.-]+)$/.exec(path)
  requireValue(m && uuid.test(m[1]),404,'文件不存在')
  const [,leaseId,file]=m
  const type=Object.hasOwn(videoTypes,file)?videoTypes[file]:/^seg-\d{6}\.ts$/.test(file)?'video/mp2t':null
  requireValue(type,404,'文件不存在')
  const lease=await db.transaction(async sql=>authorizeLease(sql,await currentAccount(sql,req.headers.cookie ?? ''),leaseId))
  requireValue(file!=='captions.vtt' || lease.captions,404,'此片目没有字幕')
  const handle=await open(join(root,lease.team_id,lease.asset_id,file),'r').catch(()=>{throw new Failure(404,'受控文件不可用')})
  try {
    const size=(await handle.stat()).size
    const range=byteRange(req.headers.range,size)
    res.setHeader('Accept-Ranges','bytes')
    if(!range){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return}
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Type',type)
    res.setHeader('Content-Length',Math.max(0,range.end-range.start+1))
    if(req.headers.range){res.statusCode=206;res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${size}`)}
    if(req.method==='HEAD' || size===0){res.end();return}
    const deadline=setTimeout(()=>res.destroy(),Math.max(1,new Date(lease.expires_at).getTime()-Date.now()))
    try {await pipeline(handle.createReadStream(range),res)}
    finally {clearTimeout(deadline)}
  } finally {await handle.close()}
}
