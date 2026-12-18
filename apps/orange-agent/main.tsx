import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {MessageView,statusText} from './MessageView'
import { createRoot } from 'react-dom/client'
import { Workspace } from '../../shared/ui'
import { lookup } from '../../shared/project-lookup'
import { useSaved } from '../../shared/storage'

import { streamChat } from '../../shared/ollama-stream'
import { contextFor, lastQuestion, type Message, type Status, type Topic } from '../../shared/agent-conversation'
import {HostedChat} from './HostedChat'
import {AccountHistory} from './AccountHistory'
import './agent.css'

const server = 'http://127.0.0.1:11434'
const initial: Topic[] = [{ id: 'first', title: '新会话', messages: [] }]

function Agent() {
  const [topics,save]=useSaved<Topic[]>('agent.topics',initial)
  const [rememberedTopic,rememberTopic]=useSaved('agent.selected','first')
  const [selected,select]=useState(rememberedTopic)
  const topic=topics.find(t=>t.id===selected) ?? topics[0] ?? initial[0]
  const [draft,saveDraft]=useSaved('agent.draft.'+topic.id,'')
  const [rememberedModel,rememberModel]=useSaved('agent.model','')
  const [model,selectModel]=useState(rememberedModel)
  function setModel(value:string){selectModel(value);rememberModel(()=>value)}
  const [models,setModels]=useState<string[]>(model?[model]:[])
  const [connecting,setConnecting]=useState(false)
  const [run,setRun]=useState<string|null>(null)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [historyOpen,setHistoryOpen]=useState(false)
  const [following,follow]=useState(true)
  const nearEnd=useRef(true)
  const transcript=useRef<HTMLDivElement>(null)
  const composer=useRef<HTMLTextAreaElement>(null)
  const active=useRef<{controller:AbortController,stop:()=>void}|null>(null)
  const questionIndex=lastQuestion(topic.messages)
  const last=topic.messages.at(-1)
  const generating=run!==null

  useEffect(()=>{
    const stop=()=>active.current?.stop()
    window.addEventListener('pagehide',stop)
    return ()=>{window.removeEventListener('pagehide',stop);stop()}
  },[])
  useLayoutEffect(()=>{
    nearEnd.current=true
    follow(true)
  },[topic.id])
  useLayoutEffect(()=>{
    const el=transcript.current
    if(el && nearEnd.current)el.scrollTop=el.scrollHeight
  },[topic.id,last?.content,last?.status,topic.messages.length])

  async function connect() {
    setError('')
    setConnecting(true)
    try {
      const response=await fetch(server+'/api/tags',{signal:AbortSignal.timeout(7000)})
      if(!response.ok)throw Error()
      const data=await response.json()
      const names:string[]=data.models.map((item:{name:string})=>item.name)
      setModels(names)
      setModel(names.includes(model)?model:names[0] ?? '')
      if(!names.length)setError('服务已连接，请先在 Ollama 中下载一个模型。')
    } catch {setError('连接失败，请确认本机 Ollama 正在运行，并允许当前网页来源。')}
    finally {setConnecting(false)}
  }
  function openTopic(id:string) {
    select(id);rememberTopic(()=>id);setError('');setNotice('');setHistoryOpen(false)
    composer.current?.focus()
  }
  function newTopic() {
    const item:Topic={id:crypto.randomUUID(),title:'新会话',messages:[]}
    save(all=>[item,...all]);openTopic(item.id)
  }

  async function send(retry=false) {
    if(active.current || connecting || (retry?questionIndex<0:!draft.trim()))return
    const input:Message={role:'user',content:draft.trim(),id:crypto.randomUUID()}
    const basis=retry?topic.messages.slice(0,questionIndex+1):[...topic.messages,input]
    const id=crypto.randomUUID()
    const answer:Message={id,role:'assistant',content:'',model:model||'项目查询',status:'incomplete',retry}
    const controller=new AbortController()
    let content=''
    let started=false
    let ended=false
    let timer:ReturnType<typeof setTimeout>|undefined
    function persist(status:Status) {
      clearTimeout(timer);timer=undefined
      const finishedAt=status==='incomplete'?undefined:new Date().toISOString()
      if(started)save(all=>all.map(t=>t.id!==topic.id?t:{...t,messages:t.messages.map(m=>m.id===id?{...m,content,status,finishedAt}:m)}))
    }
    function finish(status:Status) {
      if(ended)return
      ended=true;persist(status)
    }
    function stop(){controller.abort();finish('stopped')}
    active.current={controller,stop};setRun(id);setError('');setNotice('正在等待回复')
    async function generate() {
      if(controller.signal.aborted)return
      save(all=>{
        const current=all.find(t=>t.id===topic.id)
        if(!current || JSON.stringify(current.messages)!==JSON.stringify(topic.messages))return all
        started=true
        return all.map(t=>t.id!==topic.id?t:{...t,title:t.messages.length?t.title:input.content.slice(0,30),
          messages:[...t.messages,...(retry?[]:[input]),answer]})
      })
      if(!started)throw Error('会话已在另一窗口更新，请核对后重新发送。')
      if(!retry)saveDraft(()=>'')
      if(!model){
        content=lookup(basis[basis.length-1].content)
        finish('complete');setNotice('项目查询已完成');return
      }
      let first=true
      const timeout=AbortSignal.timeout(300000)
      const status=await streamChat(server,model,contextFor(basis),AbortSignal.any([controller.signal,timeout]),text=>{
        if(ended)return
        content+=text
        if(first){first=false;setNotice('正在生成回复');persist('incomplete')}
        else if(timer===undefined)timer=setTimeout(()=>persist('incomplete'),120)
      },()=>{if(!ended)setNotice('本机模型正在思考，等待正文')})
      if(!ended){finish(status);setNotice(statusText[status])}
    }
    try {
      if(navigator.locks){
        await navigator.locks.request('appsbases.agent.'+topic.id,{ifAvailable:true},async lock=>{
          if(!lock)throw Error('此主题正在另一窗口生成，请等待回复完成。')
          await generate()
        })
      }else await generate()
    } catch(e) {
      if(!controller.signal.aborted){
        finish('failed')
        const detail=e instanceof Error && e.name==='TimeoutError'?'本次生成超时':e instanceof Error?e.message:'模型连接失败'
        setError(detail.replace(/[。.]$/,'')+(started?'。可核对提问后重试。':'。'));setNotice('')
      }
    } finally {
      if(controller.signal.aborted)setNotice('已停止生成')
      active.current=null;setRun(null)
    }
  }

  return <div className="split agent-layout">
    <button className="topic-toggle" aria-expanded={historyOpen} aria-controls="agent-history" onClick={()=>setHistoryOpen(!historyOpen)}>
      {historyOpen?'收起主题':'切换主题'} · {topic.title}</button>
    <aside id="agent-history" className={'panel topic-list'+(historyOpen?' expanded':'')}><div className="section-row">
      <h2>主题会话</h2><button disabled={generating} onClick={newTopic}>新建</button></div>
      <div className="items">{topics.map(t=><button className={t.id===topic.id?'item active':'item'} aria-current={t.id===topic.id?'page':undefined}
        disabled={generating} key={t.id} onClick={()=>openTopic(t.id)}>{t.title}</button>)}</div></aside>
    <section className="panel conversation"><div className="section-row"><h2>对话</h2><div className="controls">
      <select aria-label="对话模式" value={model} disabled={generating||connecting} onChange={e=>{setModel(e.target.value);setError('')}}>
        <option value="">本机项目查询</option>{models.map(m=><option key={m}>{m}</option>)}</select>
      <button disabled={generating||connecting} onClick={connect}>{connecting?'连接中…':'连接 Ollama'}</button></div></div>
      <p className="agent-location">{model?'执行位置 · 本机 Ollama · '+model:'执行位置 · 浏览器项目目录'}</p>
      <div className="transcript" aria-label="会话记录" role="region" tabIndex={0} ref={transcript} onScroll={e=>{
        const el=e.currentTarget
        nearEnd.current=el.scrollHeight-el.clientHeight-el.scrollTop<32
        follow(nearEnd.current)
      }}>
        {topic.messages.length===0 && <div className="welcome"><h3>{model?'开始与模型对话':'想了解哪个项目？'}</h3>
          <p>{model?'本主题的提问和已完成回复会发送至本机模型。':'选择一个问题，或输入项目名与关键词。'}</p>
          <div className="controls">{(model?['帮我梳理今天的工作计划','把下面的文字整理成摘要']:['有哪些流媒体项目？','这些项目由谁开发？']).map(q=>
            <button key={q} onClick={()=>{saveDraft(()=>q);composer.current?.focus()}}>{q}</button>)}</div></div>}
        {topic.messages.map((m,i)=><MessageView key={m.id??i} message={m} active={m.id===run}/>)}
      </div>
      {!following && <button onClick={()=>{const el=transcript.current;if(el){el.scrollTop=el.scrollHeight;nearEnd.current=true;follow(true)}}}>回到最新</button>}
      <div className="controls"><span role="status">{notice}</span>
        {generating && <button onClick={()=>active.current?.stop()}>停止生成</button>}</div>
      {error && <p role="alert">{error}</p>}
      {!generating && questionIndex>=0 && <details className="agent-retry" key={topic.id+':'+topic.messages.length}>
        <summary>重新生成回复</summary><p>复用提问 · {topic.messages[questionIndex].content}</p>
        <button disabled={connecting} onClick={()=>void send(true)}>重新回答这条提问</button></details>}
      <form onSubmit={e=>{e.preventDefault();void send()}}><label>消息<textarea ref={composer} value={draft} onChange={e=>{
        const value=e.target.value;saveDraft(()=>value)
      }} rows={2} placeholder="输入消息…" /></label><button className="primary" disabled={generating||connecting||!draft.trim()}>发送</button></form>
    </section></div>
}
function AgentApp() {
  const readView=()=>new URLSearchParams(location.search).get('view')||'local'
  const [view,setView]=useState(readView)
  useEffect(()=>{
    const restore=()=>setView(readView())
    window.addEventListener('popstate',restore)
    return ()=>window.removeEventListener('popstate',restore)
  },[])
  function open(next:string){
    if(next!==view)history.pushState(null,'','?view='+next)
    setView(next)
  }
  const views=[['local','本机对话'],['account','个人账号记录'],['hosted','托管对话']]
  return <Workspace slug="orange-agent"><nav className="controls agent-nav" aria-label="会话位置">
    {views.map(([id,name])=><a className="button" key={id} href={'?view='+id} aria-current={view===id?'page':undefined}
      onClick={e=>{if(!e.button && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey){e.preventDefault();open(id)}}}>{name}</a>)}
  </nav>{view==='hosted'?<HostedChat/>:view==='account'?<AccountHistory onContinue={()=>open('local')}/>:<Agent/>}</Workspace>
}
createRoot(document.getElementById('root')!).render(<AgentApp/>)
