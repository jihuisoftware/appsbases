import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {mkdtemp,writeFile,rm,mkdir,rename,readdir,readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {Readable} from 'node:stream'
import {currentAccount,requireValue,Failure} from './auth.ts'
import {text,id} from './fields.ts'
import type {Database} from './db.ts'

const MiB=1024*1024
const capacity=Number(process.env.APPSBASES_MEDIA_MIB||10240)
if(!Number.isSafeInteger(capacity)||capacity<1||capacity>10000000)throw Error('媒体容量配置无效')
let uploading=false

export async function usage(root:string){
  let used=0
  const dirs=await readdir(root,{withFileTypes:true}).catch(e=>{
    if(e.code==='ENOENT')return []
    throw e
  })
  for(const d of dirs){
    if(!d.isDirectory() || !/^[a-f0-9-]{36}$/.test(d.name))continue
    const path=join(root,d.name)
    const info=JSON.parse(await readFile(join(path,'asset.json'),'utf8'))
    if(Number.isSafeInteger(info.bytes))used+=info.bytes
    else for(const file of await readdir(path))used+=(await stat(join(path,file))).size
  }
  return {used,capacity:capacity*MiB}
}

export async function upload(db:Database,state:string,req:IncomingMessage,res:ServerResponse){
  const cookie=req.headers.cookie||''
  const actor=await db.transaction(sql=>currentAccount(sql,cookie))
  requireValue(actor.admin && actor.id===req.headers['x-owner-id'],403,'仅限本团队媒体管理员')
  const length=Number(req.headers['content-length'])
  requireValue(Number.isSafeInteger(length)&&length>0&&length<=67*MiB,413,'请上传 64 MiB 以内的视频')
  const type=req.headers['content-type']
  requireValue(type?.startsWith('multipart/form-data;'),415,'需要上传视频表单')
  requireValue(!uploading,429,'正在处理另一段视频，请稍后重试')
  uploading=true
  let tmp=''
  try{
    const form=await new Response(Readable.toWeb(req) as ReadableStream,{headers:{'Content-Type':type!}}).formData()
      .catch(()=>{throw new Failure(400,'无法读取上传表单')})
    const video=form.get('video'),caption=form.get('caption')
    requireValue(video instanceof File && video.size<=64*MiB && await video.slice(4,8).text()==='ftyp',400,'仅支持 64 MiB 以内的 MP4 视频')
    const title=text(form.get('title'),140),source=text(form.get('source'),400)
    const team=join(state,'media',actor.team_id)
    const disk=await usage(team)
    requireValue(disk.used<disk.capacity,413,'团队容量已满')
    tmp=await mkdtemp(join(state,'.media-upload-'))
    const input=join(tmp,'input.mp4')
    await writeFile(input,new Uint8Array(await video.arrayBuffer()))
    const script=fileURLToPath(new URL('../scripts/prepare-media.py',import.meta.url))
    const args=[script,'--web','--team',actor.team_id,'--video',input,'--title='+title,'--source='+source]
    if(caption instanceof File && caption.size){
      requireValue(caption.size<=2*MiB && (await caption.slice(0,16).text()).startsWith('WEBVTT'),400,'需要 2 MiB 以内的 WebVTT 字幕')
      const path=join(tmp,'captions.vtt')
      await writeFile(path,new Uint8Array(await caption.arrayBuffer()))
      args.push('--captions',path)
    }
    res.setHeader('Content-Type','application/x-ndjson; charset=utf-8')
    res.setHeader('X-Accel-Buffering','no')
    const send=(data:object)=>res.write(JSON.stringify(data)+'\n')
    send({percent:5})
    try{
      const child=spawn('python3',args,{env:{PATH:process.env.PATH,APPSBASES_STATE:tmp,PYTHONUTF8:'1'},stdio:['ignore','pipe','ignore']})
      const completed=once(child,'close')
      let asset=''
      for await(const line of createInterface({input:child.stdout})){
        const message=JSON.parse(line)
        if(message.asset)asset=id(message.asset)
        if(message.percent)send({percent:message.percent})
      }
      const [code]=await completed
      if(code!==0||!asset)throw Error('encode')
      await db.transaction(async sql=>{
        const current=await currentAccount(sql,cookie,true)
        requireValue(current.id===actor.id && current.admin,403,'账号权限已变化')
        await sql.query('SELECT pg_advisory_xact_lock(hashtext($1))',[actor.team_id])
        const parent=join(tmp,'media',actor.team_id)
        const {used,capacity}=await usage(team)
        requireValue(used+(await usage(parent)).used<=capacity,413,'转码后的素材超出团队容量')
        await mkdir(team,{recursive:true,mode:0o700})
        await rename(join(parent,asset),join(team,asset))
      })
      send({percent:100,asset})
    }catch(e){send({error:e instanceof Failure?e.message:'转码失败，请检查视频格式、片长及 Python 和 FFmpeg 环境。'})}
    res.end()
  }finally{
    try{if(tmp)await rm(tmp,{recursive:true,force:true})}finally{uploading=false}
  }
}
