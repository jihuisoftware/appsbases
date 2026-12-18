import {useEffect,useRef,useState} from 'react'
import {projects,type Project} from './projects'
import {apiRequest} from './api'

export function FeedbackForm({initial='portal'}:{initial?:Project['slug']|'portal'}){
  const [channel,setChannel]=useState<string|null>(null)
  const [product,setProduct]=useState<string>(initial)
  const [message,setMessage]=useState('')
  const [receipt,setReceipt]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const pending=useRef<{key:string,id:string}|null>(null)
  useEffect(()=>{
    const cancel=new AbortController()
    void fetch('/api/feedback/',{credentials:'omit',cache:'no-store',signal:cancel.signal})
      .then(async response=>{
        if(!response.ok)return
        const data=await response.json()
        if(!cancel.signal.aborted && typeof data.channel==='string')setChannel(data.channel)
      }).catch(()=>{})
    return ()=>cancel.abort()
  },[])
  if(!channel)return null
  async function send(){
    if(busy || !message.trim())return
    setBusy(true);setError('')
    const key=JSON.stringify([product,message.trim()])
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()}
    try{
      const result=await apiRequest<{id:string}>('/api/feedback/','POST',{channel,requestId:pending.current.id,product,message:message.trim()})
      setReceipt(result.id);setMessage('');pending.current=null
    }catch(e){setError(e instanceof Error?e.message:'暂时无法提交，请重试')}
    finally{setBusy(false)}
  }
  return <details className="feedback-form"><summary>向台州集汇软件反馈问题</summary>
    {receipt?<div><p role="status">反馈已收到。编号 {receipt}</p><button onClick={()=>setReceipt('')}>再写一条</button></div>:
      <form onSubmit={e=>{e.preventDefault();void send()}}>
        <label>对应产品<select disabled={busy} value={product} onChange={e=>setProduct(e.target.value)}>
          <option value="portal">官网</option>{projects.map(p=><option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select></label>
        <label>问题描述<textarea disabled={busy} rows={4} maxLength={1500} required value={message} onChange={e=>setMessage(e.target.value)}
          placeholder="请说明操作步骤、预期结果和实际情况。" aria-describedby="feedback-help"/></label>
        <p id="feedback-help">反馈保存在站点数据库中，由维护团队管理员查看。请勿填写密码、联系方式或私人记录。</p>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy || !message.trim()}>{busy?'正在提交…':'提交反馈'}</button>
      </form>}
  </details>
}
