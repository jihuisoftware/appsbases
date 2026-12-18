import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {database} from './db.ts'
import {api} from './api.ts'
import {issueInvite} from './auth.ts'
import {publications} from './publications.ts'

test('草稿隔离、指定版本发布、撤回及原图访问',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const team=randomUUID()
  const bootstrap=await db.transaction(async sql=>{
    await sql.query("INSERT INTO teams(id,name,editorial) VALUES($1,'编辑团队',true)",[team])
    return issueInvite(sql,team,true,true)
  })
  async function join(name:string,invite:string) {
    const r=await api(db,'POST','/register',{name,login:name,password:'fixture-password-2',invite},'')
    return 'appsbases_session='+r.cookie
  }
  const admin=await join('admin',bootstrap)
  async function member(name:string,role:string) {
    const invite=(await api(db,'POST','/invitations',{canEdit:false},admin)).data as {invite:string}
    const cookie=await join(name,invite.invite)
    const board=(await api(db,'GET','/board',{},cookie)).data as {user:{id:string}}
    await api(db,'PATCH','/members/'+board.user.id+'/editorial',{role},admin)
    return {id:board.user.id,cookie}
  }
  const editor=await member('editor','editor')
  const publisher=await member('publisher','publisher')
  const pub=(method:string,path:string,data:Record<string,unknown>={},cookie='')=>publications(db,method,path,data,cookie)
  const reject=(p:Promise<unknown>,status:number)=>assert.rejects(p,{status})
  const id=randomUUID()
  const doc={id,title:'第一版',summary:'摘要',body:'正文',cover:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAioAAAAASUVORK5CYII='}
  const work='/'+id
  await reject(pub('POST','/drafts',{...doc,actorId:publisher.id},editor.cookie),409)
  for(const experience of ['javascript:void(0)','//example.test','https://user:pass@example.test/','/apps/unknown/']){
    await reject(pub('POST','/drafts',{...doc,experience},editor.cookie),400)
  }
  await reject(pub('POST','/drafts',{...doc,category:'超'.repeat(41)},editor.cookie),400)
  await pub('POST','/drafts',{...doc,category:'生活',experience:'/apps/pet-street/',cover_alt:'一张样例图片',cover_credit:'试点作者'},editor.cookie)
  await reject(pub('GET',work),404)
  await reject(pub('GET',work+'/cover/1'),404)
  await reject(pub('GET','/desk'),401)
  const publish={version:1,expectedPublished:null}
  await reject(pub('POST',work+'/publish',publish,editor.cookie),403)
  await reject(pub('POST',work+'/publish',publish,admin),403)
  await pub('PATCH',work+'/draft',{...doc,title:'第二版草稿',version:1},editor.cookie)
  const revisions=(await pub('GET',work+'/revisions',{},editor.cookie)).data as {category:string,experience:string,cover_alt:string,cover_credit:string}[]
  assert.equal(revisions[0].category,'生活')
  assert.equal(revisions[0].experience,'/apps/pet-street/')
  assert.equal(revisions[0].cover_alt,'一张样例图片')
  assert.equal(revisions[0].cover_credit,'试点作者')
  await pub('POST',work+'/publish',publish,publisher.cookie)
  assert.equal(((await pub('GET',work)).data as {title:string}).title,'第一版')
  assert.equal(((await pub('GET','/')).data as {summary:string}[])[0].summary,'摘要')
  const secondId=randomUUID()
  await pub('POST','/drafts',{...doc,id:secondId,title:'另一件作品'},editor.cookie)
  await pub('POST','/'+secondId+'/publish',publish,publisher.cookie)
  const previewList=(limit:string)=>publications(db,'GET','/',{},'',limit)
  const full=(await pub('GET','/')).data as {id:string}[]
  assert.equal(full.length,2)
  assert.deepEqual((await previewList('1')).data,full.slice(0,1))
  await reject(previewList('0'),400);await reject(previewList('51'),400)
  await pub('POST','/'+secondId+'/withdraw',{expectedPublished:1},publisher.cookie)
  assert.deepEqual(((await previewList('3')).data as {id:string}[]).map(row=>row.id),[id])
  assert.equal((await pub('GET',work+'/cover/1')).binary?.type,'image/png')
  await reject(pub('GET',work+'/cover/2'),404)
  await reject(pub('POST',work+'/withdraw',{expectedPublished:1},editor.cookie),403)
  await reject(pub('POST',work+'/withdraw',{expectedPublished:null},publisher.cookie),409)
  await pub('POST',work+'/withdraw',{expectedPublished:1},publisher.cookie)
  assert.deepEqual((await pub('GET','/')).data,[])
  await reject(pub('GET',work),404)
  await reject(pub('GET',work+'/cover/1'),404)
  await pub('POST',work+'/publish',{expectedPublished:null,version:1},publisher.cookie)
  await reject(pub('GET',work+'/events'),401)
  await reject(pub('GET',work+'/events',{},admin),403)
  const unrelated=await member('another-editor','editor')
  await reject(pub('GET',work+'/events',{},unrelated.cookie),404)
  const log=(await pub('GET',work+'/events',{},editor.cookie)).data as {action:string,version:number,actor:string}[]
  assert.deepEqual(log.map(row=>[row.action,row.version,row.actor]),[
    ['publish',1,'publisher'],['withdraw',1,'publisher'],['publish',1,'publisher']
  ])
  const firstProfile=randomUUID()
  const secondProfile=randomUUID()
  const createProfile=(id:string,title:string,cookie:string)=>pub('POST','/drafts',{kind:'profile',id,title,body:'个人介绍'},cookie)
  assert.equal((await pub('GET','/profile')).data,null)
  await createProfile(firstProfile,'本机姓名',editor.cookie)
  await reject(createProfile(randomUUID(),'重复导入',editor.cookie),409)
  assert.equal((await pub('GET','/profile')).data,null)
  await reject(pub('GET','/'+firstProfile),404)
  await reject(pub('GET','/'+firstProfile+'/revisions',{},admin),403)
  await reject(pub('POST','/'+firstProfile+'/publish',{...publish,expectedProfile:null},editor.cookie),403)
  const editProfile=(title:string,version:number)=>pub('PATCH','/'+firstProfile+'/draft',{title,body:'个人介绍',version},editor.cookie)
  assert.deepEqual((await editProfile('本机姓名',1)).data,{id:firstProfile,version:1})
  await editProfile('下一版姓名',1)
  await reject(editProfile('过期修改',1),409)
  await createProfile(secondProfile,'另一位作者',publisher.cookie)
  const makePublic=(id:string,version:number,expectedPublished:number|null,expectedProfile:string|null)=>
    pub('POST','/'+id+'/publish',{version,expectedPublished,expectedProfile},publisher.cookie)
  const attempts=await Promise.allSettled([makePublic(firstProfile,1,null,null),makePublic(secondProfile,1,null,null)])
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(attempts.find(r=>r.status==='rejected')?.reason.status,409)
  const winner=(await pub('GET','/profile')).data as {id:string,version:number}
  const nextId=winner.id===firstProfile?secondProfile:firstProfile
  await makePublic(nextId,1,null,winner.id+'/1')
  assert.equal(((await pub('GET','/profile')).data as {id:string}).id,nextId)
  await reject(pub('GET','/'+nextId),404)
  assert.deepEqual(((await pub('GET','/')).data as {id:string}[]).map(row=>row.id),[id])
  await pub('POST','/'+nextId+'/withdraw',{expectedPublished:1},publisher.cookie)
  assert.equal((await pub('GET','/profile')).data,null)
  await makePublic(firstProfile,1,null,null)
  assert.deepEqual((await pub('GET','/profile')).data,{id:firstProfile,version:1,name:'本机姓名',bio:'个人介绍'})
  const events=await db.transaction(sql=>sql.query('SELECT action FROM publication_events WHERE work_id=$1 ORDER BY id',[winner.id]))
  assert.ok(events.rows.some(event=>event.action==='withdraw'))
  await api(db,'PATCH','/members/'+publisher.id+'/editorial',{role:'none'},admin)
  await reject(makePublic(firstProfile,2,1,firstProfile+'/1'),403)
  await reject(pub('POST',work+'/withdraw',{expectedPublished:1},publisher.cookie),403)
})
