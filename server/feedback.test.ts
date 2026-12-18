import {randomUUID} from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from './auth.ts'
import {database} from './db.ts'
import {feedback} from './feedback.ts'

test('匿名反馈按入口和团队隔离，重试不重复写入，限额、暂停和处理状态生效',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  async function createTeam(editorial:boolean){
    const id=randomUUID(),team=randomUUID()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO teams(id,name,editorial) VALUES($1,'测试团队',$2)",[team,editorial])
      await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin) VALUES($1,$2,$3,'管理员','fixture',true)",[id,team,id])
      return 'appsbases_session='+await session(sql,id)
    })
    return {cookie,id,team}
  }
  const admin=await createTeam(true),other=await createTeam(true),external=await createTeam(false)
  function update(who:typeof admin,path:string,data:object){
    return feedback(db,'PATCH',path,{...data,actorId:who.id},who.cookie,new URLSearchParams(),'local')
  }
  function inbox(who:typeof admin,query=''){
    return feedback(db,'GET','/inbox',{},who.cookie,new URLSearchParams(query),'local') as Promise<{items:{id:string}[],next:string|null}>
  }
  const enable={channel:null,enabled:true}
  await assert.rejects(update(external,'/channel',enable),{status:403})
  await assert.rejects(inbox(external),{status:403})
  const {channel}=await update(admin,'/channel',enable) as {channel:string}
  await assert.rejects(update(other,'/channel',enable),{status:409})
  const item={channel,product:'pet-street',message:'测试样本 🐕',requestId:randomUUID()}
  const send=(data:typeof item,source='local')=>feedback(db,'POST','/',data,'',new URLSearchParams(),source) as Promise<{id:string}>
  const receipts=await Promise.all(Array.from({length:7},()=>send(item)))
  assert.equal(new Set(receipts.map(r=>r.id)).size,1)
  assert.deepEqual(Object.keys(receipts[0]),['id'])
  await assert.rejects(send({...item,message:'改变内容'}),{status:409})
  await assert.rejects(send({...item,message:' '}),{status:400})
  await assert.rejects(send({...item,product:'unknown'}),{status:400})
  const extra=await Promise.allSettled(Array.from({length:6},()=>send({...item,requestId:randomUUID()})))
  assert.deepEqual(extra.filter(r=>r.status==='rejected').map(r=>r.reason.status),[429,429])
  assert.equal((await inbox(admin)).items.length,5)
  assert.equal((await send(item)).id,receipts[0].id)
  const path='/inbox/'+receipts[0].id
  assert.equal((await inbox(other)).items.length,0)
  await assert.rejects(update(other,path,{resolved:true}),{status:404})
  await update(admin,path,{resolved:true})
  assert.equal((await inbox(admin,'state=resolved')).items[0].id,receipts[0].id)
  await update(admin,path,{resolved:false})
  for(let i=0;i<17;i++)await send({...item,requestId:randomUUID()},'visitor-'+i)
  const first=await inbox(admin)
  assert.equal(first.items.length,20)
  assert.ok(first.next)
  const second=await inbox(admin,'after='+first.next)
  assert.equal(second.next,null)
  assert.equal(new Set([...first.items,...second.items].map(row=>row.id)).size,22)
  await update(admin,'/channel',{enabled:false,channel})
  await update(other,'/channel',enable)
  await assert.rejects(send({...item,requestId:randomUUID()}),{status:409})
  assert.equal((await inbox(other)).items.length,0)
  assert.equal((await inbox(admin)).items.length,20)
})
