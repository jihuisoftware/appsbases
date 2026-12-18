import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {database} from './db.ts'
import {session} from './auth.ts'
import {sites} from './sites.ts'
import {petLife} from './pet-life.ts'
import {pets} from './pets.ts'
import type {CareDesk,PetPage} from '../shared/products.ts'

test('个人站点版本审批及留言、照护授权和动态撤回均按身份隔离',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const team=uuid()
  async function create(group:string,publish=false){
    const id=uuid()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO teams(id,name) VALUES($1,'团队') ON CONFLICT DO NOTHING",[group])
      await sql.query(`INSERT INTO accounts(id,team_id,display_name,login,password_hash,editorial_role)
        VALUES($1,$2,'账号',$3,'fixture',$4)`,[id,group,id,publish?'publisher':'none'])
      return 'appsbases_session='+await session(sql,id)
    })
    return {
      id,cookie,
      site:(action:string,body:object={},method='POST')=>sites(db,method,'/sites/'+action,{actorId:id,...body},cookie),
      life:(path:string,body:object={},method='POST')=>petLife(db,method,path,{actorId:id,...body},cookie)
    }
  }
  const author=await create(team),publisher=await create(team,true),other=await create(uuid(),true)
  const handle='hello'
  const draft={name:'作者',bio:'介绍',links:['https://example.com'],theme:'薄荷',articles:[{title:'随笔',category:'旅行',tags:'分享',body:'正文',id:uuid()}],photos:[],avatar:'',banner:''}
  const save={handle,draft,version:0}
  const view=()=>sites(db,'GET','/sites/'+handle,{},'')
  await author.site('save',save)
  await assert.rejects(other.site('save',save),{status:409})
  await assert.rejects(view(),{status:404})
  const approval={owner:author.id,version:1,published:null}
  await assert.rejects(author.site('publish',approval),{status:403})
  await assert.rejects(other.site('publish',approval),{status:404})
  await publisher.site('publish',approval)
  await author.site('save',{...save,version:1,draft:{...draft,bio:'秘密草稿'}})
  assert.doesNotMatch(JSON.stringify(await view()),/秘密草稿/)
  await assert.rejects(publisher.site('publish',approval),{status:409})
  const mid=uuid()
  await other.site('message',{id:mid,content:'待审核',handle,version:1})
  assert.doesNotMatch(JSON.stringify(await view()),/待审核/)
  await assert.rejects(other.site('moderate',{id:mid,approved:true}),{status:404})
  await author.site('moderate',{id:mid,approved:true})
  assert.match(JSON.stringify(await view()),/待审核/)
  await publisher.site('withdraw',{owner:author.id,version:2,published:1})
  await assert.rejects(view(),{status:404})
  const pet=uuid(),care='/care/'+pet
  await pets(db,'POST','/',{id:pet,ownerId:author.id,name:'私人宠物名',species:'猫'},author.cookie)
  await assert.rejects(publisher.life(care,{},'GET'),{status:404})
  await assert.rejects(author.life(care,{action:'family',member:other.id,granted:true,version:1}),{status:400})
  await author.life(care,{action:'family',member:publisher.id,granted:true,version:1})
  const entry={id:uuid(),action:'add',day:'2026-01-01',kind:'消费',amount:2050,note:'私人账本'}
  await publisher.life(care,entry)
  await assert.rejects(publisher.life(care,entry),{status:409})
  const details=await publisher.life(care,{},'GET') as CareDesk
  assert.equal(details.items[0].amount,2050)
  assert.deepEqual(details.album,[])
  await assert.rejects(pets(db,'GET','/'+pet+'/entries',{},publisher.cookie),{status:404})
  await author.life(care,{action:'family',member:publisher.id,granted:false,version:2})
  await assert.rejects(publisher.life(care,{},'GET'),{status:404})
  const page={action:'page',nickname:'公开昵称',intro:'大家好',visible:true}
  await author.life(care,{...page,version:3})
  const publicFeed=async()=>await petLife(db,'GET','/square',{},'') as {pages:PetPage[]}
  const pageId=(await publicFeed()).pages[0].id
  const post={action:'post',page:pageId,id:uuid(),content:'一条动态'}
  await assert.rejects(other.life('/square',post),{status:403})
  await author.life('/square',post)
  const like={action:'like',page:pageId,post:post.id,active:true}
  await other.life('/square',like)
  await other.life('/square',like)
  const feed=await publicFeed()
  assert.equal(feed.pages[0].posts[0].likes,1)
  assert.doesNotMatch(JSON.stringify(feed),/私人宠物名|私人账本/)
  await author.life(care,{...page,version:4,visible:false})
  assert.equal((await publicFeed()).pages.length,0)
  await assert.rejects(other.life('/square',like),{status:404})
})
