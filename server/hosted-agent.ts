import {compatibleChat,providers,publicModel,type Provider} from './models.ts'
import {enrich,library} from './resources.ts'
import type {Selection} from '../shared/work.ts'
import {currentAccount,digest,Failure,requireValue} from './auth.ts'
import type {Database,Sql} from './db.ts'
import {readChatResponse,type ChatMessage} from '../shared/ollama-stream.ts'
import type {HostedRun,HostedStatus,HostedTopic} from '../shared/hosted-agent.ts'
import {parseContext,recentRounds,type ContextRound} from '../shared/hosted-context.ts'

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const day="(now() AT TIME ZONE 'UTC')::date"
const fields='id,topic,ordinal,question_id,prompt,model,answer,status,revision,input_tokens,output_tokens,created_at,first_text_at,finished_at,failure_kind,sources'
const lease="now()+interval '30 seconds'"
const topicsPerPage=30
const runsPerPage=12
type Body=Record<string,unknown>
type Config={providers?:Provider[],model:string,daily:number,parallel:number,maxOutput:number,think?:boolean}
type Work={id:string,model:string,provider:Provider,messages:(ChatMessage|{role:'system',content:string})[]}
type Generator=(work:Work,config:Config,signal:AbortSignal,append:(s:string)=>void,usage:(i:number|null,o:number|null)=>void)=>Promise<'complete'|'limited'>

function positive(value:string|undefined,fallback:number,cap:number) {
  if(!value)return fallback
  const number=Number(value)
  if(!Number.isInteger(number)||number<1||number>cap)throw Error('托管模型额度配置超出范围')
  return number
}
export function hostedConfig(env:NodeJS.ProcessEnv):Config {
  const think=env.APPSBASES_HOSTED_THINK
  if(think!==undefined && think!=='true' && think!=='false')throw Error('APPSBASES_HOSTED_THINK 需要 true 或 false')
  const choices=providers(env)
  return {providers:choices,model:choices[0]?.model||'',think:think===undefined?undefined:think==='true',daily:positive(env.APPSBASES_HOSTED_DAILY,20,100000),
    parallel:positive(env.APPSBASES_HOSTED_PARALLEL,1,64),maxOutput:positive(env.APPSBASES_HOSTED_OUTPUT,1024,8192)}
}
const generate:Generator=async(work,config,signal,append,usage)=>{
  if(work.provider.external)return compatibleChat(work.provider,work.messages,config.maxOutput,signal,append,usage)
  const response=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',signal,redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model:work.model,messages:work.messages,stream:true,think:config.think,options:{num_predict:config.maxOutput}})})
  return readChatResponse(response,append,undefined,usage)
}
async function recover(sql:Sql) {
  await sql.query("UPDATE hosted_runs SET status='interrupted',revision=revision+1,finished_at=now() WHERE status='running' AND lease_until<=now()")
}
async function context(sql:Sql,topic:string,question:string,prompt:string,seed:ContextRound[]) {
  const {rows}=await sql.query<{prompt:string,answer:string}>(`SELECT prompt,answer FROM (
    SELECT DISTINCT ON(question_id) question_id,ordinal,prompt,answer FROM hosted_runs
    WHERE topic=$1 AND question_id<>$2 AND status IN ('complete','limited') AND answer<>'' ORDER BY question_id,ordinal DESC
    ) replies ORDER BY ordinal DESC LIMIT 12`,[topic,question])
  const messages:ChatMessage[]=[]
  for(const row of recentRounds([...seed,...rows.reverse()],24000-prompt.length)){
    messages.push({role:'user',content:row.prompt},{role:'assistant',content:row.answer})
  }
  messages.push({role:'user',content:prompt})
  return messages
}

export function hostedService(db:Database,config:Config,invoke:Generator=generate) {
  const choices=config.providers??providers({APPSBASES_HOSTED_MODEL:config.model})
  const workers=new Map<string,{abort:AbortController,finished:Promise<void>}>()
  async function execute(work:Work,abort:AbortController) {
    let answer='',input:number|null=null,output:number|null=null
    let firstText:string|null=null,failure:string|null=null
    const timeout=AbortSignal.timeout(300000)
    let flushing=false
    let status:HostedStatus='failed'
    const tick=setInterval(async()=>{
      if(flushing || abort.signal.aborted)return
      flushing=true
      try {
        const result=await db.transaction(sql=>sql.query(`UPDATE hosted_runs SET revision=revision+CASE WHEN answer<>$2 THEN 1 ELSE 0 END,
          answer=$2,first_text_at=$3,lease_until=${lease} WHERE id=$1 AND status='running' AND lease_until>now() RETURNING id`,[work.id,answer,firstText]))
        if(!result.rows.length)abort.abort()
      } catch {abort.abort()} finally {flushing=false}
    },750)
    try {
      status=await invoke(work,config,AbortSignal.any([abort.signal,timeout]),s=>{
        if(answer.length+s.length>262144)throw Error('回复过长')
        firstText??=new Date().toISOString()
        answer+=s
      },(i,o)=>{input=i;output=o})
    } catch {
      status=abort.signal.aborted?'interrupted':'failed'
      failure=timeout.aborted?'timeout':abort.signal.aborted?'worker_stopped':'model_error'
    }
    finally {clearInterval(tick)}
    await db.transaction(sql=>sql.query(`UPDATE hosted_runs SET answer=$2,status=$3,revision=revision+1,finished_at=now(),input_tokens=$4,output_tokens=$5,
      first_text_at=$6,failure_kind=$7 WHERE id=$1 AND status='running' AND lease_until>now()`,[work.id,answer,status,input,output,firstText,failure]))
  }

  async function handle(method:string,path:string,body:Body,cookie:string,after:string|null,before:string|null=null) {
    let work:Work|undefined
    let stopId:string|undefined
    const result=await db.transaction(async sql=>{
      const user=await currentAccount(sql,cookie,method!=='GET')
      if(method!=='GET')requireValue(body.ownerId===user.id,409,'账号已变化，请刷新托管对话')
      if(method==='POST' && path==='/hosted/preference'){
        requireValue(choices.some(m=>m.id===body.modelId),400,'请选择可用模型')
        await sql.query(`INSERT INTO model_preferences(owner,model_id) VALUES($1,$2)
          ON CONFLICT(owner) DO UPDATE SET model_id=$2`,[user.id,body.modelId])
        return {ok:true}
      }
      if(path==='/hosted/resources')return library(sql,user.id,method,body)
      await recover(sql)
      if(method==='GET' && path==='/hosted/'){
        // Keep the full database timestamp in the cursor, even if the anchor is later moved or deleted.
        let boundary=''
        const params=[user.id]
        if(after!==null){
          const [stamp,id,...rest]=after.split('|')
          requireValue(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(stamp) && uuid.test(id??'') && !rest.length,400,'无效的主题分页位置')
          const time=new Date(stamp)
          requireValue(stamp.slice(0,4)!=='0000' && Number.isFinite(time.getTime()) && time.toISOString().slice(0,23)===stamp.slice(0,23),400,'无效的分页时间')
          params.push(stamp,id)
          boundary=' AND (updated_at,id)<($2::timestamptz,$3::uuid)'
        }
        const {rows}=await sql.query<HostedTopic & {stamp:string}>(`SELECT id,title,updated_at,
          to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp FROM hosted_topics
          WHERE owner=$1${boundary} ORDER BY updated_at DESC,id DESC LIMIT ${topicsPerPage+1}`,params)
        const topics=rows.slice(0,topicsPerPage).map(({id,title,updated_at})=>({id,title,updated_at}))
        const edge=rows[topicsPerPage-1]
        const next=rows.length>topicsPerPage?edge.stamp+'|'+edge.id:null
        const usage=await sql.query<{used:number,reset:string}>(`SELECT coalesce((SELECT used FROM hosted_usage WHERE owner=$1 AND day=${day}),0) AS used,
          ((${day}+1)::timestamp AT TIME ZONE 'UTC') AS reset`,[user.id])
        const preference=await sql.query<{model_id:string}>('SELECT model_id FROM model_preferences WHERE owner=$1',[user.id])
        const defaultModel=choices.find(m=>m.id===preference.rows[0]?.model_id)??choices[0]
        return {defaultModel:defaultModel?.id,models:choices.map(publicModel),user:{id:user.id,login:user.login},model:defaultModel?.model||null,limit:config.daily,used:usage.rows[0].used,resetAt:usage.rows[0].reset,topics,next}
      }
      const match=/^\/hosted\/(topics|runs)\/([a-f\d-]+)(\/runs|\/stop)?$/.exec(path)
      requireValue(match && uuid.test(match[2]),404,'接口不存在')
      const [,kind,id,action]=match
      if(kind==='runs'){
        const run=(await sql.query<HostedRun>(`SELECT ${fields} FROM hosted_runs WHERE id=$1 AND owner=$2`,[id,user.id])).rows[0]
        requireValue(run,404,'生成记录不存在')
        if(method==='GET' && !action)return after===String(run.revision)?{unchanged:true}:run
        requireValue(method==='POST' && action==='/stop',404,'接口不存在')
        await sql.query("UPDATE hosted_runs SET status='stopped',revision=revision+1,finished_at=now() WHERE id=$1 AND status='running'",[id])
        stopId=id
        return {id}
      }
      if(method==='POST' && action==='/runs'){
        const {requestId,parentId,retry}=body
        requireValue(typeof requestId==='string' && uuid.test(requestId) && (parentId===null || typeof parentId==='string' && uuid.test(parentId)) && typeof retry==='boolean',400,'生成请求编号无效')
        requireValue(typeof body.prompt==='string' && body.prompt.trim() && body.prompt.length<=4000 && !/[\u0000\uD800-\uDFFF]/u.test(body.prompt),400,'请输入 1 至 4000 个字符')
        const prompt=body.prompt.trim()
        let seed:ContextRound[]
        try{seed=parseContext(body.seed)}catch(e){throw new Failure(400,e instanceof Error?e.message:'历史问答无效')}
        requireValue(!seed.length || parentId===null,400,'历史仅可在创建主题时带入')
        // One short admission transaction also serializes quota and capacity across API instances.
        await sql.query('SELECT pg_advisory_xact_lock(236185)')
        const retired=await sql.query('SELECT id FROM hosted_retired_ids WHERE id IN ($1,$2)',[id,requestId])
        requireValue(!retired.rows.length,410,'主题已移除，请新建主题')
        const selection=(body.selection??{}) as Selection
        requireValue(typeof selection==='object' && !Array.isArray(selection),400,'引用无效')
        const provider=body.modelId===undefined?choices.find(c=>!c.external):choices.find(c=>c.id===body.modelId)
        const settings=digest(JSON.stringify([body.modelId??null,selection]))
        const old=(await sql.query<HostedRun & {parent_id:string|null,settings_digest:string|null}>(`SELECT ${fields},parent_id,settings_digest FROM hosted_runs WHERE id=$1 AND owner=$2`,[requestId,user.id])).rows[0]
        if(old){
          requireValue(old.topic===id && old.prompt===prompt && old.parent_id===parentId && (old.question_id!==old.id)===retry,409,'请求编号已用于其他提问')
          if(parentId===null)requireValue((await sql.query('SELECT id FROM hosted_topics WHERE id=$1 AND seed=$2::jsonb',[id,JSON.stringify(seed)])).rows.length,409,'历史内容已变化，请重新发送')
          requireValue(old.settings_digest===null || old.settings_digest===settings,409,'模型或引用内容已变化')
          const {settings_digest,...run}=old
          return run
        }
        requireValue(provider,503,'所选托管模型不可用')
        requireValue(!provider.external || body.confirmProvider===provider.id,400,'请确认将对话和所选资料发送至外部模型')
        const {system,sources,question:input}=await enrich(sql,user.id,prompt,selection)
        const topic=(await sql.query<{seed:ContextRound[]}>('SELECT seed FROM hosted_topics WHERE id=$1 AND owner=$2 FOR UPDATE',[id,user.id])).rows[0]
        if(!topic){
          requireValue(parentId===null && !retry,404,'主题不存在')
          const created=await sql.query('INSERT INTO hosted_topics(id,owner,title,seed) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING RETURNING id',[id,user.id,Array.from(prompt).slice(0,50).join(''),JSON.stringify(seed)])
          requireValue(created.rows.length,409,'主题编号不可用')
        }
        const last=(await sql.query<HostedRun>(`SELECT ${fields} FROM hosted_runs WHERE topic=$1 ORDER BY ordinal DESC LIMIT 1`,[id])).rows[0]
        requireValue((last?.id??null)===parentId && (!retry || last?.prompt===prompt),409,'主题已有新消息，请刷新后重试')
        requireValue(last?.status!=='running',409,'请等待或停止正在生成的回复')
        const active=await sql.query<{total:number,mine:number}>("SELECT count(*)::int AS total,count(*) FILTER(WHERE owner=$1)::int AS mine FROM hosted_runs WHERE status='running'",[user.id])
        requireValue(!active.rows[0].mine && active.rows[0].total<config.parallel,429,'托管模型正忙，请稍后重试')
        const used=await sql.query(`INSERT INTO hosted_usage(owner,day,used) VALUES($1,${day},1)
          ON CONFLICT(owner,day) DO UPDATE SET used=hosted_usage.used+1 WHERE hosted_usage.used<$2 RETURNING used`,[user.id,config.daily])
        requireValue(used.rows.length,429,'今日生成次数已用完')
        const question=retry?last.question_id:requestId
        const history=await context(sql,id,question,prompt,topic?.seed??seed)
        history[history.length-1].content=input
        const messages:Work['messages']=history
        if(system)messages.unshift({role:'system',content:system})
        const inserted=await sql.query<HostedRun>(`INSERT INTO hosted_runs(id,topic,owner,ordinal,question_id,parent_id,prompt,model,lease_until,settings_digest,sources)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,${lease},$9,$10::jsonb) ON CONFLICT(id) DO NOTHING RETURNING ${fields}`,
          [requestId,id,user.id,(last?.ordinal??0)+1,question,parentId,prompt,provider.external?provider.provider+' / '+provider.model:provider.model,settings,JSON.stringify(sources)])
        requireValue(inserted.rows[0],409,'请求编号不可用')
        await sql.query('UPDATE hosted_topics SET updated_at=now() WHERE id=$1',[id])
        work={id:requestId,model:provider.model,provider,messages}
        return inserted.rows[0]
      }
      if(method==='DELETE')await sql.query('SELECT pg_advisory_xact_lock(236185)')
      const topic=(await sql.query('SELECT id,title,updated_at,seed FROM hosted_topics WHERE id=$1 AND owner=$2 FOR '+(method==='DELETE'?'UPDATE':'SHARE'),[id,user.id])).rows[0]
      requireValue(topic,404,'主题不存在')
      if(method==='GET' && !action){
        requireValue(before===null || (/^[1-9]\d{0,9}$/.test(before) && Number(before)<=2147483647),400,'无效的回复分页位置')
        const {rows}=await sql.query<HostedRun>(`SELECT ${fields} FROM hosted_runs WHERE topic=$1
          ${before===null?'':'AND ordinal<$2'} ORDER BY ordinal DESC LIMIT ${runsPerPage+1}`,before===null?[id]:[id,Number(before)])
        const runs=rows.slice(0,runsPerPage).reverse()
        return {topic,runs,before:rows.length>runsPerPage?runs[0].ordinal:null}
      }
      requireValue(method==='DELETE' && !action,404,'接口不存在')
      const active=await sql.query("SELECT id FROM hosted_runs WHERE topic=$1 AND status='running'",[id])
      requireValue(!active.rows.length,409,'请先停止生成再移除主题')
      await sql.query('INSERT INTO hosted_retired_ids SELECT id FROM hosted_runs WHERE topic=$1 UNION SELECT $1::uuid ON CONFLICT DO NOTHING',[id])
      await sql.query('DELETE FROM hosted_topics WHERE id=$1 AND owner=$2',[id,user.id])
      return {id}
    })
    if(stopId)workers.get(stopId)?.abort.abort()
    if(work){
      const task=work as Work,abort=new AbortController()
      const finished=execute(task,abort).catch(()=>console.error('托管生成状态暂未写入',task.id)).finally(()=>workers.delete(task.id))
      workers.set(task.id,{abort,finished})
    }
    return result
  }
  async function close(){
    const pending=[...workers.values()]
    for(const w of pending)w.abort.abort()
    await Promise.all(pending.map(w=>w.finished))
  }
  return {handle,close}
}
