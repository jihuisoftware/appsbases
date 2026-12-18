import {useEffect,useRef,useState} from 'react'
import {apiRequest,ApiError} from '../../shared/api'
import {projects} from '../../shared/projects'

type Item={id:string,product:string,message:string,created_at:string,resolved_at:string|null}
type Inbox={channel:string|null,actorId:string,items:Item[],next:string|null}
const base='/api/feedback/'

export function FeedbackInbox({actor}:{actor:string}){
  const [open,setOpen]=useState(false)
  const [resolved,setResolved]=useState(false)
  const [desk,setDesk]=useState<Inbox|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const seq=useRef(0)
  async function refresh(after?:string,change?:{path:string,data:object}){
    const tick=++seq.current
    setBusy(true);setError('')
    try{
      if(change)await apiRequest(base+change.path,'PATCH',{actorId:actor,...change.data})
      const params=new URLSearchParams({state:resolved?'resolved':'open'})
      if(after)params.set('after',after)
      const next=await apiRequest<Inbox>(base+'inbox?'+params)
      if(tick!==seq.current)return
      if(next.actorId!==actor){setDesk(null);throw Error('账号已变更，请刷新团队看板')}
      setDesk(old=>after && old?{...next,items:[...old.items,...next.items]}:next)
    }catch(e){
      if(tick!==seq.current)return
      if(e instanceof ApiError && [401,403,409].includes(e.status))setDesk(null)
      setError(e instanceof Error?e.message:'未能读取反馈')
    }finally{if(tick===seq.current)setBusy(false)}
  }
  useEffect(()=>{
    if(!open)return
    void refresh()
    const check=()=>{if(!document.hidden)void refresh()}
    document.addEventListener('visibilitychange',check)
    return ()=>{seq.current++;document.removeEventListener('visibilitychange',check)}
  },[open,resolved])
  return <details className="panel separated" onToggle={e=>{setOpen(e.currentTarget.open);setDesk(null)}}>
    <summary>官网反馈</summary>
    {open && <><div className="controls separated">
      <button disabled={busy} onClick={()=>void refresh()}>刷新反馈</button>
      <button disabled={busy} aria-pressed={!resolved} onClick={()=>setResolved(false)}>待处理</button>
      <button disabled={busy} aria-pressed={resolved} onClick={()=>setResolved(true)}>已处理</button>
    </div>
    {busy && <p role="status">正在更新反馈…</p>}
    {error && <p role="alert">{error}</p>}
    {desk && <>
      <p>{desk.channel?'官网和产品介绍页正在接收反馈。':'开启后，访客可从官网和产品介绍页提交反馈，内容仅供本团队管理员查看。'}</p>
      <button disabled={busy} onClick={()=>void refresh(undefined,{path:'channel',data:{channel:desk.channel,enabled:!desk.channel}})}>
        {desk.channel?'暂停接收反馈':'开启官网反馈'}</button>
      {!desk.items.length && <p className="empty">{resolved?'暂无已处理的反馈。':'暂无待处理的反馈。'}</p>}
      {desk.items.map(item=><article className="separated" key={item.id}>
        <h3>{projects.find(p=>p.slug===item.product)?.name??'官网'}</h3>
        <p className="story-body">{item.message}</p>
        <p>编号 {item.id} · {new Date(item.created_at).toLocaleString('zh-CN')}</p>
        <button disabled={busy} onClick={()=>void refresh(undefined,{path:'inbox/'+item.id,data:{resolved:!item.resolved_at}})}>
          {item.resolved_at?'重新打开':'标记为已处理'}</button>
      </article>)}
      {desk.next && <button disabled={busy} onClick={()=>void refresh(desk.next!)}>加载更多反馈</button>}
    </>}
    </>}
  </details>
}
