import {validatedImage} from './private-image.ts'
import type { Database, Sql } from './db.ts'
import { currentAccount, requireValue, Failure, type Account } from './auth.ts'

import type {PublishedWork,WorkText} from '../shared/publication.ts'
import {projects} from '../shared/projects.ts'

type Draft = WorkText & {cover:string | null}
const extraFields='r.category,r.experience,r.cover_alt,r.cover_credit'
const emptyDetails={category:'',experience:'',cover_alt:'',cover_credit:''}
type Work = {id:string, team_id:string, author:string, draft:number, published:number | null, kind:'work'|'profile'}
export type Editorial = 'none' | 'editor' | 'publisher'
export type Binary = {bytes:Buffer, type:string}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function validated(body:Record<string,unknown>, kind:Work['kind']):Draft {
  if (kind==='profile') {
    const name=body.title
    const bio=body.body
    requireValue(typeof name==='string' && name.trim() && name.length<=60 && !/[\u0000\uD800-\uDFFF]/u.test(name),400,'显示名称需为 1 至 60 个字符')
    requireValue(typeof bio==='string' && bio.length<=500 && !/[\u0000\uD800-\uDFFF]/u.test(bio),400,'个人介绍最多 500 个字符')
    return {title:name.trim(),summary:'',body:bio.trim(),cover:null,...emptyDetails}
  }
  const read = (name:string,max:number) => {
    const s=body[name]
    requireValue(typeof s === 'string' && s.trim() && s.length<=max && !/[\u0000\uD800-\uDFFF]/u.test(s),400,'内容无效：'+name)
    return s.trim()
  }
  const cover=body.cover ? validatedImage(body.cover) : null
  function optional(field:string,max:number){
    const value=body[field]
    if(value===undefined || (typeof value==='string' && !value.trim()))return ''
    return read(field,max)
  }
  const category=optional('category',40)
  let experience=optional('experience',1024)
  if(experience && !projects.some(p=>experience==='/apps/'+p.slug+'/')){
    let url:URL
    try{url=new URL(experience)}catch{throw new Failure(400,'请填写完整的 HTTPS 体验地址')}
    requireValue(url.protocol==='https:' && !url.username && !url.password && url.href.length<=1024,400,'请使用不含账号和密码的 HTTPS 地址')
    experience=url.href
  }
  return {title:read('title',140),summary:read('summary',400),body:read('body',20000),cover,category,experience,
    cover_alt:cover?optional('cover_alt',200):'',cover_credit:cover?optional('cover_credit',200):''}
}

async function insertRevision(sql:Sql,id:string,version:number,content:Draft){
  await sql.query(`INSERT INTO work_revisions(work_id,version,title,summary,body,cover,category,experience,cover_alt,cover_credit)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id,version,content.title,content.summary,content.body,content.cover,content.category,content.experience,content.cover_alt,content.cover_credit])
}

export async function publishedWork(sql:Sql,id:string){
  if(!uuid.test(id))return undefined
  const {rows}=await sql.query<PublishedWork>(`SELECT w.id,r.version,r.title,r.summary,r.body,r.cover IS NOT NULL AS has_cover,${extraFields}
    FROM works w JOIN work_revisions r ON r.work_id=w.id AND w.published=r.version WHERE w.id=$1 AND w.kind='work'`,[id])
  return rows[0]
}

async function publicProfile(sql:Sql) {
  const {rows}=await sql.query<{id:string,version:number,name:string,bio:string}>(`SELECT w.id,r.version,r.title AS name,r.body AS bio
    FROM works w JOIN work_revisions r ON r.work_id=w.id AND r.version=w.published WHERE w.kind='profile'`)
  return rows[0] ?? null
}

async function desk(sql:Sql,user:Account) {
  const {rows}=await sql.query(`SELECT w.id,w.kind,w.author,w.draft,w.published,r.title,r.summary,r.body,r.cover,${extraFields}
    FROM works w JOIN work_revisions r ON r.work_id=w.id AND r.version=w.draft
    WHERE w.team_id=$1 AND (w.author=$2 OR $3) ORDER BY w.created_at DESC`,[user.team_id,user.id,user.editorial_role==='publisher'])
  return {user:{id:user.id,role:user.editorial_role},works:rows,profile:await publicProfile(sql)}
}

export async function publications(db:Database,method:string,path:string,body:Record<string,unknown>,cookie:string,limit:string|null=null):Promise<{data?:unknown,binary?:Binary}> {
  return db.transaction(async sql=>{
    if (method==='GET' && path==='/profile') return {data:await publicProfile(sql)}
    if (method==='GET' && path==='/') {
      requireValue(limit===null || (/^[1-9]\d?$/.test(limit) && Number(limit)<=50),400,'作品数量须为 1 至 50')
      const {rows}=await sql.query(`SELECT w.id,w.published AS version,r.title,r.summary,r.category,r.cover_alt,r.cover IS NOT NULL AS has_cover
        FROM works w JOIN work_revisions r ON r.work_id=w.id AND r.version=w.published WHERE w.kind='work' ORDER BY w.changed_at DESC,w.id LIMIT $1`,[limit===null?null:Number(limit)])
      return {data:rows}
    }
    const publicPath=/^\/([\da-f-]+)(?:\/cover\/(\d+))?$/.exec(path)
    if (method==='GET' && publicPath && uuid.test(publicPath[1])) {
      if(publicPath[2]){
        const {rows}=await sql.query<{cover:string,version:number}>(`SELECT r.cover,r.version FROM works w
          JOIN work_revisions r ON r.work_id=w.id AND w.published=r.version WHERE w.id=$1 AND w.kind='work'`,[publicPath[1]])
        const revision=rows[0]
        requireValue(revision?.version===Number(publicPath[2]) && revision.cover,404,'封面暂未公开')
        const [header,base64]=revision.cover.split(',')
        return {binary:{type:header.slice(5,-7),bytes:Buffer.from(base64,'base64')}}
      }
      const work=await publishedWork(sql,publicPath[1])
      requireValue(work,404,'作品暂未公开')
      return {data:work}
    }
    const user=await currentAccount(sql,cookie,method!=='GET')
    requireValue(user.editorial_role!=='none',403,'此账号尚未获授作品编辑或发布权限')
    if(method!=='GET' && body.actorId!==undefined)requireValue(body.actorId===user.id,409,'登录账号已更换，请刷新工作台后再操作')
    if (method==='GET' && path==='/desk') return {data:await desk(sql,user)}
    if (method==='POST' && path==='/drafts') {
      const kind=body.kind===undefined ? 'work' : body.kind
      requireValue(kind==='work' || kind==='profile',400,'未知内容类型')
      const content=validated(body,kind)
      const id=body.id
      requireValue(typeof id==='string' && uuid.test(id),400,'作品编号无效')
      const created=await sql.query('INSERT INTO works(id,team_id,author,draft,kind) VALUES($1,$2,$3,1,$4) ON CONFLICT DO NOTHING RETURNING id',[id,user.team_id,user.id,kind])
      requireValue(created.rows.length,409,kind==='profile'?'已有个人简介，请刷新工作台后编辑':'作品编号已存在，请刷新工作台')
      await insertRevision(sql,id,1,content)
      return {data:{id,version:1}}
    }
    const history=/^\/([\da-f-]+)\/events$/.exec(path)
    if(method==='GET' && history && uuid.test(history[1])){
      const accessible=await sql.query(`SELECT id FROM works
        WHERE id=$1 AND team_id=$2 AND (author=$3 OR $4)`,[history[1],user.team_id,user.id,user.editorial_role==='publisher'])
      requireValue(accessible.rows.length,404,'作品不存在')
      const {rows}=await sql.query(`SELECT e.id::text AS id,e.action,e.version,e.occurred_at,a.display_name AS actor
        FROM publication_events e JOIN accounts a ON a.id=e.actor
        WHERE e.work_id=$1 ORDER BY e.id DESC LIMIT 30`,[history[1]])
      return {data:rows}
    }
    const older=/^\/([\da-f-]+)\/revisions$/.exec(path)
    if (method==='GET' && older && uuid.test(older[1])) {
      const {rows}=await sql.query(`SELECT r.version,r.title,r.summary,r.body,r.cover,${extraFields}
        FROM works w JOIN work_revisions r ON r.work_id=w.id
        WHERE w.id=$1 AND w.team_id=$2 AND (w.author=$3 OR $4) ORDER BY r.version DESC`,
        [older[1],user.team_id,user.id,user.editorial_role==='publisher'])
      requireValue(rows.length,404,'作品不存在')
      return {data:rows}
    }
    const match=/^\/([\da-f-]+)\/(draft|publish|withdraw)$/.exec(path)
    requireValue(match && uuid.test(match[1]),404,'接口不存在')
    if (method==='POST' && match[2]!=='draft') {
      // Serialize profile pointer switches before taking either author's work lock.
      await sql.query("SELECT pg_advisory_xact_lock(236185) FROM works WHERE id=$1 AND team_id=$2 AND kind='profile'",[match[1],user.team_id])
    }
    const {rows}=await sql.query<Work>('SELECT * FROM works WHERE id=$1 AND team_id=$2 FOR UPDATE',[match[1],user.team_id])
    const work=rows[0]
    requireValue(work&&(work.author===user.id||user.editorial_role==='publisher'),404,'作品不存在')
    if (method==='PATCH' && match[2]==='draft') {
      requireValue(work.author===user.id,403,'仅作者可修改本草稿')
      requireValue(body.version===work.draft,409,'草稿已更新，请重新打开最新版本')
      // Older clients send only the original text and cover fields.
      const previous=await sql.query(`SELECT ${extraFields} FROM work_revisions r WHERE work_id=$1 AND version=$2`,[work.id,work.draft])
      const content=validated({...previous.rows[0],...body},work.kind)
      if (work.kind==='profile') {
        const same=await sql.query('SELECT 1 FROM work_revisions WHERE work_id=$1 AND version=$2 AND title=$3 AND body=$4',[work.id,work.draft,content.title,content.body])
        if (same.rows.length) return {data:{id:work.id,version:work.draft}}
      }
      const version=work.draft+1
      await insertRevision(sql,work.id,version,content)
      await sql.query('UPDATE works SET draft=$2 WHERE id=$1',[work.id,version])
      return {data:{id:work.id,version}}
    }
    requireValue(method==='POST' && (match[2]==='publish'||match[2]==='withdraw'),404,'接口不存在')
    requireValue(user.editorial_role==='publisher',403,'需要指定发布负责人权限')
    requireValue(body.expectedPublished===work.published,409,'公开状态已变化，请刷新工作台')
    const version=match[2]==='publish' ? body.version : null
    if (version!==null) {
      requireValue(Number.isInteger(version) && Number(version)>0 && Number(version)<=work.draft,400,'版本无效')
    } else if (match[2]==='publish') throw new Failure(400,'请选择明确的发布版本')
    if (version===null) requireValue(work.published!==null,409,'内容已撤回')
    if (work.kind==='profile' && version!==null) {
      const current=await publicProfile(sql)
      const pointer=current ? current.id+'/'+current.version : null
      requireValue(body.expectedProfile===pointer,409,'公开简介已变化，请刷新工作台后核对')
      if (current && current.id!==work.id) {
        const prior=await sql.query("UPDATE works SET published=NULL,changed_at=now() WHERE id=$1 AND team_id=$2 RETURNING id",[current.id,user.team_id])
        requireValue(prior.rows.length,403,'当前公开简介由其他团队管理')
        await sql.query("INSERT INTO publication_events(work_id,actor,action,version) VALUES($1,$2,'withdraw',$3)",[current.id,user.id,current.version])
      }
    }
    await sql.query('UPDATE works SET published=$2,changed_at=now() WHERE id=$1',[work.id,version])
    await sql.query('INSERT INTO publication_events(work_id,actor,action,version) VALUES($1,$2,$3,$4)',[work.id,user.id,match[2],version ?? work.published])
    return {data:{id:work.id,published:version}}
  })
}
