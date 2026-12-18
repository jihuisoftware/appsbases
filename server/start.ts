import {updates} from './updates.ts'
import {putFile,downloadFile} from './hub.ts'
import {upload} from './uploads.ts'
import {petLife} from './pet-life.ts'
import {sites,sitePage} from './sites.ts'
import {generateDue} from './briefs.ts'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { database } from './db.ts'
import { publications } from './publications.ts'
import {workPage} from './work-page.ts'
import { feedback } from './feedback.ts'
import {pets,PetConflict} from './pets.ts'
import {media,deliverMedia,poster} from './media.ts'
import {agentArchive} from './agent-archive.ts'
import {hostedConfig,hostedService} from './hosted-agent.ts'
import {api,TaskConflict} from './api.ts'
import { cleanupExpired, digest, Failure, issueInvite, requireValue } from './auth.ts'
import { clientAddress, countLoginAttempt } from './rate-limit.ts'

const production = process.env.NODE_ENV === 'production'
const origins = (process.env.APPSBASES_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173').split(',').map(s => s.trim())
const homepagePath=process.env.APPSBASES_HOMEPAGE_PATH||'/apps/homepage/'
if(!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(homepagePath))throw Error('APPSBASES_HOMEPAGE_PATH 应为以 / 开头和结尾的站内目录')
if (production && (!process.env.DATABASE_URL || !process.env.APPSBASES_ORIGINS || origins.some(o => new URL(o).protocol !== 'https:'))) {
  throw Error('生产模式须配置 DATABASE_URL 和 HTTPS APPSBASES_ORIGINS')
}
const state = resolve(process.env.APPSBASES_STATE || join(homedir(), '.local/state/appsbases'))
const mediaRoot=join(state,'media')
await mkdir(state, {recursive:true, mode:0o700})
const db = await database(join(state,'postgres'),process.env.DATABASE_URL)
const inbox=updates(db)
const hosted=hostedService(db,hostedConfig(process.env))
const inviteFile = join(state,'initial-invite.txt')
if (process.argv.includes('--bootstrap')) {
  await db.transaction(async sql => {
    await sql.query('LOCK TABLE teams IN EXCLUSIVE MODE')
    let {rows} = await sql.query<{id:string}>('SELECT id FROM teams ORDER BY id LIMIT 1')
    const accounts = await sql.query('SELECT id FROM accounts LIMIT 1')
    if (accounts.rows.length) return
    if (!rows.length) {
      const id = randomUUID()
      await sql.query('INSERT INTO teams(id,name) VALUES($1,$2)',[id,'台州集汇软件试点团队'])
      rows = [{id}]
    }
    await sql.query('UPDATE teams SET editorial=true WHERE id=$1',[rows[0].id])
    const saved = await readFile(inviteFile,'utf8').catch(() => '')
    const active = await sql.query('SELECT digest FROM invitations WHERE digest=$1 AND admin AND expires_at>now()',[digest(saved.trim())])
    if (active.rows.length) return
    await sql.query('DELETE FROM invitations WHERE team_id=$1 AND admin',[rows[0].id])
    const invite = await issueInvite(sql,rows[0].id,true,true)
    await writeFile(inviteFile,invite+'\n',{mode:0o600})
  })
  console.log('首次管理员邀请码文件（有效期 24 小时）：',inviteFile)
}
const trustProxy = process.env.APPSBASES_TRUST_PROXY === '1'
const sweep = setInterval(() => {
  void db.transaction(cleanupExpired).catch(() => console.error('过期数据清理失败'))
}, 10 * 60_000).unref()

let generating=false
async function schedule(){
  if(generating)return
  generating=true
  try{await generateDue(db)}catch{console.error('自动报告生成失败，将在下一次检查重试')}
  finally{generating=false}
}
const reportTimer=setInterval(schedule,60000).unref()
void schedule()

const metrics=process.env.APPSBASES_PILOT_METRICS==='1'
const release=process.env.APPSBASES_RELEASE||'local'
const server = createServer(async (req,res) => {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Type','application/json; charset=utf-8')
  const requestId = randomUUID()
  res.setHeader('X-Request-Id',requestId)
  let replayed=false,conflict=false
  try {
    const method = req.method ?? ''
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname = url.pathname
    if(metrics && pathname.startsWith('/api/operations/')){
      const operation=method==='GET' && pathname==='/api/operations/report'?'report':
        method==='POST' && pathname==='/api/operations/tasks'?'create':
        method==='PATCH' && /^\/api\/operations\/tasks\/[a-f0-9-]+$/i.test(pathname)?'update':null
      if(operation){
        const start=performance.now()
        res.once('finish',()=>console.error(JSON.stringify({
          event:'team_request',time:new Date().toISOString(),release,requestId,operation,
          status:res.statusCode,durationMs:Math.round(performance.now()-start),replayed,conflict
        })))
      }
    }
    if(pathname.startsWith('/works/') && (method==='GET' || method==='HEAD')){
      if(/^\/works\/@[a-z0-9-]{3,32}$/.test(pathname)){
        const origin=origins.find(o=>new URL(o).host===req.headers.host)??origins[0]
        await sitePage(db,pathname.slice(8),homepagePath,origin,res,method==='HEAD',url.searchParams.has('refresh'))
        return
      }
      await workPage(db,pathname.slice('/works/'.length),req,res,origins,homepagePath)
      return
    }
    if (method === 'GET' && (pathname === '/api/health/live' || pathname === '/api/health/ready')) {
      if (pathname.endsWith('/ready')) {
        try { await db.transaction(sql => sql.query('SELECT 1')) }
        catch { throw new Failure(503,'数据库暂时不可用') }
      }
      res.end(JSON.stringify({ok:true}))
      return
    }
    if(method==='GET' && pathname==='/api/operations/hub/updates'){
      await inbox.subscribe(req.headers.cookie??'',res)
      return
    }
    const download=pathname.match(/^\/api\/operations\/hub\/download\/([a-f0-9-]+)$/)
    if(download && (method==='GET'||method==='HEAD')){
      await downloadFile(db,download[1],req,res)
      return
    }
    const feedbackRoute=pathname.startsWith('/api/feedback/')
    const publishing = pathname.startsWith('/api/publications/')
    const petRoute = pathname.startsWith('/api/pets/')
    const mediaRoute = pathname.startsWith('/api/media/')
    const agentRoute = pathname.startsWith('/api/agent/')
    requireValue(feedbackRoute || agentRoute || mediaRoute || petRoute || publishing || pathname.startsWith('/api/operations/'),404,'接口不存在')
    const path = pathname.slice(pathname.indexOf('/',5))
    if(mediaRoute && /^\/items\/[a-f0-9-]+\/poster$/.test(path) && (method==='GET'||method==='HEAD')){
      await poster(db,mediaRoot,path,req,res)
      return
    }
    if(mediaRoute && path.startsWith('/play/') && (method==='GET' || method==='HEAD')){
      res.setHeader('X-Accel-Buffering','no')
      await deliverMedia(db,mediaRoot,path,req,res)
      return
    }
    let body: Record<string,unknown> = {}
    if (method !== 'GET') {
      requireValue(origins.includes(req.headers.origin ?? ''),403,'来源未授权')
      if(pathname==='/api/operations/hub/upload' && method==='POST'){
        res.end(JSON.stringify(await putFile(db,req)))
        return
      }
      if(mediaRoute && path==='/upload' && method==='POST'){
        await upload(db,state,req,res)
        return
      }
      requireValue(req.headers['content-type']?.split(';')[0] === 'application/json',415,'需要 JSON')
      const parts: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        const largeRequest=publishing || (mediaRoute && path.endsWith('/subtitles')) || (agentRoute && (path==='/topics' || path==='/hosted/resources' || path.endsWith('/runs'))) || (petRoute && (path.endsWith('/photo') || path==='/square' || method==='PATCH'))
        requireValue(size <= (publishing && path==='/sites/save'?6291456:largeRequest ? 420000 : 16384),413,'内容过大')
        parts.push(chunk)
      }
      try { body = JSON.parse(Buffer.concat(parts).toString() || '{}') }
      catch { throw new Failure(400,'JSON 格式无效') }
      requireValue(body && typeof body === 'object' && !Array.isArray(body),400,'需要 JSON 对象')
      if (path === '/login' || path === '/register' || path === '/password') {
        await countLoginAttempt(db,clientAddress(req.socket.remoteAddress,req.headers['x-forwarded-for'],trustProxy))
      }
    }
    if(feedbackRoute){
      const source=clientAddress(req.socket.remoteAddress,req.headers['x-forwarded-for'],trustProxy)
      const result=await feedback(db,method,path,body,req.headers.cookie??'',url.searchParams,source)
      res.end(JSON.stringify(result))
      return
    }
    if(agentRoute){
      const args=[method,path,body,req.headers.cookie ?? '',url.searchParams.get('after')] as const
      res.end(JSON.stringify(path.startsWith('/hosted/')?await hosted.handle(...args,url.searchParams.get('before')):await agentArchive(db,...args)))
      return
    }
    if(mediaRoute){
      const result=await media(db,mediaRoot,method,path,body,req.headers.cookie ?? '')
      res.end(JSON.stringify(result))
      return
    }
    if(publishing && path.startsWith('/sites/')){
      res.end(JSON.stringify(await sites(db,method,path,method==='GET'?Object.fromEntries(url.searchParams):body,req.headers.cookie??'')))
      return
    }
    if(petRoute && (path==='/care' || path.startsWith('/care/') || path==='/square')){
      res.end(JSON.stringify(await petLife(db,method,path,method==='GET'?Object.fromEntries(url.searchParams):body,req.headers.cookie??'')))
      return
    }
    if (publishing || petRoute) {
      const result = petRoute
        ? await pets(db,method,path,method==='GET' ? Object.fromEntries(url.searchParams):body,req.headers.cookie ?? '')
        : await publications(db,method,path,body,req.headers.cookie ?? '',url.searchParams.get('limit'))
      if ('filename' in result && typeof result.filename==='string') res.setHeader('Content-Disposition','attachment; filename="'+result.filename+'"')
      if (result.binary) {
        res.setHeader('Content-Type',result.binary.type)
        res.setHeader('X-Content-Type-Options','nosniff')
        res.setHeader('Content-Security-Policy',"default-src 'none'")
        res.end(result.binary.bytes)
      } else res.end(JSON.stringify(result.data))
      return
    }
    const result = await api(db,method,path,body,req.headers.cookie ?? '',url.searchParams.get('after'))
    if(result.change)inbox.notify(result.change)
    replayed=result.replayed===true
    if (result.cookie !== undefined) {
      res.setHeader('Set-Cookie','appsbases_session='+result.cookie+'; HttpOnly; Path=/api; SameSite=Strict; Max-Age='+(result.cookie ? 604800 : 0)+(production ? '; Secure' : ''))
    }
    res.end(JSON.stringify(result.data))
  } catch (error) {
    if(res.headersSent || res.destroyed){res.destroy();return}
    conflict=error instanceof TaskConflict
    const expected = error instanceof Failure
    res.statusCode = expected ? error.status : 500
    if (res.statusCode>=500) console.error(JSON.stringify({
      event:'api_error',requestId,status:res.statusCode,method:req.method,
      release,error:error instanceof Error ? error.name : 'unknown'
    }))
    res.end(JSON.stringify({error:expected ? error.message : '服务暂时不可用',requestId,
      latest:error instanceof TaskConflict || error instanceof PetConflict?error.latest:undefined}))
  }
})
const port = Number(process.env.APPSBASES_API_PORT || 4186)
server.listen(port,'127.0.0.1',() => {
  const address=server.address()
  if (address && typeof address==='object') console.log('APPSBASES API http://127.0.0.1:'+address.port)
})
function stop() { inbox.close(); clearInterval(reportTimer);clearInterval(sweep); server.close(() => { void hosted.close().finally(()=>db.close()) }) }
process.once('SIGTERM',stop)
process.once('SIGINT',stop)
