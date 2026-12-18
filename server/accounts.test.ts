import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {api} from './api.ts'
import {database} from './db.ts'
import {cleanupExpired,issueInvite} from './auth.ts'
import {pets} from './pets.ts'

test('改密、停用和恢复使旧会话失效，看板版本随成员与任务更新',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const team=randomUUID(),password=randomUUID(),newPassword=randomUUID()
  const seed=(id:string,admin:boolean)=>db.transaction(async sql=>{
    await sql.query("INSERT INTO teams(id,name) VALUES($1,'试点') ON CONFLICT DO NOTHING",[id])
    return issueInvite(sql,id,true,admin)
  })
  const call=(cookie:string,method:string,path:string,data:Record<string,unknown>={},after?:string)=>api(db,method,path,data,cookie,after)
  const sign=async(login:string,pass:string,invite?:string)=>{
    const {cookie}=await call('','POST',invite?'/register':'/login',{login,name:login,password:pass,invite})
    return 'appsbases_session='+cookie
  }
  const board=async(cookie:string,after?:string)=>(await call(cookie,'GET','/board',{},after)).data as {
    user:{id:string},revision:string,tasks:{id:string,assignee:string}[],members:{id:string,disabled:boolean}[]}
  const admin=await sign('admin',password,await seed(team,true))
  const first=await board(admin), actorId=first.user.id
  const member=await sign('member',password,await seed(team,false))
  const other=await sign('other',password,await seed(randomUUID(),true))
  const before=await board(admin,first.revision)
  const id=(await board(member,before.revision)).user.id
  assert.equal(before.members.length,2)
  assert.deepEqual(await board(admin,before.revision),{unchanged:true})
  const another=await sign('member',password)
  const change=(currentPassword:string)=>call(member,'POST','/password',{actorId:id,currentPassword,newPassword})
  await assert.rejects(change('wrong'),{status:400})
  await board(another)
  assert.equal((await change(password)).cookie,'')
  for(const old of [member,another])await assert.rejects(board(old),{status:401})
  await assert.rejects(sign('member',password),{status:401})
  const fresh=await sign('member',newPassword)
  const create=()=>call(admin,'POST','/tasks',{title:'测试',assignee:id,requestId:randomUUID()})
  await create()
  const created=await board(admin,before.revision)
  assert.equal(created.tasks[0].assignee,id)
  const status=(target:string,disabled=true)=>call(admin,'PATCH','/members/'+target+'/status',{disabled,actorId})
  await assert.rejects(status(actorId),{status:403})
  await assert.rejects(status((await board(other)).user.id),{status:404})
  await assert.rejects(call(fresh,'PATCH','/members/'+actorId+'/status',{actorId:id,disabled:true}),{status:403})
  await status(id)
  const blocked=await board(admin,created.revision)
  assert.equal(blocked.members.find(m=>m.id===id)?.disabled,true)
  assert.equal(blocked.tasks[0].assignee,id)
  await assert.rejects(create(),{status:400})
  await assert.rejects(sign('member',newPassword),{status:401})
  await assert.rejects(pets(db,'GET','/',{},fresh),{status:401})
  await status(id,false)
  await assert.rejects(board(fresh),{status:401})
  const restored=await sign('member',newPassword)
  assert.equal((await board(restored)).tasks.length,1)
  await call(admin,'PATCH','/members/'+id,{canEdit:false})
  await assert.rejects(call(restored,'POST','/tasks',{title:'未授权',requestId:randomUUID()}),{status:403})
  await db.transaction(async sql=>{
    await issueInvite(sql,team,false)
    await sql.query("INSERT INTO invitations(digest,team_id,can_edit,expires_at) VALUES('expired',$1,false,now())",[team])
    await sql.query("INSERT INTO sessions(digest,account_id,expires_at) VALUES('expired',$1,now())",[id])
    await cleanupExpired(sql)
    assert.equal((await sql.query('SELECT * FROM invitations')).rows.length,1)
    assert.equal((await sql.query("SELECT * FROM sessions WHERE digest='expired'")).rows.length,0)
  })
  await board(restored)
})
