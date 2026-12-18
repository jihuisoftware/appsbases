import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {session} from './auth.ts'
import {database} from './db.ts'
import {api} from './api.ts'
import {sites} from './sites.ts'
import {initialLayout} from '../shared/products.ts'
import type {Profile,CalendarData,Entry,ChatMessage} from '../shared/hub.ts'

test('协作工具限定文件和消息访问范围，日程跨月且排期使用看板版本',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const team=uuid()
  async function person(group:string,editor=false){
    const actorId=uuid()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO teams(id,name) VALUES($1,'测试') ON CONFLICT DO NOTHING",[group])
      await sql.query(`INSERT INTO accounts(id,team_id,login,display_name,password_hash,can_edit,editorial_role)
        VALUES($1,$2,$3,'成员','fixture',$4,$5)`,[actorId,group,actorId,editor,editor?'publisher':'none'])
      return 'appsbases_session='+await session(sql,actorId)
    })
    async function call(path:string,body:object={},method='POST',after:string|null=null){
      return (await api(db,method,path,{actorId,...body},cookie,after)).data
    }
    return {actorId,cookie,call,get:async <T>(path:string,after?:string)=>await call(path,{},'GET',after) as T}
  }
  const a=await person(team,true),b=await person(team),c=await person(team),d=await person(uuid())
  const file=uuid()
  await db.transaction(sql=>sql.query(`INSERT INTO hub_files(id,team_id,owner,title,size,bytes,folder)
    VALUES($1,$2,$3,'测试文件',3,$4,'私密目录')`,[file,team,a.actorId,Buffer.from('abc')]))
  const files='/hub/files',channel='/hub/messages/team',direct='/hub/messages/'
  const share={id:file,title:'测试文件',folder:'私密目录',shared:true,version:1}
  const post={id:uuid(),content:'消息内容',attachment:file}
  const read=async(who:typeof a,path=channel)=>(await who.get<{messages:ChatMessage[]}>(path)).messages
  await assert.rejects(a.call(channel,post),{status:404})
  await assert.rejects(b.call(files,share,'PATCH'),{status:409})
  await a.call(files,share,'PATCH')
  assert.equal((await b.get<{files:Entry[]}>(files)).files[0].folder,'')
  assert.equal((await d.get<{files:Entry[]}>(files)).files.length,0)
  await a.call(channel,post);await a.call(channel,post)
  await assert.rejects(a.call(channel,{...post,content:'另一条'}),{status:409})
  assert.equal((await read(b)).length,1)
  assert.equal((await read(d)).length,0)
  assert.equal((await b.get<Profile>('/hub')).unread.team,1)
  const shared=(await read(b))[0]
  await b.call(channel,{through:shared.seq},'PUT')
  assert.deepEqual((await b.get<Profile>('/hub')).unread,{})
  await a.call(files,{...share,version:2,shared:false},'PATCH')
  assert.equal((await read(b))[0].file_name,null)
  await assert.rejects(b.call(channel,{id:post.id},'DELETE'),{status:404})
  await a.call(channel,{id:post.id},'DELETE')
  assert.equal((await read(b))[0].content,'')
  const chat={id:uuid(),content:'仅双方可见'}
  await a.call(direct+b.actorId,chat)
  assert.equal((await read(b,direct+a.actorId))[0].content,chat.content)
  assert.equal((await read(c,direct+a.actorId)).length,0)
  await assert.rejects(a.call(direct+d.actorId,chat),{status:404})
  await assert.rejects(b.call(direct+a.actorId,{through:shared.seq},'PUT'),{status:404})
  const calendar='/hub/calendar',from='2026-12-28'
  const event={id:uuid(),version:0,shared:false,title:'跨年安排',note:'备注',starts:'2026-12-31T23:00',ends:'2027-01-01T01:00'}
  await a.call(calendar,event)
  const schedule=(who:typeof a)=>who.get<CalendarData>(calendar,from)
  assert.equal((await schedule(b)).events.length,0)
  assert.equal((await schedule(a)).events.length,1)
  await a.call(calendar,{...event,shared:true,version:1})
  assert.equal((await schedule(b)).events.length,1)
  assert.equal((await schedule(d)).events.length,0)
  await assert.rejects(b.call(calendar,{...event,version:2},'DELETE'),{status:409})
  await assert.rejects(a.call(calendar,{...event,version:1}),{status:409})
  await a.call(calendar,{...event,version:2},'DELETE')
  const input={requestId:uuid(),title:'测试排期',starts:'2026-12-30',due:'2027-01-02'}
  await assert.rejects(a.call('/tasks',{...input,due:'2026-12-01'}),{status:400})
  const task=await a.call('/tasks',input) as {id:string}
  const patch={requestId:uuid(),version:1,starts:'2026-12-31'}
  const path='/tasks/'+task.id
  await assert.rejects(b.call(path,patch,'PATCH'),{status:403})
  await a.call(path,patch,'PATCH')
  await assert.rejects(a.call(path,{...patch,requestId:uuid()},'PATCH'),{status:409})
  assert.equal((await schedule(b)).tasks[0].id,task.id)
  assert.equal((await schedule(d)).tasks.length,0)
  const draft={name:'示例',theme:'薄荷',bio:'',links:[],avatar:'',banner:'',photos:[],
    articles:[{title:'隐藏标题',body:'隐藏文章',id:uuid(),category:'',tags:''}],layout:{...initialLayout,hidden:['articles']}}
  const save=(value:object)=>sites(db,'POST','/sites/save',{actorId:a.actorId,version:0,handle:'sample',draft:value},a.cookie)
  await assert.rejects(save({...draft,layout:{...initialLayout,order:['links','links','works','articles']}}),{status:400})
  await save(draft)
  await sites(db,'POST','/sites/publish',{actorId:a.actorId,owner:a.actorId,version:1,published:null},a.cookie)
  assert.doesNotMatch(JSON.stringify(await sites(db,'GET','/sites/sample',{},'')),/隐藏标题|隐藏文章/)
  assert.doesNotMatch(JSON.stringify(await b.call('/search',{query:'隐藏标题'})),/隐藏标题/)
  assert.match(JSON.stringify(await sites(db,'GET','/sites/',{},a.cookie)),/隐藏文章/)
})
