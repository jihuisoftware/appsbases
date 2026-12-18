import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {api} from './api.ts'
import {database} from './db.ts'
import {session} from './auth.ts'
import {inspectTasks, readTransferFile, transferFormat} from '../shared/task-transfer.ts'

const example = {id:'legacy-01', title:'校对周报', due:'2024-02-29', owner:'旧负责人', stage:'已完成'}
const source = 'https://team.example'

test('旧任务文件校验、重复编号和异常行预览',()=>{
  const data = {format:transferFormat, version:1, source, tasks:[example]}
  assert.deepEqual(readTransferFile(JSON.stringify(data)),{source,tasks:[example]})
  for (const change of [{source:'https://user:secret@team.example'},{version:2},{tasks:null}]) {
    assert.throws(()=>readTransferFile(JSON.stringify({...data,...change})))
  }
  assert.throws(()=>readTransferFile('{'))
  const rows = inspectTasks([example,{...example},null,{...example,id:'2',due:'2026-02-29'},{...example,id:'3',stage:'旧状态'},{...example,id:'4',due:''}])
  assert.deepEqual(rows.map(row=>row.issue),['来源中有重复任务编号','来源中有重复任务编号','记录格式无效','截止日期无效','未知任务状态',''])
})

test('逐项确认导入、并发去重、原负责人、团队隔离与即时撤权',async t=>{
  const db = await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  async function createAccount(teamId:string,name:string) {
    const id = randomUUID()
    const cookie = await db.transaction(async sql=>{
      await sql.query('INSERT INTO teams(id,name) VALUES($1,$2) ON CONFLICT DO NOTHING',[teamId,name])
      await sql.query('INSERT INTO accounts(id,team_id,login,display_name,password_hash,can_edit) VALUES($1,$2,$3,$3,$4,true)',[id,teamId,name,'fixture'])
      return 'appsbases_session='+await session(sql,id)
    })
    return {teamId,id,cookie}
  }
  const first = await createAccount(randomUUID(),'甲')
  const colleague = await createAccount(first.teamId,'乙')
  const other = await createAccount(randomUUID(),'丙')
  const post = (actor:typeof first, overrides:object={})=>api(db,'POST','/imports',{
    teamId:actor.teamId,actorId:actor.id,source,task:example,assignee:'',...overrides
  },actor.cookie)
  await assert.rejects(post(first,{teamId:other.teamId}),{status:409})
  await assert.rejects(post(first,{actorId:colleague.id}),{status:409})
  await assert.rejects(post(first,{assignee:other.id}),{status:400})
  await assert.rejects(post(first,{task:{...example,due:'2026-02-31'}}),{status:400})
  const rev=async()=>(await api(db,'GET','/board',{},first.cookie)).data as {revision:string}
  const before=await rev()
  const concurrent = await Promise.all([post(first,{assignee:colleague.id}),post(colleague,{assignee:colleague.id})])
  assert.deepEqual(concurrent.map(r=>(r.data as {imported:boolean}).imported).sort(),[false,true])
  const imported=await rev()
  assert.notEqual(before.revision,imported.revision)
  assert.deepEqual((await post(colleague,{task:{...example,title:'覆盖旧版本'}})).data,{imported:false})
  assert.equal((await rev()).revision,imported.revision)
  const board = async(actor:typeof first) => (await api(db,'GET','/board',{},actor.cookie)).data as {
    tasks:{id:string,version:number,title:string,owner:string,original_owner:string,stage:string,due:string}[]
  }
  const [saved] = (await board(first)).tasks
  assert.deepEqual([saved.version,saved.title,saved.owner,saved.original_owner,saved.stage,saved.due],[1,example.title,'乙',example.owner,example.stage,example.due])
  assert.equal((await board(first)).tasks.length,1)
  const history = (await api(db,'GET','/tasks/'+saved.id+'/history',{},first.cookie)).data as {action:string}[]
  assert.deepEqual(history.map(h=>h.action),['import'])
  assert.equal((await board(other)).tasks.length,0)
  assert.deepEqual((await post(other)).data,{imported:true})
  assert.equal((await board(other)).tasks[0].owner,'')
  await db.transaction(sql=>sql.query('UPDATE accounts SET can_edit=false WHERE id=$1',[colleague.id]))
  await assert.rejects(post(colleague),{status:403})
  await assert.rejects(post(first,{task:{...example,id:'new'},assignee:colleague.id}),{status:400})
  assert.equal((await board(first)).tasks.length,1)
})

