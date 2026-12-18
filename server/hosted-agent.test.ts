import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {database} from './db.ts'
import {session} from './auth.ts'
import {hostedService} from './hosted-agent.ts'
import type {HostedDesk,HostedRun,HostedThread} from '../shared/hosted-agent.ts'
import {localContext,parseContext,recentRounds} from '../shared/hosted-context.ts'

test('本机预览仅取完整的最近问答，保留主动选择的对话顺序',()=>{
  const pairs=localContext([{role:'user',content:'一'},{role:'assistant',content:'中断',status:'stopped'},
    {role:'assistant',content:'可用'},{role:'user',content:'未回答'},{role:'user',content:'二'},{role:'assistant',content:'答二'}])
  assert.deepEqual(pairs,[{prompt:'一',answer:'可用'},{prompt:'二',answer:'答二'}])
  assert.deepEqual(recentRounds(pairs,4),pairs.slice(1))
  assert.throws(()=>parseContext(Array(13).fill(pairs[0])))
  assert.throws(()=>parseContext([{prompt:'一',answer:'x'.repeat(20000)}]))
  assert.throws(()=>parseContext([{prompt:'问题\uD83D',answer:'\uDE00回复'}]))
  assert.deepEqual(parseContext([{prompt:'🌞',answer:'😀'}]),[{prompt:'🌞',answer:'😀'}])
  assert.deepEqual(parseContext([{...pairs[0],draft:'本机草稿'}]),pairs.slice(0,1))
})

test('托管生成按请求去重，共享容量和次数，重连、停止、重试及恢复均保持账号隔离',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  const team=randomUUID()
  await db.transaction(sql=>sql.query("INSERT INTO teams(id,name) VALUES($1,'托管试点')",[team]))
  async function actor(){
    const id=randomUUID()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin) VALUES($1,$2,$3,'试点','fixture',true)",[id,team,id])
      return 'appsbases_session='+await session(sql,id)
    })
    return {id,cookie}
  }
  const a=await actor(),b=await actor()
  const config={model:'fixture',daily:3,parallel:1,maxOutput:64}
  let calls=0,release=()=>{}
  const contexts:string[][]=[]
  const service=hostedService(db,config,async(work,_config,signal,append,usage)=>{
    calls++;contexts.push(work.messages.map(m=>m.content))
    append('第一段')
    await new Promise<void>((resolve,reject)=>{
      release=resolve
      signal.addEventListener('abort',()=>reject(Error('已取消')),{once:true})
    })
    append('第二段');usage(9,11);return 'complete'
  })
  const second=hostedService(db,config)
  t.after(async()=>{await service.close();await second.close();await db.close()})
  const desk=(who=a)=>service.handle('GET','/hosted/',{},who.cookie,null) as Promise<HostedDesk>
  const topic=randomUUID(),path='/hosted/topics/'+topic
  const submit=(who:typeof a,route:string,data:object)=>service.handle('POST',route+'/runs',{ownerId:who.id,...data},who.cookie,null) as Promise<HostedRun>
  const first={requestId:randomUUID(),parentId:null,retry:false,prompt:'我的问题'}
  const seeded={...first,seed:[{prompt:'本机提问',answer:'选中的答复'}]}
  const [one,two]=await Promise.all([submit(a,path,seeded),submit(a,path,seeded)])
  assert.deepEqual(contexts[0],['本机提问','选中的答复',first.prompt])
  await assert.rejects(submit(a,path,first),{status:409})
  assert.equal(one.id,two.id);assert.equal(calls,1);assert.equal((await desk()).used,1)
  const runPath='/hosted/runs/'+one.id
  const get=()=>second.handle('GET',runPath,{},a.cookie,null) as Promise<HostedRun>
  const wait=async(fn:()=>Promise<boolean>)=>{
    for(let i=0;i<80;i++){if(await fn())return;await delay(50)}
    assert.fail('状态未在时限内变化')
  }
  await assert.rejects(submit(b,'/hosted/topics/'+randomUUID(),{...first,requestId:randomUUID()}),{status:429})
  assert.equal((await desk(b)).used,0);assert.deepEqual((await desk(b)).topics,[])
  for(const route of [path,runPath])await assert.rejects(second.handle('GET',route,{},b.cookie,null),{status:404})
  await assert.rejects(second.handle('POST',runPath+'/stop',{ownerId:b.id},b.cookie,null),{status:404})
  await wait(async()=>(await get()).answer==='第一段')
  const snap=await get()
  assert.deepEqual(await second.handle('GET',runPath,{},a.cookie,String(snap.revision)),{unchanged:true})
  await Promise.all([1,2].map(()=>second.handle('POST',runPath+'/stop',{ownerId:a.id},a.cookie,null)))
  assert.equal((await get()).status,'stopped');assert.equal((await get()).answer,'第一段')
  const retry={...first,requestId:randomUUID(),parentId:one.id,retry:true}
  const r=await submit(a,path,retry);release()
  const read=(id:string)=>service.handle('GET','/hosted/runs/'+id,{},a.cookie,null) as Promise<HostedRun>
  await wait(async()=>(await read(r.id)).status==='complete')
  const done=await read(r.id);assert.equal(done.output_tokens,11);assert.equal(done.input_tokens,9)
  assert.deepEqual(contexts[1],['本机提问','选中的答复',first.prompt]);assert.equal(done.question_id,one.id)
  assert.ok(done.first_text_at);assert.equal(done.failure_kind,null)
  await service.handle('POST','/hosted/runs/'+r.id+'/stop',{ownerId:a.id},a.cookie,null)
  assert.equal((await read(r.id)).status,'complete')
  const next=await submit(a,path,{...first,requestId:randomUUID(),parentId:r.id,prompt:'追问'})
  assert.deepEqual(contexts[2],['本机提问','选中的答复',first.prompt,'第一段第二段','追问'])
  await db.transaction(sql=>sql.query("UPDATE hosted_runs SET lease_until=now()-interval '1 minute' WHERE id=$1",[next.id]))
  await wait(async()=>(await read(next.id)).status==='interrupted')
  release()
  assert.equal((await desk()).used,3)
  await assert.rejects(submit(a,path,{...first,requestId:randomUUID(),parentId:next.id}),{status:429})
  await service.handle('DELETE',path,{ownerId:a.id},a.cookie,null)
  await assert.rejects(submit(a,path,first),{status:410})
  assert.equal((await desk()).used,3);assert.deepEqual((await desk()).topics,[])
})

test('主题和回复跨页读取，翻页位置可在原记录删除或新增消息后继续使用',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  const service=hostedService(db,{model:'',daily:1,parallel:1,maxOutput:64})
  t.after(async()=>{await service.close();await db.close()})
  const owner=randomUUID(),other=randomUUID(),team=randomUUID()
  const topics=Array.from({length:62},()=>randomUUID())
  const id=topics[0],path='/hosted/topics/'+id
  const [cookie,otherCookie]=await db.transaction(async sql=>{
    await sql.query("INSERT INTO teams(id,name) VALUES($1,'分页')",[team])
    for(const user of [owner,other])await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin) VALUES($1,$2,$3,'分页','fixture',true)",[user,team,user])
    await sql.query(`INSERT INTO hosted_topics(id,owner,title,updated_at)
      SELECT topic,$1,'历史',timestamptz '2026-01-01 00:00:00.123456+00' + CASE WHEN pos<=34 THEN interval '1 microsecond' ELSE interval '0' END
      FROM unnest($2::uuid[]) WITH ORDINALITY ids(topic,pos)`,[owner,topics])
    await sql.query(`INSERT INTO hosted_runs(id,owner,topic,ordinal,question_id,prompt,model,answer,status,lease_until)
      SELECT gen_random_uuid(),$1,$2,n,$3,'原问题','fixture','回复'||n,'complete',now() FROM generate_series(1,26) n`,[owner,id,randomUUID()])
    return ['appsbases_session='+await session(sql,owner),'appsbases_session='+await session(sql,other)]
  })
  const list=(cursor:string|null,auth=cookie)=>service.handle('GET','/hosted/',{},auth,cursor) as Promise<HostedDesk>
  const first=await list(null)
  const expected=[...topics.slice(0,34).sort().reverse(),...topics.slice(34).sort().reverse()]
  assert.deepEqual(first.topics.map(t=>t.id),expected.slice(0,30))
  assert.ok(first.next)
  // Move the first boundary, then delete the second boundary without deleting the long test thread.
  await db.transaction(sql=>sql.query('UPDATE hosted_topics SET updated_at=now() WHERE id=$1',[expected[29]]))
  const second=await list(first.next)
  assert.deepEqual(second.topics.map(t=>t.id),expected.slice(30,60))
  assert.ok(second.next)
  await db.transaction(sql=>sql.query('DELETE FROM hosted_topics WHERE id=$1',[expected[59]]))
  const third=await list(second.next)
  assert.deepEqual(third.topics.map(t=>t.id),expected.slice(60))
  assert.equal(third.next,null)
  assert.deepEqual((await list(first.next,otherCookie)).topics,[])
  await assert.rejects(list('invalid'),{status:400})
  await assert.rejects(list('2026-02-31T00:00:00.123456Z|'+id),{status:400})
  const read=(before:string|null=null,auth=cookie)=>service.handle('GET',path,{},auth,null,before) as Promise<HostedThread>
  const latest=await read()
  assert.deepEqual(latest.runs.map(r=>r.ordinal),Array.from({length:12},(_,i)=>i+15))
  assert.equal(latest.before,15)
  await db.transaction(sql=>sql.query(`INSERT INTO hosted_runs(id,owner,topic,ordinal,question_id,prompt,model,lease_until)
    VALUES($1,$2,$3,27,$1,'新提问','fixture',now()+interval '1 hour')`,[randomUUID(),owner,id]))
  const middle=await read(String(latest.before)),oldest=await read(String(middle.before))
  assert.equal(middle.before,3);assert.equal(oldest.before,null)
  assert.deepEqual([...oldest.runs,...middle.runs,...latest.runs].map(r=>r.ordinal),Array.from({length:26},(_,i)=>i+1))
  assert.equal((await read()).runs.at(-1)?.ordinal,27)
  await assert.rejects(read('15',otherCookie),{status:404})
  await assert.rejects(read('2147483648'),{status:400})
})
