import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

test('HTTP 会话、匿名撤回、跨会话协作和重启持久化',{timeout:45000},async t=>{
  const state=await mkdtemp(join(tmpdir(),'appsbases-http-'))
  let base=''
  let child:ReturnType<typeof spawn>|undefined
  async function start() {
    const cp=spawn(process.execPath,['--experimental-strip-types','server/start.ts','--bootstrap'],{
      env:{...process.env,NODE_ENV:'test',APPSBASES_STATE:state,DATABASE_URL:'',APPSBASES_API_PORT:'0',APPSBASES_ORIGINS:'http://127.0.0.1:5173',APPSBASES_HOMEPAGE_PATH:'/portfolio/'},stdio:['ignore','pipe','pipe']
    })
    let diagnostic=''
    cp.stderr.on('data',chunk=>{
      const message=chunk.toString()
      const code=message.match(/\b(?:E[A-Z]{3,}|ERR_[A-Z_]+)\b/)?.[0]
      if(code)diagnostic=code
    })
    child=cp
    await new Promise<void>((resolve,reject)=>{
      cp.stdout.on('data',data=>{
        const match=/APPSBASES API (http:\/\/127\.0\.0\.1:\d+)/.exec(data.toString())
        if(match){base=match[1];resolve()}
      })
      cp.once('error',reject)
      cp.once('exit',code=>reject(Error('服务启动中止 '+code+' '+diagnostic)))
    })
  }
  async function stop() {
    if(child && child.exitCode===null && child.signalCode===null){
      const done=once(child,'exit')
      child.kill('SIGTERM')
      await done
    }
  }
  t.after(async()=>{await stop();await rm(state,{recursive:true,force:true})})
  await start()
  const origin='http://127.0.0.1:5173'
  async function http(path:string,cookie='',method='GET',data?:object) {
    return fetch(base+'/api/'+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:data ? JSON.stringify(data):undefined})
  }
  const ops=(p:string,c='',m='GET',data?:object)=>http('operations/'+p,c,m,data)
  async function joinUser(name:string,invite:string) {
    const res=await ops('register','','POST',{invite,name,login:name,password:'local-fixture-012345'})
    assert.equal(res.status,200)
    const set=res.headers.get('set-cookie')!
    assert.match(set,/HttpOnly/)
    assert.match(set,/Path=\/api;/)
    return set.split(';')[0]
  }
  const admin=await joinUser('a',(await readFile(join(state,'initial-invite.txt'),'utf8')).trim())
  const member=await joinUser('b',(await (await ops('invitations',admin,'POST',{canEdit:true})).json()).invite)
  const b=(await (await ops('board',member)).json()).user.id
  const prompt={role:'user',content:'旧版主题 🐈'}
  const partial={role:'assistant',content:'已收到的文字',status:'stopped'}
  const topic={title:'第一份记录',messages:[prompt,partial]}
  const archive={ownerId:b,source:origin,localId:'first',topic}
  const agent=(path:string,cookie=member,method='GET',data?:object)=>http('agent/'+path,cookie,method,data)
  assert.equal((await agent('','')).status,401)
  assert.equal((await agent('topics',admin,'POST',archive)).status,409)
  const copies=await Promise.all([agent('topics',member,'POST',archive),agent('topics',member,'POST',archive)])
  const results=await Promise.all(copies.map(r=>r.json()))
  assert.deepEqual(results.map(r=>r.added).sort(),[false,true])
  const entryId=results[0].entry.id
  assert.equal(entryId,results[1].entry.id)
  const detail='topics/'+entryId
  assert.equal((await agent(detail,admin)).status,404)
  assert.deepEqual((await (await agent('',admin)).json()).entries,[])
  const invalid=await agent('topics',member,'POST',{...archive,topic:{...topic,messages:[{role:'system',content:'无效'}]}})
  assert.equal(invalid.status,400)
  const changed=await (await agent('topics',member,'POST',{...archive,topic:{...topic,messages:[...topic.messages,{role:'user',content:'补充问题'}]}})).json()
  assert.notEqual(changed.entry.id,entryId)
  assert.equal((await (await agent('')).json()).entries.length,2)
  const secondLogin=await ops('login','','POST',{login:'b',password:'local-fixture-012345'})
  const anotherSession=secondLogin.headers.get('set-cookie')!.split(';')[0]
  assert.deepEqual((await (await agent(detail,anotherSession)).json()).messages,[prompt,partial])
  const creation=await ops('tasks',admin,'POST',{title:'试点交接',assignee:b,requestId:randomUUID()})
  assert.equal(creation.status,200)
  const task=await creation.json()
  assert.equal((await ops('tasks/'+task.id,member,'PATCH',{stage:'已完成',version:1,requestId:randomUUID()})).status,200)
  assert.equal((await (await ops('tasks/'+task.id+'/history',admin)).json())[0].actor,'b')
  const cross=await fetch(base+'/api/operations/tasks',{method:'POST',headers:{Origin:'https://outside.invalid',Cookie:admin,'Content-Type':'application/json'},body:'{}'})
  assert.equal(cross.status,403)
  await stop(); await start()
  assert.deepEqual((await (await agent(detail,anotherSession)).json()).messages,[prompt,partial])
  assert.equal((await agent(detail,member,'DELETE',{ownerId:b})).status,200)
  assert.equal((await agent(detail,anotherSession)).status,404)
  assert.equal((await agent('topics/'+changed.entry.id,anotherSession)).status,200)
  for(let i=0;i<30;i++){
    const response=await agent('topics',member,'POST',{...archive,localId:'paged-'+i})
    assert.equal(response.status,200)
  }
  const page=await (await agent('')).json()
  assert.equal(page.entries.length,30)
  const next=await (await agent('?after='+page.next)).json()
  assert.equal(next.entries.length,1)
  assert.equal(next.next,null)
  assert.equal(new Set([...page.entries,...next.entries].map(entry=>entry.id)).size,31)
  await agent('topics/'+page.next,member,'DELETE',{ownerId:b})
  assert.equal((await agent('?after='+page.next)).status,409)
  assert.equal((await (await ops('board',member)).json()).tasks[0].stage,'已完成')
  assert.equal((await ops('members/'+b+'/editorial',admin,'PATCH',{role:'publisher'})).status,200)
  const id=randomUUID()
  const cover='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAioAAAAASUVORK5CYII='
  const pub=(p:string,c='',m='GET',data?:object)=>http('publications/'+p,c,m,data)
  const profileId=randomUUID()
  assert.equal((await pub('drafts',member,'POST',{id:profileId,kind:'profile',title:'试点简介',body:'仅供测试'})).status,200)
  assert.equal(await (await pub('profile')).json(),null)
  assert.equal((await pub(profileId+'/publish',member,'POST',{version:1,expectedPublished:null,expectedProfile:null})).status,200)
  await stop(); await start()
  const profile=await pub('profile')
  assert.equal(profile.headers.get('cache-control'),'no-store')
  assert.equal((await profile.json()).name,'试点简介')
  assert.equal((await pub(profileId+'/withdraw',member,'POST',{expectedPublished:1})).status,200)
  assert.equal(await (await pub('profile')).json(),null)
  const share=()=>fetch(base+'/works/'+id)
  const draft={id,title:'测试作品 <&>',body:'正文 <script>test()</script>',summary:'摘要 "文字"',cover,
    experience:'/apps/pet-street/',category:'宠物生活',cover_alt:'封面说明',cover_credit:'试点作者'}
  assert.equal((await pub('drafts',member,'POST',draft)).status,200)
  assert.equal((await share()).status,404)
  assert.equal((await fetch(base+'/works/'+profileId)).status,404)
  assert.equal((await pub(id+'/publish',member,'POST',{version:1,expectedPublished:null})).status,200)
  const shareResponse=await share()
  assert.equal(shareResponse.status,200)
  assert.equal(shareResponse.headers.get('cache-control'),'no-store')
  assert.match(shareResponse.headers.get('content-security-policy')!,/script-src 'nonce-/)
  const html=await shareResponse.text()
  assert.ok(html.includes('property="og:title" content="测试作品 &lt;&amp;&gt;"'))
  assert.ok(html.includes('property="og:description" content="摘要 &quot;文字&quot;"'))
  assert.ok(html.includes('property="og:image" content="'+origin+'/api/publications/'+id+'/cover/1"'))
  assert.ok(html.includes('href="/portfolio/"'))
  assert.ok(html.includes('href="/apps/pet-street/"'))
  assert.match(html,/封面说明/);assert.match(html,/试点作者/);assert.match(html,/宠物生活/)
  assert.doesNotMatch(html,/<script>test/)
  assert.match(html,/正文 &lt;script&gt;/)
  const nextDraft={...draft,version:1,title:'二版作品',category:'新分类',experience:'https://example.test/start',cover:null}
  assert.equal((await pub(id+'/draft',member,'PATCH',nextDraft)).status,200)
  assert.doesNotMatch(await (await share()).text(),/二版作品|新分类/)
  assert.equal((await pub(id+'/publish',member,'POST',{version:2,expectedPublished:1})).status,200)
  const updated=await (await share()).text()
  assert.match(updated,/二版作品/);assert.match(updated,/新分类/)
  assert.doesNotMatch(updated,/og:image|封面说明|试点作者/)
  assert.equal((await pub(id+'/cover/1')).status,404)
  assert.equal((await pub(id+'/publish',member,'POST',{version:1,expectedPublished:2})).status,200)
  assert.match(await (await share()).text(),/封面说明/)
  const warm=await pub(id+'/cover/1')
  assert.equal(warm.headers.get('content-type'),'image/png')
  assert.equal(warm.headers.get('cache-control'),'no-store')
  assert.equal((await (await pub('')).json()).length,1)
  assert.equal((await pub(id)).status,200)
  const begin=performance.now()
  assert.equal((await pub(id+'/withdraw',member,'POST',{expectedPublished:1})).status,200)
  assert.deepEqual(await (await pub('')).json(),[])
  assert.equal((await pub(id)).status,404)
  assert.equal((await pub(id+'/cover/1')).status,404)
  const removed=await share()
  assert.equal(removed.status,404)
  const missing=await removed.text()
  assert.match(missing,/返回作品列表/)
  assert.doesNotMatch(missing,/测试作品|试点作者|og:image|宠物生活/)
  assert.ok(performance.now()-begin<300000)
})
