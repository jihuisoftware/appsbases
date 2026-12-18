import {useEffect,useRef,useState} from 'react'
import {apiRequest} from '../api'
import {fileLimit,quota,type Entry,type ChatMessage,type Profile} from '../hub'

const base='/api/operations/hub/'
const download=base+'download/'
const size=(n:number)=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(1)+' MiB'
const stamp=(s:string)=>new Date(s).toLocaleString('zh-CN',{hour12:false})
async function list(actor:string){
  const result=await apiRequest<{actorId:string,files:Entry[]}>(base+'files')
  if(result.actorId!==actor)throw Error('账号已切换，请刷新')
  return result.files
}
export function Files({user}:{user:Profile}){
  const [items,set]=useState<Entry[]>([])
  const [error,fail]=useState('')
  const [q,query]=useState('')
  const [scope,filter]=useState('')
  const [folder,choose]=useState('')
  const [edit,open]=useState<Entry>()
  const [busy,lock]=useState(false)
  const [progress,report]=useState(0)
  const input=useRef<HTMLInputElement>(null)
  const target=new URLSearchParams(location.search).get('file')
  const generation=useRef(0)
  async function refresh(){
    const n=++generation.current
    const rows=await list(user.id)
    if(generation.current===n){set(rows);fail('')}
  }
  useEffect(()=>{
    const tick=()=>{if(!document.hidden)void refresh().catch(e=>{set([]);fail(e.message)})}
    tick()
    const timer=setInterval(tick,30000)
    return ()=>{generation.current++;clearInterval(timer)}
  },[])
  useEffect(()=>{
    if(target)document.getElementById('file-'+target)?.scrollIntoView({block:'center'})
  },[target,items.length])
  async function perform(work:()=>Promise<unknown>){
    if(busy)return
    lock(true);fail('')
    try{await work();open(undefined);choose('');await refresh()}
    catch(e){fail((e as Error).message)}
    finally{lock(false);report(0)}
  }
  async function upload(file:File){
    if(!file.size || file.size>fileLimit)throw Error('请选择 10 MiB 以内的非空文件')
    await new Promise<void>((resolve,reject)=>{
      const xhr=new XMLHttpRequest()
      xhr.open('POST',base+'upload')
      xhr.setRequestHeader('Content-Type','application/octet-stream')
      xhr.setRequestHeader('X-File-Name',encodeURIComponent(file.name))
      xhr.setRequestHeader('X-Owner-ID',user.id)
      xhr.setRequestHeader('X-File-ID',crypto.randomUUID())
      xhr.upload.onprogress=e=>report(Math.round(100*e.loaded/file.size))
      xhr.responseType='json';xhr.timeout=120000
      xhr.onload=()=>xhr.status===200&&xhr.response?.id?resolve():reject(Error(xhr.response?.error||'上传失败'))
      xhr.ontimeout=xhr.onerror=xhr.onabort=()=>reject(Error('传输中断，请刷新文件列表'))
      xhr.send(file)
    })
    query('');filter('')
  }
  const mine=items.filter(f=>f.owner===user.id)
  const used=mine.reduce((sum,f)=>sum+f.size,0)
  const visible=items.filter(f=>(!scope||(scope==='mine'?f.owner===user.id:f.shared))&&(!folder||f.folder===folder)
    && [f.title,f.folder,f.name].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  return <>
    <div className="hub-well"><div><strong>个人空间 · {size(used)} / {size(quota)}</strong><progress value={used} max={quota}/>
      <p>新文件仅自己可见，单个文件最多 10 MiB。</p></div>
      <input hidden type="file" ref={input} aria-label="选择上传文件" onChange={e=>{
        const file=e.target.files?.[0];e.target.value=''
        if(file)void perform(()=>upload(file))
      }}/>
      <button className="primary" disabled={busy} onClick={()=>input.current?.click()}>{busy&&progress?'上传 '+progress+'%':'上传文件 ↑'}</button>
    </div>
    <div className="toolbar">
      <input type="search" placeholder="搜索文件、文件夹或上传人" aria-label="搜索文件" value={q} onChange={e=>query(e.target.value)}/>
      <div className="controls">
        <select aria-label="文件范围" value={scope} onChange={e=>{filter(e.target.value);choose('')}}>
          <option value="">全部文件</option><option value="mine">我的文件</option><option value="team">团队共享</option>
        </select>
        <select aria-label="文件夹筛选" value={folder} onChange={e=>choose(e.target.value)}><option value="">全部文件夹</option>
          {[...new Set(mine.map(f=>f.folder).filter(Boolean))].map(f=><option key={f}>{f}</option>)}
        </select>
        <button disabled={busy} onClick={()=>void refresh().catch(e=>fail(e.message))}>刷新</button>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {edit && <form className="panel" onSubmit={e=>{
      e.preventDefault()
      if(!edit.shared&&edit.owner===user.id && (e.currentTarget.elements.namedItem('shared') as HTMLInputElement).checked &&
        !confirm('允许「'+user.team+'」全部成员下载这个文件？'))return
      const fields=new FormData(e.currentTarget)
      void perform(()=>apiRequest(base+'files','PATCH',{actorId:user.id,id:edit.id,version:edit.version,
        title:fields.get('title'),folder:fields.get('folder'),shared:fields.has('shared')}))
    }} key={edit.id}>
      <div className="form-grid"><label>文件名<input name="title" maxLength={180} required defaultValue={edit.title}/></label>
        <label>文件夹（仅自己可见）<input name="folder" maxLength={48} defaultValue={edit.folder} list="folders"/></label></div>
      <datalist id="folders">{mine.map(f=>f.folder&&<option key={f.id} value={f.folder}/>)}</datalist>
      <label className="inline"><input name="shared" type="checkbox" defaultChecked={edit.shared}/>共享给本团队全部成员</label>
      <div className="controls"><button className="primary" disabled={busy}>保存文件设置</button>
        <button type="button" onClick={()=>open(undefined)}>取消</button>
        <button type="button" disabled={busy} onClick={()=>{
          if(confirm('永久删除「'+edit.title+'」？共享链接将失效。'))void perform(()=>apiRequest(base+'files','DELETE',{actorId:user.id,id:edit.id,version:edit.version}))
        }}>删除文件</button></div>
    </form>}
    <section className="panel hub-list"><h2>文件 · {visible.length}</h2>
      {!visible.length && <p className="muted">没有符合条件的文件。</p>}
      {visible.map(f=><div className={'hub-file'+(target===f.id?' featured':'')} key={f.id} id={'file-'+f.id}>
        <div><strong>{f.title}</strong><small>{f.folder&&f.folder+' / '}{f.name} · {size(f.size)} · {stamp(f.created_at)}</small></div>
        <div className="controls"><small>{f.shared?'团队共享':'私人'}</small>
          <a className="button" href={download+f.id} download>下载</a>
          {f.owner===user.id && <button onClick={()=>open(f)} disabled={busy}>管理</button>}</div>
      </div>)}
    </section>
  </>
}

type Slice={actorId:string,messages:ChatMessage[],more:boolean}
export function Messages({user,refresh}:{user:Profile,refresh:()=>Promise<void>}){
  const [channel,select]=useState('team')
  const channels=[{id:'team',name:'团队频道'},...user.members]
  const current=channels.find(c=>c.id===channel)
  return <div className="hub-chat">
    <aside className="panel"><h3>会话</h3>{channels.map(c=><button key={c.id} aria-pressed={channel===c.id} onClick={()=>select(c.id)}>
      {c.name}{c.id!=='team' && ' · '+c.id.slice(-6)}{user.unread[c.id]>0 && <b>{user.unread[c.id]}</b>}</button>)}</aside>
    {current?<Thread key={channel} channel={channel} name={current.name} user={user} refresh={refresh}/>:<p>成员已不可用</p>}
  </div>
}

function Thread({user,channel,name,refresh}:{user:Profile,channel:string,name:string,refresh:()=>Promise<void>}){
  const [rows,set]=useState<ChatMessage[]>([])
  const [files,store]=useState<Entry[]>([])
  const [text,write]=useState('')
  const [attachment,pick]=useState('')
  const [error,fail]=useState('')
  const [online,connected]=useState(false)
  const [more,previous]=useState(false)
  const [busy,lock]=useState(false)
  const [before,page]=useState<(string|null)[]>([null])
  const path=base+'messages/'+channel
  const request=useRef(crypto.randomUUID())
  const generation=useRef(0)
  const seen=useRef('')
  const box=useRef<HTMLDivElement>(null)
  const cursor=before.at(-1)
  async function read(){
    const n=++generation.current
    const data=await apiRequest<Slice>(path+(cursor?'?after='+cursor:''))
    if(n!==generation.current)return
    if(data.actorId!==user.id){set([]);void refresh();return}
    const last=data.messages.at(-1)
    const el=box.current
    const scroll=el && el.scrollHeight-el.scrollTop-el.clientHeight<60
    set(data.messages);previous(data.more)
    if(scroll && !cursor)requestAnimationFrame(()=>{if(box.current)box.current.scrollTop=box.current.scrollHeight})
    if(!cursor && !document.hidden && last && seen.current!==last.seq){
      await apiRequest(path,'PUT',{actorId:user.id,through:last.seq})
      seen.current=last.seq
      await refresh()
    }
  }
  useEffect(()=>{
    let active=true
    set([])
    function tick(){
      if(!document.hidden)void read().catch(e=>{if(active){set([]);fail(e.message)}})
    }
    let stream:EventSource|undefined
    let debounce:number|undefined
    const changed=()=>{
      if(!active || document.hidden)return
      window.clearTimeout(debounce)
      debounce=window.setTimeout(()=>{tick();void refresh()},75)
    }
    function connect(){
      stream?.close()
      if(document.hidden){connected(false);return}
      tick()
      if(!window.EventSource)return
      stream=new EventSource(base+'updates')
      stream.onopen=()=>{connected(true);tick()}
      stream.onmessage=changed
      stream.onerror=()=>connected(false)
    }
    connect()
    const timer=setInterval(tick,5000)
    document.addEventListener('visibilitychange',connect)
    return ()=>{
      active=false;generation.current++;stream?.close()
      clearInterval(timer);window.clearTimeout(debounce)
      document.removeEventListener('visibilitychange',connect)
    }
  },[cursor])
  useEffect(()=>{
    const refreshFiles=()=>void list(user.id).then(r=>store(r.filter(f=>f.shared))).catch(e=>{store([]);fail(e.message)})
    refreshFiles()
    window.addEventListener('focus',refreshFiles)
    return ()=>window.removeEventListener('focus',refreshFiles)
  },[user.id])
  async function send(method:string,body:object){
    if(busy)return
    lock(true);fail('')
    try{
      await apiRequest(path,method,{actorId:user.id,...body})
      if(method==='POST'){
        request.current=crypto.randomUUID();write('');pick('')
        if(box.current)box.current.scrollTop=box.current.scrollHeight
      }
      await read()
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  return <section className="panel">
    <div className="section-row"><h2>{name}</h2><small>{channel==='team'?'本团队全员可见':'仅双方可见'} · {online?'实时连接':'定时刷新'}</small></div>
    <div className="controls">
      <button disabled={!more||!rows.length} onClick={()=>page([...before,rows[0].seq])}>更早消息</button>
      {cursor && <button onClick={()=>page(before.slice(0,-1))}>较新消息</button>}
      {cursor && <button onClick={()=>page([null])}>回到最新</button>}
    </div>
    <div ref={box} className="thread-log" role="log" aria-label="会话消息">
      {!rows.length && <p className="muted">还没有消息。</p>}
      {rows.map(m=><article key={m.seq} className={m.sender===user.id?'sent':''}>
        <small>{m.name} · {stamp(m.sent_at)}</small>
        {m.recalled?<small>已撤回</small>:<>
          {m.content && <p>{m.content}</p>}
          {m.attachment && (m.file_name?<a className="text-link" download href={download+m.attachment}>下载 · {m.file_name}</a>:<small>文件已停止共享</small>)}
          {m.sender===user.id && <button className="recall" disabled={busy} onClick={()=>{if(confirm('撤回这条消息？'))void send('DELETE',{id:m.id})}}>撤回</button>}
        </>}
      </article>)}
    </div>
    {error && <p role="alert">{error}</p>}
    {!cursor && <form onSubmit={e=>{e.preventDefault();void send('POST',{id:request.current,content:text,attachment})}}>
      <label>发送给{name}<textarea value={text} maxLength={2000} rows={3} disabled={busy}
        onChange={e=>{request.current=crypto.randomUUID();write(e.target.value)}}/></label>
      <div className="section-row">
        <label>附上团队共享文件<select value={attachment} disabled={busy} onChange={e=>{request.current=crypto.randomUUID();pick(e.target.value)}}>
          <option value="">不附文件</option>{files.map(f=><option key={f.id} value={f.id}>{f.title} · {f.name}</option>)}
        </select></label>
        <button className="primary" disabled={busy||(!text.trim()&&!attachment)}>发送消息</button>
      </div>
    </form>}
  </section>
}
