import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {database} from '../server/db.ts'
import {api} from '../server/api.ts'
import {digest,session} from '../server/auth.ts'

const db=await database()
const team=randomUUID(),actor=randomUUID()
let queries=0,details=0
const counted={transaction:work=>db.transaction(sql=>work({
  query:(text,params)=>{
    queries++
    if(/FROM tasks/i.test(text))details++
    return sql.query(text,params)
  }
}))}
try{
  const cookie=await db.transaction(async sql=>{
    await sql.query("INSERT INTO teams(id,name) VALUES($1,'模拟团队')",[team])
    await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash) VALUES($1,$2,'demo','成员','mock')",[actor,team])
    return 'appsbases_session='+await session(sql,actor)
  })
  const read=async after=>(await api(counted,'GET','/board',{},cookie,after)).data
  async function measure(run){
    const times=[]
    for(let i=0;i<23;i++){
      queries=details=0
      const start=performance.now()
      const data=await run()
      const elapsed=performance.now()-start
      assert.deepEqual(data,{unchanged:true})
      if(i>=3)times.push(elapsed)
    }
    times.sort((a,b)=>a-b)
    return {median:(times[9]+times[10])/2,p95:times[18],queries,details}
  }
  let previous=0
  for(const count of [100,1000,5000]){
    await db.transaction(sql=>sql.query(`INSERT INTO tasks(id,team_id,title,stage)
      SELECT gen_random_uuid(),$1,'模拟任务 '||i,'待处理' FROM generate_series(1,$2::int) i`,[team,count-previous]))
    previous=count
    const full=await read()
    assert.equal(full.tasks.length,count)
    const baseline=digest(JSON.stringify(full))
    // Reproduce the former full-read + serialization strategy on the same database.
    const old=await measure(async()=>({unchanged:baseline===digest(JSON.stringify(await read()))}))
    const fast=await measure(()=>read(full.revision))
    assert.equal(fast.details,0)
    console.log(JSON.stringify({count,old,fast,fullBytes:Buffer.byteLength(JSON.stringify(full)),
      unchangedBytes:Buffer.byteLength(JSON.stringify(await read(full.revision))),
      savedPercent:Math.round((1-fast.median/old.median)*100)}))
  }
}finally{await db.close()}
