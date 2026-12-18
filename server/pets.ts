import {randomUUID} from 'node:crypto'
import type {Database,Sql} from './db.ts'
import {currentAccount,digest,Failure,requireValue} from './auth.ts'
import {validatedImage} from './private-image.ts'
import {activities,species,validInstant,type PetProfile,type PetEntry} from '../shared/pets.ts'
import {validSource} from '../shared/task-transfer.ts'

type Body=Record<string,unknown>
type Result={data?:unknown,binary?:{type:string,bytes:Buffer},filename?:string}
const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const entryColumns='id,activity,note,occurred_at,created_at,zone,version,photo IS NOT NULL AS has_photo'
const petColumns='id,name,species,created_at,version,avatar IS NOT NULL AS has_avatar'

function imageResponse(value:string):Result{
  const [header,data]=value.split(',')
  return {binary:{type:header.slice(5,-7),bytes:Buffer.from(data,'base64')}}
}

function optionalImage(value:unknown){
  return value===undefined || value===null?value:validatedImage(value)
}

export class PetConflict extends Failure{
  latest:PetEntry|PetProfile
  constructor(latest:PetEntry|PetProfile){
    super(409,'其他设备已保存修改，请核对最新内容。')
    this.latest=latest
  }
}

function checkVersion(value:unknown){
  requireValue(Number.isInteger(value) && Number(value)>0,400,'缺少有效的记录版本')
}

function textField(value:unknown,max:number,optional=false) {
  requireValue(typeof value==='string' && value.length<=max && !/[\u0000\uD800-\uDFFF]/u.test(value) && (optional || value.trim()),400,'文字内容或长度无效')
  return value.trim()
}

function recordId(body:Body,owner:string,parent:string) {
  if (body.origin!==undefined) {
    requireValue(validSource(body.origin),400,'来源无效')
    const key=digest(JSON.stringify([owner,parent,body.origin,textField(body.id,128)]))
    return [key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20,32)].join('-')
  }
  requireValue(typeof body.id==='string' && uuid.test(body.id),400,'记录编号无效')
  return body.id
}

function filters(body:Body) {
  const {activity='',from='',until=''}=body
  requireValue(activity==='' || activities.some(a=>a===activity),400,'活动筛选无效')
  requireValue((from==='' || validInstant(from)) && (until==='' || validInstant(until)) && (!from || !until || from<until),400,'日期范围无效')
  return [activity || null,from || null,until || null]
}
const rangeSql='pet_id=$1 AND ($2::text IS NULL OR activity=$2) AND ($3::timestamptz IS NULL OR occurred_at >= $3) AND ($4::timestamptz IS NULL OR occurred_at < $4)'

async function savePet(sql:Sql,owner:string,body:Body) {
  const id=recordId(body,owner,'pet')
  const name=textField(body.name,40)
  requireValue(species.some(s=>s===body.species),400,'请选择宠物种类')
  const inserted=await sql.query('INSERT INTO pets(id,owner,name,species,origin) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id',[id,owner,name,body.species,body.origin ?? null])
  if (!inserted.rows.length) {
    const same=await sql.query(`SELECT id FROM pets WHERE id=$1 AND owner=$2 AND origin IS NOT DISTINCT FROM $5
      AND ((name=$3 AND species=$4) OR initial_digest=$6)`,[id,owner,name,body.species,body.origin??null,digest(JSON.stringify([name,body.species]))])
    requireValue(same.rows.length,409,'档案已存在且资料不同，请核对后重试')
  }
  return {id,created:!!inserted.rows.length}
}

async function editPet(sql:Sql,owner:string,id:string,body:Body){
  checkVersion(body.version)
  const avatar=optionalImage(body.avatar)
  const {rows}=await sql.query<PetProfile & {same_avatar:boolean}>(`SELECT ${petColumns},
    avatar IS NOT DISTINCT FROM $3::text AS same_avatar FROM pets WHERE owner=$1 AND id=$2 FOR UPDATE`,[owner,id,avatar??null])
  requireValue(rows[0],404,'档案不存在')
  const {same_avatar,...pet}=rows[0]
  const name=textField(body.name,40)
  requireValue(species.some(s=>s===body.species),400,'请选择宠物种类')
  if(name===pet.name && body.species===pet.species && (avatar===undefined || same_avatar))return pet
  if(pet.version!==body.version)throw new PetConflict(pet)
  const changed=await sql.query(`UPDATE pets SET name=$2,species=$3,version=version+1,
    initial_digest=coalesce(initial_digest,$4),avatar=CASE WHEN $5 THEN $6 ELSE avatar END
    WHERE id=$1 RETURNING ${petColumns}`,
    [id,name,body.species,digest(JSON.stringify([pet.name,pet.species])),avatar!==undefined,avatar??null])
  return changed.rows[0]
}

function entryValues(body:Body){
  requireValue(typeof body.activity==='string' && activities.some(a=>a===body.activity) && validInstant(body.time),400,'活动或发生时间无效')
  const zone=textField(body.zone,80)
  try { new Intl.DateTimeFormat('en',{timeZone:zone}) } catch { throw new Failure(400,'时区无效') }
  return [body.activity,textField(body.note,1000,true),body.time,zone]
}

async function saveEntry(sql:Sql,owner:string,petId:string,body:Body) {
  const id=recordId(body,owner,petId)
  const values=entryValues(body)
  const args=[petId,id,...values]
  const inserted=await sql.query('INSERT INTO pet_entries(pet_id,id,activity,note,occurred_at,zone) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id',args)
  if (!inserted.rows.length) {
    const same=await sql.query(`SELECT id FROM pet_entries WHERE pet_id=$1 AND id=$2 AND
      ((activity=$3 AND note=$4 AND occurred_at=$5 AND zone=$6) OR initial_digest=$7)`,[...args,digest(JSON.stringify(values))])
    requireValue(same.rows.length,409,'同一记录的内容已变化，请刷新时间线')
  }
  return {id,created:!!inserted.rows.length}
}

async function editEntry(sql:Sql,petId:string,id:string,body:Body){
  checkVersion(body.version)
  const values=entryValues(body)
  const photo=optionalImage(body.photo)
  const key=digest(JSON.stringify([body.version,values,photo===undefined?'keep':photo]))
  const {rows}=await sql.query<PetEntry & {last_change:string|null}>(`SELECT ${entryColumns},last_change FROM pet_entries
    WHERE pet_id=$1 AND id=$2 FOR UPDATE`,[petId,id])
  requireValue(rows[0],404,'记录不存在')
  const {last_change,...entry}=rows[0]
  if(last_change===key)return entry
  if(entry.version!==body.version)throw new PetConflict(entry)
  const original=digest(JSON.stringify([entry.activity,entry.note,new Date(entry.occurred_at).toISOString(),entry.zone]))
  const updated=await sql.query(`UPDATE pet_entries SET activity=$3,note=$4,occurred_at=$5,zone=$6,
    photo=CASE WHEN $7 THEN $8 ELSE photo END,version=version+1,last_change=$9,initial_digest=coalesce(initial_digest,$10)
    WHERE pet_id=$1 AND id=$2 RETURNING ${entryColumns}`,[petId,id,...values,photo!==undefined,photo??null,key,original])
  return updated.rows[0]
}

async function snapshot(sql:Sql,owner:string,pet:PetProfile,body:Body) {
  requireValue(typeof body.photos==='boolean',400,'请选择是否包含照片')
  await sql.query('DELETE FROM pet_exports WHERE owner=$1 AND expires_at<=now()',[owner])
  const free=await sql.query<{slot:number}>('SELECT n AS slot FROM generate_series(1,5) n WHERE NOT EXISTS(SELECT 1 FROM pet_exports WHERE owner=$1 AND slot=n) ORDER BY n LIMIT 1',[owner])
  requireValue(free.rows[0],429,'最多保留五份导出，请在已有文件到期后重试')
  const args=[pet.id,...filters(body)]
  const size=await sql.query<{bytes:string,count:string}>(`SELECT count(*) AS count, coalesce(sum(512+octet_length(note)+
    CASE WHEN $5 THEN coalesce(octet_length(photo),0) ELSE 0 END),0) AS bytes FROM pet_entries WHERE ${rangeSql}`,[...args,body.photos])
  const avatar=body.photos && pet.has_avatar
    ? (await sql.query<{avatar:string}>('SELECT avatar FROM pets WHERE owner=$1 AND id=$2',[owner,pet.id])).rows[0].avatar
    : null
  requireValue(Number(size.rows[0].count)<=10000 && Number(size.rows[0].bytes)+(avatar?.length??0)<=8*1024*1024,413,'导出较大，请缩小日期范围或取消包含照片')
  const result=await sql.query(`SELECT ${entryColumns},CASE WHEN $5 THEN photo ELSE NULL END AS photo
    FROM pet_entries WHERE ${rangeSql} ORDER BY occurred_at DESC,id DESC`,[...args,body.photos])
  const id=randomUUID()
  const expiry=await sql.query<{expires_at:string}>(`INSERT INTO pet_exports(id,owner,payload,slot)
    VALUES($1,$2,$3::jsonb,$4) ON CONFLICT DO NOTHING RETURNING expires_at`,[id,owner,JSON.stringify({version:1,pet:{...pet,avatar},filters:{activity:args[1],from:args[2],until:args[3],photos:body.photos},entries:result.rows}),free.rows[0].slot])
  requireValue(expiry.rows[0],409,'有另一项导出正在生成，请重试')
  return {id,count:result.rows.length,expires_at:expiry.rows[0].expires_at}
}

export function pets(db:Database,method:string,path:string,body:Body,cookie:string):Promise<Result> {
  return db.transaction(async sql=>{
    const exporting=method==='POST' && path.endsWith('/exports')
    if (exporting) await sql.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    const user=await currentAccount(sql,cookie,method!=='GET')
    if (method!=='GET') requireValue(body.ownerId===user.id,409,'登录账号已变化，请重新打开私人档案')
    if (path==='/') {
      if (method==='GET') {
        const list=await sql.query(`SELECT ${petColumns} FROM pets WHERE owner=$1 ORDER BY created_at,id`,[user.id])
        return {data:{user:{id:user.id,name:user.display_name},pets:list.rows}}
      }
      if (method==='POST') return {data:await savePet(sql,user.id,body)}
    }
    const download=/^\/exports\/([\da-f-]+)$/.exec(path)
    if (method==='GET' && download && uuid.test(download[1])) {
      const result=await sql.query<{payload:unknown}>('SELECT payload FROM pet_exports WHERE id=$1 AND owner=$2 AND expires_at>now()',[download[1],user.id])
      requireValue(result.rows[0],404,'导出文件不存在或已过期')
      return {data:result.rows[0].payload,filename:'pet-journal-'+download[1]+'.json'}
    }
    if(method==='PATCH' && uuid.test(path.slice(1)))return {data:await editPet(sql,user.id,path.slice(1),body)}
    const avatar=/^\/([\da-f-]+)\/avatar$/.exec(path)
    if(method==='GET' && avatar && uuid.test(avatar[1])){
      const result=await sql.query<{avatar:string}>(`SELECT avatar FROM pets WHERE owner=$1 AND id=$2 AND avatar IS NOT NULL
        AND ($3::text IS NULL OR version::text=$3)`,[user.id,avatar[1],body.version??null])
      requireValue(result.rows[0],404,'头像不存在')
      return imageResponse(result.rows[0].avatar)
    }
    const route=/^\/([\da-f-]+)\/(entries|exports)(?:\/([\da-f-]+)(\/photo)?)?$/.exec(path)
    requireValue(route && uuid.test(route[1]) && (!route[3] || (route[2]==='entries' && uuid.test(route[3]))),404,'接口不存在')
    const pet=(await sql.query<PetProfile>(`SELECT ${petColumns} FROM pets WHERE id=$1 AND owner=$2`,[route[1],user.id])).rows[0]
    requireValue(pet,404,'档案不存在')
    if(route[3] && !route[4]){
      requireValue(method==='PATCH',404,'接口不存在')
      return {data:await editEntry(sql,pet.id,route[3],body)}
    }
    if (exporting) return {data:await snapshot(sql,user.id,pet,body)}
    if (route[2]==='entries' && !route[3]) {
      if (method==='POST') return {data:await saveEntry(sql,user.id,pet.id,body)}
      if (method==='GET') {
        const args=[pet.id,...filters(body)]
        const cursor=body.before, key=body.key
        requireValue((!cursor && !key) || (validInstant(cursor) && typeof key==='string' && uuid.test(key)),400,'分页位置无效')
        const result=await sql.query(`SELECT ${entryColumns} FROM pet_entries WHERE ${rangeSql}
          AND ($5::timestamptz IS NULL OR (occurred_at,id)<($5,$6::uuid)) ORDER BY occurred_at DESC,id DESC LIMIT 51`,[...args,cursor || null,key || null])
        return {data:{entries:result.rows.slice(0,50),more:result.rows.length>50}}
      }
    }
    if (route[3]) {
      if (method==='PUT') {
        const photo=validatedImage(body.photo)
        const saved=await sql.query(`UPDATE pet_entries SET photo=$3,version=version+1,last_change=NULL
          WHERE pet_id=$1 AND id=$2 AND photo IS NULL AND version=1 RETURNING id`,[pet.id,route[3],photo])
        if (!saved.rows.length) {
          const exists=await sql.query<{same:boolean}>('SELECT photo=$3 AS same FROM pet_entries WHERE pet_id=$1 AND id=$2',[pet.id,route[3],photo])
          if(exists.rows[0]?.same)return {data:{ok:true}}
          throw new Failure(exists.rows.length?409:404,exists.rows.length?'日常已更新，请刷新后通过更正日常添加照片':'记录不存在')
        }
        return {data:{ok:true}}
      }
      if (method==='GET') {
        const result=await sql.query<{photo:string}>(`SELECT photo FROM pet_entries
          WHERE pet_id=$1 AND id=$2 AND photo IS NOT NULL AND ($3::text IS NULL OR version::text=$3)`,
          [pet.id,route[3],body.version??null])
        requireValue(result.rows[0],404,'照片不存在')
        return imageResponse(result.rows[0].photo)
      }
    }
    throw new Failure(404,'接口不存在')
  }).catch(error=>{
    if (error?.code==='40001') throw new Failure(409,'数据正在更新，请重新生成导出')
    throw error
  })
}
