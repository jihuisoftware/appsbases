import {useEffect,useRef,useState} from 'react'
import {AccountForm} from '../../shared/AccountForm'
import {apiRequest,ApiError} from '../../shared/api'
import {useSaved} from '../../shared/storage'
import {snapshotOf,type ArchivePage,type ArchiveEntry,type ArchiveDetail,type Snapshot} from '../../shared/agent-archive'
import {MessageView} from './MessageView'
import type {Topic} from '../../shared/agent-conversation'

const endpoint='/api/agent/'
function Transcript({topic}:{topic:Snapshot}) {
  return <div className="transcript" role="region" aria-label="已保存的会话正文" tabIndex={0}>
    {topic.messages.map((m,i)=><MessageView key={i} message={m}/>)}</div>
}
export function AccountHistory({onContinue}:{onContinue:()=>void}) {
  const [raw,saveTopics]=useSaved<Topic[]>('agent.topics',[])
  const [,selectTopic]=useSaved('agent.selected','first')
  const [,setModel]=useSaved('agent.model','')
  const [desk,setDesk]=useState<ArchivePage|null>(null)
  const [ready,setReady]=useState(false)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const [draft,setDraft]=useState<{localId:string,topic:Snapshot}|null>(null)
  const [detail,setDetail]=useState<ArchiveDetail|null>(null)
  const [chooser,setChooser]=useState(false)
  const [deleting,setDeleting]=useState(false)
  const locked=useRef(false)
  const owner=useRef('')
  const version=useRef(0)
  function clear(){
    setDraft(null);setDetail(null);setChooser(false);setDeleting(false);setNotice('')
  }
  function signOut(){version.current++;owner.current='';clear();setDesk(null)}
  async function load(after?:string) {
    const token=++version.current
    try{
      const page=await apiRequest<ArchivePage>(endpoint+(after?'?after='+encodeURIComponent(after):''))
      if(version.current!==token)return
      if(page.user.id!==owner.current){clear();owner.current=page.user.id}
      setDesk(old=>after && old?.user.id===page.user.id?{...page,entries:[...old.entries,...page.entries]}:page)
    }catch(e){
      if(token!==version.current)return
      if(e instanceof ApiError && e.status===401)signOut()
      else throw e
    }finally{setReady(true)}
  }
  async function act(work:()=>Promise<void>) {
    if(locked.current)return
    locked.current=true;setBusy(true);setError('');setNotice('')
    try{await work()}catch(e){
      if(e instanceof ApiError && e.status===401)signOut()
      if(e instanceof ApiError && [404,409].includes(e.status)){clear();await load().catch(()=>{})}
      setError(e instanceof Error?e.message:'操作失败，请重试')
    }finally{locked.current=false;setBusy(false)}
  }
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden && !locked.current)void load().catch(e=>setError(e.message))}
    refresh()
    window.addEventListener('focus',refresh)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{version.current++;window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[])
  if(!ready)return <p role="status">正在连接账号服务…</p>
  if(!desk)return <>{error && <p role="alert">{error} <button onClick={()=>void act(()=>load())}>重新连接</button></p>}
    <AccountForm loginHeading="登录个人会话记录" onSignedIn={()=>load()}/></>
  const ownerId=desk.user.id
  const topics=Array.isArray(raw)?raw.filter(t=>t && typeof t.id==='string' && Array.isArray(t.messages) && t.messages.length):[]
  const get=(id:string)=>apiRequest<ArchiveDetail>(endpoint+'topics/'+id)
  return <section className="panel"><div className="section-row"><div><h2>个人会话记录</h2><p>当前账号 · {desk.user.name}（{desk.user.login}）</p></div>
    <div className="controls"><button disabled={busy} onClick={()=>{clear();setChooser(true);setError('')}}>保存本机主题</button>
    <button disabled={busy} onClick={()=>void act(async()=>{await apiRequest('/api/operations/logout','POST',{});signOut()})}>退出账号</button></div></div>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {chooser && <section className="separated"><h3>选择要保存的本机主题</h3>
      {!topics.length && <p>这个浏览器还没有包含消息的主题。</p>}
      <div className="items">{topics.map(t=><button className="item" key={t.id} disabled={busy}
        onClick={()=>void act(async()=>{setDraft(null);setDraft({localId:t.id,topic:snapshotOf(t)})})}>{t.title} · {t.messages.length} 条消息</button>)}</div>
      {draft && <><h3>{draft.topic.title}</h3><p>从 {location.origin} 将以下 {draft.topic.messages.length} 条消息保存到账号 {desk.user.login}。</p>
        <Transcript topic={draft.topic}/><button className="primary" disabled={busy} onClick={()=>void act(async()=>{
          const result=await apiRequest<{added:boolean,entry:ArchiveEntry}>(endpoint+'topics','POST',{ownerId,source:location.origin,...draft})
          await load()
          if(owner.current!==ownerId)return
          setDraft(null);setChooser(false);setDetail(await get(result.entry.id));setNotice(result.added?'已保存这个版本。':'相同版本已保存。')
        })}>确认保存到我的账号</button></>}
      <button disabled={busy} onClick={()=>{setChooser(false);setDraft(null)}}>取消</button></section>}
    <div className="separated"><h3>已保存的版本</h3>
      {!desk.entries.length && <p>还没有保存到这个账号的主题。</p>}
      <div className="items">{desk.entries.map(entry=><button key={entry.id} disabled={busy} className="item"
        onClick={()=>void act(async()=>{clear();setDetail(await get(entry.id))})}>{entry.title} · {entry.count} 条消息 · {new Date(entry.created_at).toLocaleString('zh-CN')}</button>)}</div>
      {desk.next && <button disabled={busy} onClick={()=>void act(()=>load(desk.next!))}>加载更早记录</button>}</div>
    {detail && <section className="separated"><h3>{detail.title}</h3><p>保存来源 · {detail.source}</p>
      <Transcript topic={detail}/><p>继续对话会将这个版本复制到当前浏览器，并打开本机项目查询。自由对话可重新选择本机模型。</p>
      <div className="controls"><button disabled={busy} onClick={()=>void act(async()=>{
        const fresh=await get(detail.id)
        const id='copy:'+fresh.id
        saveTopics(all=>all.some(t=>t.id===id)?all:[{id,title:fresh.title,messages:fresh.messages},...all])
        selectTopic(()=>id);setModel(()=>'');onContinue()
      })}>在本机继续此版本</button>
      {deleting?<><span>移除账号中的这个版本？</span><button disabled={busy} onClick={()=>void act(async()=>{
        await apiRequest(endpoint+'topics/'+detail.id,'DELETE',{ownerId});clear();await load();setNotice('已移除所选版本。')
      })}>确认移除</button><button disabled={busy} onClick={()=>setDeleting(false)}>取消移除</button></>
        :<button disabled={busy} onClick={()=>setDeleting(true)}>移除这个版本</button>}</div></section>}
  </section>
}
