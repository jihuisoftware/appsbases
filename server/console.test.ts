import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {session} from './auth.ts'
import {api} from './api.ts'
import {database} from './db.ts'
import type {AdminData,SearchResponse} from '../shared/console.ts'

test('管理操作、邀请撤回、会话和访问趋势按团队隔离，搜索只返回当前账号可见的内容',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const group=randomUUID(),outside=randomUUID()
  async function setup(team:string,admin:boolean){
    const id=randomUUID()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO teams(id,name,editorial) VALUES($1,'样例',$2) ON CONFLICT DO NOTHING",[team,team===group])
      await sql.query(`INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin,can_edit)
        VALUES($1,$2,$3,'样例','ignored',$4,$4)`,[id,team,id,admin])
      return 'appsbases_session='+await session(sql,id)
    })
    return {id,cookie}
  }
  const lead=await setup(group,true),member=await setup(group,false),other=await setup(outside,true)
  const request=async(actor:typeof lead,path:string,body:object,method='POST')=>
    (await api(db,method,path,{actorId:actor.id,...body},actor.cookie)).data
  const read=async(actor=lead)=>await request(actor,'/admin',{},'GET') as AdminData
  const search=async(cookie='',query='样例')=>(await api(db,'POST','/search',{query},cookie)).data as SearchResponse
  await assert.rejects(read(member),{status:403})
  await assert.rejects(api(db,'GET','/admin',{},''),{status:401})
  await assert.rejects(request(lead,'/open',{area:'bogus'}),{status:400})
  await Promise.all([1,2].map(()=>request(member,'/open',{area:'portal'})))
  await request(lead,'/tasks',{requestId:randomUUID(),title:'样例团队任务'})
  const {invite}=await request(lead,'/invitations',{canEdit:false}) as {invite:string}
  const initial=await read()
  assert.equal(initial.stats.tasks,1)
  assert.equal(initial.members.length,2)
  assert.equal(initial.traffic[0].opens,2)
  assert.equal(initial.days.length,30)
  assert.equal(initial.days.at(-1)?.changes,1)
  assert.equal(initial.invites.length,1)
  assert.ok(!JSON.stringify(initial).includes(invite))
  const external=await read(other)
  assert.deepEqual(external.traffic,[])
  assert.equal(external.members.length,1)
  assert.equal(external.events.length,0)
  assert.equal(external.stats.tasks,0)
  const revoke={id:initial.invites[0].id}
  await assert.rejects(request(other,'/admin/revoke',revoke),{status:409})
  await request(lead,'/admin/revoke',revoke)
  await assert.rejects(api(db,'POST','/register',{invite,name:'新成员',login:'tester',password:randomUUID()},''),{status:400})
  assert.equal((await read()).invites.length,0)
  const path='/members/'+member.id
  await assert.rejects(request(lead,path,{actorId:other.id,canEdit:true},'PATCH'),{status:409})
  await request(lead,path,{version:1,canEdit:true},'PATCH')
  await assert.rejects(request(lead,path,{version:1,canEdit:false},'PATCH'),{status:409})
  await request(lead,path+'/editorial',{version:2,role:'editor'},'PATCH')
  await db.transaction(async sql=>{
    await sql.query("INSERT INTO pets(id,owner,name,species) VALUES(gen_random_uuid(),$1,'样例宠物','猫')",[member.id])
    await sql.query("INSERT INTO hosted_topics(id,owner,title) VALUES(gen_random_uuid(),$1,'样例对话')",[member.id])
    await sql.query(`INSERT INTO media_items(id,team_id,asset_id,title,source,duration,captions,viewer,published)
      VALUES(gen_random_uuid(),$1,gen_random_uuid(),'样例视频','fixture',5,false,$2,true)`,[group,member.id])
    await sql.query(`INSERT INTO personal_sites(owner,handle,draft,live,published)
      VALUES($1,'tester','{"name":"样例草稿"}','{"name":"样例站点","articles":[{"title":"样例文章","id":"abc"}]}',1)`,[member.id])
  })
  const kinds=async(cookie:string)=>(await search(cookie)).results.map(r=>r.kind).sort()
  assert.deepEqual(await kinds(''),['站点','文章'].sort())
  assert.deepEqual(await kinds(other.cookie),await kinds(''))
  assert.deepEqual(await kinds(lead.cookie),['站点','文章','团队任务'].sort())
  assert.deepEqual(await kinds(member.cookie),['站点','文章','团队任务','我的对话','我的宠物','授权视频'].sort())
  assert.deepEqual((await search(member.cookie,'%')).results,[])
  await assert.rejects(request(lead,'/admin/signout',{id:other.id}),{status:404})
  await assert.rejects(request(lead,'/admin/signout',{id:lead.id}),{status:403})
  await request(lead,'/admin/signout',{id:member.id,version:3})
  assert.equal((await search(member.cookie)).signedIn,false)
  assert.deepEqual(await kinds(member.cookie),await kinds(''))
  await request(lead,path+'/status',{version:3,disabled:true},'PATCH')
  assert.deepEqual(await kinds(''),[])
  assert.equal((await read()).events.length,6)
})
