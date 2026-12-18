import type {Selection} from '../../shared/work'
import {Studio} from './Studio'
import {CreateTasks} from './TeamTools'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {AccountForm} from '../../shared/AccountForm'
import {ApiError,apiRequest} from '../../shared/api'
import type {HostedDesk,HostedRun,HostedThread} from '../../shared/hosted-agent'
import {MessageView} from './MessageView'
import {LocalContextPicker} from './LocalContextPicker'
import type {ContextRound} from '../../shared/hosted-context'

const base='/api/agent/hosted/'
function topicAddress(id:string|null){
  const url=new URL(location.href)
  if(id)url.searchParams.set('topic',id)
  else url.searchParams.delete('topic')
  history.replaceState(history.state,'',url)
}
const reason={failed:'模型服务失败或超时，可重新回答。',interrupted:'服务中断，已保留最后收到的正文。'}
export function HostedChat(){
  const [desk,setDesk]=useState<HostedDesk|null>(null)
  const [selection,change]=useState<Selection>({})
  const [preparing,prepare]=useState(false)
  const [modelId,selectModel]=useState('')
  const model=desk?.models?.find(m=>m.id===(modelId||desk.defaultModel))??desk?.models?.[0]
  const [loaded,setLoaded]=useState(false)
  const [thread,setThread]=useState<HostedThread|null>(null)
  const [draft,setDraft]=useState('')
  const [seed,setSeed]=useState<ContextRound[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [connection,setConnection]=useState('')
  const [removing,setRemoving]=useState(false)
  const [topicsOpen,setTopicsOpen]=useState(false)
  const owner=useRef('')
  const drafts=useRef(new Map<string,string>())
  const draftTopic=useRef(crypto.randomUUID())
  const pending=useRef<{key:string,id:string}|null>(null)
  const lock=useRef(false)
  const epoch=useRef(0)
  const deskRequest=useRef(0)
  const topicPages=useRef<(string|null)[]>([null])
  const transcript=useRef<HTMLDivElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const focusHeading=useRef(false)
  const atEnd=useRef(true)
  const prepend=useRef<{height:number,top:number}|null>(null)
  const last=thread?.runs.at(-1)
  const running=last?.status==='running'?last.id:null
  function reset(){
    prepare(false);change({});epoch.current++;setThread(null);setDraft('');setSeed([]);setRemoving(false);setConnection('');setError('')
    draftTopic.current=crypto.randomUUID();pending.current=null
    prepend.current=null;atEnd.current=true
    setTopicsOpen(false)
  }
  function newTopic(){reset();topicAddress(null)}
  function signedOut(){
    if(owner.current)topicAddress(null)
    owner.current='';topicPages.current=[null];drafts.current.clear();reset();setDesk(null)
  }
  async function deskUpdate(pages=topicPages.current){
    const tick=epoch.current
    const request=++deskRequest.current
    const after=pages.at(-1)
    try{
      const data=await apiRequest<HostedDesk>(base+(after?'?after='+encodeURIComponent(after):''))
      if(tick!==epoch.current || request!==deskRequest.current)return
      const changed=owner.current!==data.user.id
      if(changed){
        if(owner.current)topicAddress(null)
        selectModel('');drafts.current.clear();reset();owner.current=data.user.id
        if(after){setDesk(null);return await deskUpdate([null])}
      }
      topicPages.current=pages
      setDesk(data)
      if(changed){
        const target=new URL(location.href).searchParams.get('topic')
        if(target){
          setLoaded(false)
          try{await open(target)}catch(e){
            if(e instanceof ApiError && e.status===401)signedOut()
            else{
              if(e instanceof ApiError && e.status===404)topicAddress(null)
              setError(e instanceof Error?e.message:'读取主题失败')
            }
          }
        }
      }
    }catch(e){if(tick!==epoch.current || request!==deskRequest.current)return;if(e instanceof ApiError && e.status===401)signedOut();else throw e}
    finally{if(request===deskRequest.current)setLoaded(true)}
  }
  useEffect(()=>{
    const refresh=()=>{if(!lock.current)void deskUpdate().catch(e=>setError(e.message))}
    refresh();window.addEventListener('focus',refresh)
    return ()=>{epoch.current++;deskRequest.current++;window.removeEventListener('focus',refresh)}
  },[])
  useEffect(()=>{
    if(!running)return
    let live=true,revision=last!.revision
    let timer:ReturnType<typeof setTimeout>
    async function poll(){
      try{
        const result=await apiRequest<HostedRun|{unchanged:true}>(base+'runs/'+running+'?after='+revision)
        if(!live)return
        setConnection('')
        if(!('unchanged' in result)){
          revision=result.revision
          setThread(old=>old?.topic.id===result.topic?{...old,runs:old.runs.map(r=>r.id===result.id && r.revision<=revision?result:r)}:old)
          if(result.status!=='running'){void deskUpdate().catch(()=>{});return}
        }
      }catch(e){
        if(!live)return
        if(e instanceof ApiError && e.status===401){signedOut();return}
        if(e instanceof ApiError && e.status===404){newTopic();void deskUpdate().catch(()=>{});return}
        setConnection('连接中断，正在重新读取服务端进度…')
      }
      if(live)timer=setTimeout(()=>void poll(),1000)
    }
    timer=setTimeout(()=>void poll(),250)
    return ()=>{live=false;clearTimeout(timer)}
  },[running])
  useLayoutEffect(()=>{
    const el=transcript.current
    if(!el)return
    if(focusHeading.current){
      heading.current?.focus()
      focusHeading.current=false
    }
    if(prepend.current){
      el.scrollTop=prepend.current.top+el.scrollHeight-prepend.current.height
      prepend.current=null
    }else if(atEnd.current)el.scrollTop=el.scrollHeight
  },[thread,loaded])
  async function act(fn:()=>Promise<void>){
    if(lock.current)return
    lock.current=true;setBusy(true);setError('')
    try{await fn()}catch(e){
      if(e instanceof ApiError && e.status===401)signedOut()
      else{
        setError(e instanceof Error?e.message:'操作失败，请重试')
        if(e instanceof ApiError && [404,410].includes(e.status)){newTopic();setError(e.message)}
        if(e instanceof ApiError && [404,409,410,429].includes(e.status))await deskUpdate().catch(()=>{})
      }
    }finally{lock.current=false;setBusy(false)}
  }
  async function open(id:string,focus=false){
    if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)){topicAddress(null);throw Error('主题编号无效')}
    const tick=epoch.current
    const data=await apiRequest<HostedThread>(base+'topics/'+id)
    if(tick!==epoch.current)return
    reset();focusHeading.current=focus;setThread(data);setDraft(drafts.current.get(id)??'');topicAddress(id)
  }
  async function older(){
    if(!thread?.before)return
    const tick=epoch.current
    const data=await apiRequest<HostedThread>(base+'topics/'+thread.topic.id+'?before='+thread.before)
    if(tick!==epoch.current)return
    const el=transcript.current
    if(el)prepend.current={height:el.scrollHeight,top:el.scrollTop}
    setThread(old=>old?.topic.id===data.topic.id?{...old,before:data.before,runs:[...data.runs,...old.runs]}:old)
  }
  async function send(retry:boolean){
    if(!desk || running || preparing)return
    const prompt=retry?last?.prompt:draft.trim()
    if(!prompt)return
    const id=thread?.topic.id??draftTopic.current,parentId=last?.id??null
    const initialContext=thread?undefined:seed
    if(model?.external && !window.confirm('发送至 '+model.provider+' 的 '+model.model+'？本次提问、最近的问答、已选智能体指令和引用材料会交给该外部服务。'))return
    const key=JSON.stringify([desk.user.id,id,parentId,retry,prompt,initialContext,model?.id,selection])
    if(key!==pending.current?.key)pending.current={key,id:crypto.randomUUID()}
    const run=await apiRequest<HostedRun>(base+'topics/'+id+'/runs','POST',{
      ownerId:desk.user.id,requestId:pending.current!.id,parentId,retry,prompt,seed:initialContext,modelId:model?.id,selection,confirmProvider:model?.external?model.id:undefined
    })
    pending.current=null
    change({agent:selection.agent})
    const topic=thread?.topic??{id,title:prompt.slice(0,50),updated_at:run.created_at,seed}
    topicAddress(id);atEnd.current=true
    setThread(old=>({topic,before:old?.before??null,runs:[...(old?.runs??[]).filter(r=>r.id!==run.id),run]}))
    if(!retry){drafts.current.delete(id);setDraft('')}
    await deskUpdate([null])
  }
  if(!loaded)return <p role="status">正在连接托管服务…</p>
  if(!desk)return <>{error && <p role="alert">{error} <button onClick={()=>void act(deskUpdate)}>重新连接</button></p>}
    <AccountForm loginHeading="登录托管对话" onSignedIn={deskUpdate}/></>
  return <section><div className="toolbar"><div><h2>托管对话</h2><p>{desk.user.login} · {desk.model?'当前模型 · '+(model?.model??desk.model):'托管生成尚未开启'}</p></div>
    <button disabled={busy} onClick={()=>void act(async()=>{await apiRequest('/api/operations/logout','POST',{});signedOut()})}>退出账号</button></div>
    <p>今日已使用 {desk.used} / {desk.limit} 次。额度于 {new Date(desk.resetAt).toLocaleString('zh-CN')} 重置。</p>
    {error && <p role="alert">{error}</p>}
    <button className="topic-toggle" aria-controls="hosted-topics" aria-expanded={topicsOpen}
      onClick={()=>setTopicsOpen(!topicsOpen)}>{topicsOpen?'收起主题列表':'切换主题'}</button>
    <div className="split agent-layout"><aside id="hosted-topics" className={'panel hosted-topics topic-list'+(topicsOpen?' expanded':'')}><div className="section-row"><h3>我的托管主题</h3>
      <button disabled={busy} onClick={newTopic}>新主题</button></div>
      <div className="items">{desk.topics.map(t=><a className={'button item '+(t.id===thread?.topic.id?'active':'')}
        key={t.id} href={'?view=hosted&topic='+t.id} aria-current={t.id===thread?.topic.id?'page':undefined}
        onClick={e=>{
          if(e.button || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey)return
          e.preventDefault();void act(()=>open(t.id,true))
        }}>{t.title}</a>)}</div>
      {(topicPages.current.length>1 || desk.next) && <nav className="controls" aria-label="托管主题分页">
        <button disabled={busy || topicPages.current.length===1} onClick={()=>void act(()=>deskUpdate(topicPages.current.slice(0,-1)))}>上一页</button>
        <span>第 {topicPages.current.length} 页</span>
        <button disabled={busy || !desk.next} onClick={()=>void act(()=>deskUpdate([...topicPages.current,desk.next]))}>下一页</button>
      </nav>}
      <button disabled={busy} onClick={()=>void act(async()=>{await deskUpdate([null]);const id=new URL(location.href).searchParams.get('topic');if(id && owner.current===desk.user.id)await open(id)})}>刷新记录</button>
    </aside><section className="panel conversation hosted-room"><h3 ref={heading} tabIndex={-1}>{thread?.topic.title??'新托管主题'}</h3>
      {!desk.model && <p className="model-hint">未配置托管模型。仍可管理知识库、查询任务和生成团队报告。</p>}
      {!!desk.models?.length && <div className="model-choice"><label>生成模型<select disabled={busy || !!running} value={model?.id} onChange={e=>selectModel(e.target.value)}>
        {desk.models.map(m=><option key={m.id} value={m.id}>{m.provider} · {m.model} · {m.external?'外部服务':'站点本机'}</option>)}
      </select></label>
      {model && model.id!==desk.defaultModel && <button disabled={busy} onClick={()=>void act(async()=>{
        await apiRequest(base+'preference','POST',{ownerId:desk.user.id,modelId:model.id})
        await deskUpdate()
      })}>设为默认模型</button>}</div>}
      <small>每次受理消耗一次额度。保存问答和引用名称。附件与知识片段仅随本次提问发送，回答可能包含引用内容。</small>
      {!thread && <LocalContextPicker key={draftTopic.current} change={setSeed} disabled={busy || !desk.model}/>}
      {!!thread?.topic.seed.length && <details><summary>带入的本机问答（{thread.topic.seed.length} 轮）</summary>
        {thread.topic.seed.map((r,i)=><div key={i}><MessageView message={{role:'user',content:r.prompt}}/>
          <MessageView message={{role:'assistant',content:r.answer}}/></div>)}</details>}
      {thread?.before && <button disabled={busy} onClick={()=>void act(older)}>加载更早的回复</button>}
      <div className="transcript hosted-transcript" ref={transcript} onScroll={e=>{
        const el=e.currentTarget;atEnd.current=el.scrollHeight-el.scrollTop-el.clientHeight<32
      }} role="region" tabIndex={0} aria-label="托管会话记录">{thread?.runs.map((run,i)=><div key={run.id}>
        {(i===0 || run.question_id!==thread.runs[i-1].question_id) && <MessageView message={{role:'user',content:run.prompt}}/>}
        <MessageView active={run.status==='running'} message={{role:'assistant',content:run.answer,model:run.model,
          retry:run.id!==run.question_id,status:run.status==='running'?'incomplete':run.status==='interrupted'?'failed':run.status,finishedAt:run.finished_at??undefined}}/>
        {(run.status==='failed'||run.status==='interrupted') && <p>{run.failure_kind==='timeout'?'本次生成超过五分钟，已停止。':reason[run.status]}</p>}
        {run.status==='limited' && !run.answer && <p>本次生成达到输出上限，模型尚未返回正文。</p>}
        {!!run.sources?.length && <small>本次引用 · {run.sources.join('、')}</small>}
        {run.output_tokens!==null && <small>模型报告用量 · 输入 {run.input_tokens??'未知'} token · 输出 {run.output_tokens} token</small>}
      </div>)}</div>
      {last && !running && !!last.answer && <CreateTasks key={last.id} run={last.id} owner={desk.user.id} answer={last.answer}/>}
      {connection && <p role="status">{connection}</p>}
      {running && <button disabled={busy} onClick={()=>void act(async()=>{
        await apiRequest(base+'runs/'+running+'/stop','POST',{ownerId:desk.user.id});await open(thread!.topic.id)
      })}>停止生成</button>}
      {desk.models && <Studio key={desk.user.id+draftTopic.current} owner={desk.user.id} preparing={prepare} draft={draft} selection={selection} change={change}
        write={text=>{drafts.current.set(thread?.topic.id??draftTopic.current,text);setDraft(text)}} disabled={busy || !!running}/>}
      <form onSubmit={e=>{e.preventDefault();void act(()=>send(false))}}><label>托管消息<textarea rows={3} placeholder="输入问题，或从运营助手引用任务…" maxLength={4000} value={draft} onChange={e=>{
        drafts.current.set(thread?.topic.id??draftTopic.current,e.target.value);setDraft(e.target.value)
      }}/></label>
        <button className="primary" disabled={busy||preparing||!!running||!draft.trim()||!desk.model||desk.used>=desk.limit}>发送至服务器模型</button></form>
      {last && !running && <details><summary>重新回答或移除主题</summary><p>复用提问 · {last.prompt}。按当前模型和资料设置重新回答，如需原附件请重新选择。</p>
        <button disabled={busy||preparing||!desk.model||desk.used>=desk.limit} onClick={()=>void act(()=>send(true))}>重新回答（使用一次额度）</button>
        {removing?<><button disabled={busy} onClick={()=>void act(async()=>{
          await apiRequest(base+'topics/'+thread!.topic.id,'DELETE',{ownerId:desk.user.id});newTopic();await deskUpdate([null])
        })}>确认移除整个主题</button><button onClick={()=>setRemoving(false)}>取消</button></>
          :<button disabled={busy} onClick={()=>setRemoving(true)}>移除主题</button>}</details>}
    </section></div></section>
}
