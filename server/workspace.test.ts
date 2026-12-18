import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {database} from './db.ts'
import {api} from './api.ts'
import {session} from './auth.ts'
import {hostedConfig,hostedService} from './hosted-agent.ts'
import {compatibleChat,providers} from './models.ts'
import {brief,generateDue} from './briefs.ts'
import type {PersonalDesk,Resource} from '../shared/work.ts'
import type {HostedDesk} from '../shared/hosted-agent.ts'
import type {TeamTask} from '../shared/operations.ts'

test('项目、评论、通知、报告和个人工作台隔离，角色与版本检查',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  async function join(team:string,editor=true){
    const id=uuid()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO teams(id,name) VALUES($1,'运营') ON CONFLICT DO NOTHING",[team])
      await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash,can_edit) VALUES($1,$2,$3,'成员','fixture',$4)",[id,team,id,editor])
      return 'appsbases_session='+await session(sql,id)
    })
    const post=(path:string,args:object,method='POST')=>api(db,method,path,{actorId:id,...args},cookie)
    const get=async <T>(path:string)=>(await api(db,'GET',path,{},cookie)).data as T
    const desk=()=>get<PersonalDesk>('/desk')
    return {post,get,desk,id,cookie}
  }
  const team=uuid(),a=await join(team),b=await join(team),reader=await join(team,false),other=await join(uuid())
  const project={id:uuid(),name:'新品项目'}
  await assert.rejects(reader.post('/projects',project),{status:403})
  await a.post('/projects',project)
  const args={requestId:uuid(),project:project.id,priority:'紧急',title:'编写产品手册'}
  await assert.rejects(other.post('/tasks',args),{status:400})
  await assert.rejects(a.post('/tasks',{...args,priority:'未知'}),{status:400})
  const create={...args,assignee:b.id}
  const task=(await a.post('/tasks',create)).data as {id:string}
  await a.post('/tasks',create)
  await assert.rejects(a.post('/tasks',{...create,priority:'低'}),{status:409})
  const path='/tasks/'+task.id
  const comment={id:uuid(),content:'校对完成'}
  const before=await a.get<{revision:string}>('/board')
  await assert.rejects(other.get(path+'/comments'),{status:404})
  await assert.rejects(reader.post(path+'/comments',comment),{status:403})
  await b.post(path+'/comments',comment)
  await b.post(path+'/comments',comment)
  assert.equal((await reader.get<unknown[]>(path+'/comments')).length,1)
  const board=await a.get<{tasks:TeamTask[],revision:string}>('/board')
  assert.notEqual(board.revision,before.revision)
  assert.equal(board.tasks[0].comments,1)
  assert.equal((await a.desk()).unread,1)
  assert.equal((await b.desk()).unread,1)
  assert.equal((await other.desk()).unread,0)
  const ids=(await b.desk()).notices.map(n=>n.id)
  await a.post('/desk/read',{ids})
  assert.equal((await b.desk()).unread,1)
  await b.post('/desk/read',{ids})
  assert.equal((await b.desk()).unread,0)
  await a.post('/desk/app',{slug:'homepage',favorite:true})
  await a.post('/desk/app',{slug:'homepage',open:true})
  assert.equal((await a.desk()).apps[0].favorite,true)
  assert.equal((await b.desk()).apps.length,0)
  await a.post('/desk/profile',{name:'组长',bio:'私有资料',symbol:'山'})
  assert.doesNotMatch(JSON.stringify(await b.get('/board')),/私有资料/)
  await a.post('/projects',{...project,archived:true})
  await assert.rejects(a.post('/tasks',{...create,requestId:uuid()}),{status:400})
  await b.post(path,{version:1,priority:'普通',stage:'已完成',requestId:uuid()},'PATCH')
  assert.match((await a.get<{text:string}>('/brief/day')).text,/完成 1 项/)
  assert.doesNotMatch((await other.get<{text:string}>('/brief/week')).text,/编写产品手册/)
  const next=await db.transaction(async sql=>{
    const {currentAccount}=await import('./auth.ts')
    return brief(sql,await currentAccount(sql,a.cookie),true,new Date('2036-01-03T00:00:00Z'))
  })
  assert.doesNotMatch(next.text,/编写产品手册/)
  const archive='/brief/archive'
  await assert.rejects(reader.post(archive,{enabled:true}),{status:403})
  await db.transaction(sql=>sql.query('UPDATE accounts SET admin=true WHERE id=$1',[a.id]))
  await a.post(archive,{enabled:true})
  const archiveList=async(who:typeof a)=>(await who.get<{items:unknown[]}>(archive)).items
  await generateDue(db,new Date('2026-12-18T09:59:00Z'))
  assert.equal((await archiveList(a)).length,0)
  for(let i=0;i<2;i++)await generateDue(db,new Date('2026-12-18T10:00:00Z'))
  assert.equal((await archiveList(reader)).length,2)
  assert.equal((await archiveList(other)).length,0)
  await a.post(archive,{enabled:false})
  await generateDue(db,new Date('2026-12-19T10:00:00Z'))
  assert.equal((await archiveList(a)).length,2)
  const models=hostedConfig({APPSBASES_OLLAMA_MODELS:'a,b',APPSBASES_DEEPSEEK_MODELS:'chat',APPSBASES_DEEPSEEK_KEY:'fake-key'})
  let messages=''
  const service=hostedService(db,models,async work=>{
    messages=JSON.stringify(work.messages)
    return 'complete'
  })
  t.after(()=>service.close())
  const call=(actor:typeof a,method:string,url:string,body:object={})=>service.handle(method,'/hosted/'+url,{ownerId:actor.id,...body},actor.cookie,null)
  const info=await call(a,'GET','') as HostedDesk
  assert.equal(info.models?.length,3)
  await call(a,'POST','preference',{modelId:'ollama:b'})
  assert.equal((await call(a,'GET','') as HostedDesk).defaultModel,'ollama:b')
  assert.equal((await call(b,'GET','') as HostedDesk).defaultModel,'ollama:a')
  assert.doesNotMatch(JSON.stringify(info),/fake-key/)
  const doc={id:uuid(),kind:'document',name:'流程',content:'资料片段',version:0}
  await call(a,'POST','resources',doc)
  const items=async(actor:typeof a)=>(await call(actor,'GET','resources') as {items:Resource[]}).items
  assert.equal((await items(b)).length,0)
  await assert.rejects(call(b,'DELETE','resources',{...doc,version:1}),{status:409})
  const input={requestId:uuid(),prompt:'介绍流程',retry:false,parentId:null,modelId:'DEEPSEEK:chat',selection:{documents:[{id:doc.id,version:1}]}}
  const route='topics/'+uuid()+'/runs'
  await assert.rejects(call(a,'POST',route,input),{status:400})
  const send={...input,confirmProvider:input.modelId}
  await assert.rejects(call(b,'POST',route,send),{status:409})
  await call(a,'POST',route,send)
  assert.match(messages,/资料片段/)
  await assert.rejects(call(a,'POST',route,{...send,modelId:'ollama:b'}),{status:409})
  await call(a,'POST','resources',{...doc,version:1,content:'第二版'})
  await assert.rejects(call(a,'POST','resources',{...doc,version:1}),{status:409})
  await call(a,'DELETE','resources',{id:doc.id,version:2})
  assert.equal((await items(a)).length,0)
})

test('兼容模型仅连接声明的端点，跨块读取流和计量，截断不能误报完成',async t=>{
  const [provider]=providers({APPSBASES_OPENAI_MODELS:'fixture',APPSBASES_OPENAI_KEY:'fixture-key'})
  let end=true
  t.mock.method(globalThis,'fetch',async(url:string,init:{headers:{Authorization:string}})=>{
    assert.equal(url,provider.endpoint)
    assert.equal(init.headers.Authorization,'Bearer fixture-key')
    const data=new TextEncoder().encode('data: {"choices":[{"delta":{"content":"回答"}}]}\n\ndata: {"choices":[{"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":2}}\n\n'+(end?'data: [DONE]\n\n':''))
    return new Response(new ReadableStream({start(c){for(const byte of data)c.enqueue(Uint8Array.of(byte));c.close()}}))
  })
  let answer=''
  const invoke=()=>compatibleChat(provider,[],20,new AbortController().signal,s=>answer+=s,(i,o)=>assert.deepEqual([i,o],[1,2]))
  assert.equal(await invoke(),'complete')
  assert.equal(answer,'回答')
  end=false
  await assert.rejects(invoke(),/中断/)
})
