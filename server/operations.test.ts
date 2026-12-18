import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {database} from './db.ts'
import {api,TaskConflict} from './api.ts'
import {issueInvite} from './auth.ts'
import {summarize,teamReport,type TaskHistory,type TeamReport} from '../shared/operations.ts'

test('邀请、团队交接、并发、隔离及即时撤权', async t => {
  const db = await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(() => db.close())
  async function seedTeam(name:string) {
    const id=randomUUID()
    return db.transaction(async sql => {
      await sql.query('INSERT INTO teams(id,name) VALUES($1,$2)',[id,name])
      return issueInvite(sql,id,true,true)
    })
  }
  const password='fixture-password-1'
  async function join(login:string, invite:string) {
    const result=await api(db,'POST','/register',{login,name:login,password,invite},'')
    return 'appsbases_session='+result.cookie
  }
  const admin=await join('alpha',await seedTeam('A'))
  const outsider=await join('beta',await seedTeam('B'))
  const call=(cookie:string,method:string,path:string,data:Record<string,unknown>={})=>api(db,method,path,data,cookie)
  const invite=(await call(admin,'POST','/invitations',{canEdit:false})).data as {invite:string}
  const reader=await join('reader',invite.invite)
  const readerId=((await call(reader,'GET','/board')).data as {user:{id:string}}).user.id
  const outsiderId=((await call(outsider,'GET','/board')).data as {user:{id:string}}).user.id
  const reject=(promise:Promise<unknown>,status:number)=>assert.rejects(promise,{status})
  await reject(join('reuse',invite.invite),400)
  await reject(call(reader,'POST','/invitations',{canEdit:true}),403)
  const create={requestId:randomUUID(),title:'核对发布说明',due:'2026-12-01'}
  await reject(call(reader,'POST','/tasks',create),403)
  await reject(call(admin,'POST','/tasks',{...create,assignee:readerId}),400)
  const first=await call(admin,'POST','/tasks',create)
  assert.deepEqual((await call(admin,'POST','/tasks',create)).data,first.data)
  await reject(call(admin,'POST','/tasks',{...create,title:'另一项'}),409)
  const id=(first.data as {id:string}).id
  const path='/tasks/'+id
  await reject(call(outsider,'GET',path+'/history'),404)
  assert.deepEqual(((await call(outsider,'GET','/board')).data as {tasks:unknown[]}).tasks,[])
  await reject(call(outsider,'POST','/tasks',{...create,requestId:randomUUID(),assignee:readerId}),400)
  await reject(call(admin,'POST','/tasks',{...create,requestId:randomUUID(),due:'2026-02-30'}),400)
  await call(admin,'PATCH','/members/'+readerId,{canEdit:true})
  const update={requestId:randomUUID(),version:1,stage:'进行中'}
  const race=await Promise.allSettled([call(reader,'PATCH',path,update),call(admin,'PATCH',path,{...update,requestId:randomUUID()})])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(race.find(r=>r.status==='rejected')?.reason.status,409)
  const last={requestId:randomUUID(),version:2,stage:'已完成'}
  await call(reader,'PATCH',path,last)
  await call(reader,'PATCH',path,last)
  const history=(await call(admin,'GET',path+'/history')).data as {version:number,stage:string,actor:string}[]
  assert.deepEqual(history.map(e=>e.version),[3,2,1])
  assert.equal(history[0].actor,'reader')
  const edit={requestId:randomUUID(),version:3,title:'核对上线附件',assignee:readerId,due:'2026-12-15',stage:'进行中'}
  await reject(call(outsider,'PATCH',path,edit),404)
  await reject(call(admin,'PATCH',path,{...edit,assignee:outsiderId}),400)
  await reject(call(admin,'PATCH',path,{...edit,actorId:readerId}),409)
  await reject(call(admin,'PATCH',path,{...edit,due:'0000-05-01'}),400)
  await reject(call(admin,'PATCH',path,{...edit,title:' '}),400)
  const attempts=await Promise.all([call(admin,'PATCH',path,edit),call(admin,'PATCH',path,edit)])
  assert.deepEqual(attempts.map(response=>response.data),[{id,version:4},{id,version:4}])
  await assert.rejects(call(reader,'PATCH',path,{version:3,due:'',requestId:randomUUID()}),
    error=>error instanceof TaskConflict && error.latest.version===4 && error.latest.assignee===readerId)
  const events=(await call(reader,'GET',path+'/history')).data as TaskHistory[]
  assert.equal(events.length,4)
  assert.equal(events[0].before?.title,create.title)
  assert.equal(events[0].before?.stage,'已完成')
  assert.deepEqual(events[0].after,{starts:'',project:'',priority:'普通',title:edit.title,stage:'进行中',owner:'reader',assignee:readerId,due:edit.due})
  assert.equal(events.at(-1)?.before,null)
  assert.equal(events.at(-1)?.after?.title,create.title)
  assert.doesNotMatch(((await call(outsider,'GET','/report')).data as TeamReport).text,/核对上线附件/)
  await call(admin,'PATCH','/members/'+readerId,{canEdit:false})
  const report=(await call(reader,'GET','/report')).data as TeamReport
  assert.match(report.text,/核对上线附件 · reader · 进行中/)
  await call(admin,'PATCH',path,{assignee:'',due:'',version:4,requestId:randomUUID()})
  await reject(call(admin,'PATCH',path,{assignee:readerId,version:5,requestId:randomUUID()}),400)
  await reject(call(admin,'PATCH',path,{due:'',version:5,requestId:randomUUID()}),400)
  const cleared=(await call(reader,'GET',path+'/history')).data as TaskHistory[]
  assert.equal(cleared[0].after?.assignee,'')
  assert.equal(cleared[0].after?.due,'')
  assert.equal(cleared[0].before?.owner,'reader')
  await reject(call(reader,'PATCH',path,{...last,requestId:randomUUID(),version:3,stage:'待处理'}),403)
  assert.equal(((await call(reader,'GET','/board')).data as {tasks:unknown[]}).tasks.length,1)
  const login=await call('','POST','/login',{login:'READER',password})
  assert.ok(login.cookie)
  await call(reader,'POST','/logout')
  await reject(call(reader,'GET','/board'),401)
})

test('简报以上海午夜为界，未完成清单保留待指派任务且排除已完成项',()=>{
  const tasks=[
    {id:'1',title:'今夜交接',owner:'小林',due:'2026-12-01',stage:'进行中' as const},
    {id:'2',title:'已核对',owner:'小李',due:'2026-11-30',stage:'已完成' as const},
    {id:'3',title:'等待分工',owner:'',due:'',stage:'待处理' as const}
  ]
  const before=teamReport(tasks,'值班组',new Date('2026-12-01T15:59:59Z'))
  const after=teamReport(tasks,'值班组',new Date('2026-12-01T16:00:00Z'))
  assert.equal(before.date,'2026-12-01');assert.match(before.text,/逾期 0 项/)
  assert.equal(after.date,'2026-12-02');assert.match(after.text,/逾期 1 项/)
  assert.match(after.unfinished,/等待分工 · 待指派 · 待处理 · 未设截止日/)
  assert.doesNotMatch(after.unfinished,/已核对/)
})

test('示例任务和实际看板共用日期与简报规则',()=>{
  const tasks=[
    {id:'a',title:'a',owner:'A',due:'2026-12-01',stage:'进行中' as const},
    {id:'b',title:'b',owner:'B',due:'2026-12-02',stage:'进行中' as const},
    {id:'c',title:'c',owner:'',due:'',stage:'待处理' as const}
  ]
  const before=summarize(tasks,'2026-12-02')
  assert.deepEqual(before.counts,[1,2,0])
  assert.equal(before.overdueCount,1)
  const after=summarize([{...tasks[0],stage:'已完成'},...tasks.slice(1)],'2026-12-02')
  assert.deepEqual(after.counts,[1,1,1])
  assert.equal(after.overdueCount,0)
})
