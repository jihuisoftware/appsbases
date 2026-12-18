import {useEffect,useState} from 'react'
import type {Note,ProjectGroup} from '../../shared/work'
import {apiRequest} from '../../shared/api'
const base='/api/operations/'
type Actions={busy:boolean,actorId:string,perform:(action:()=>Promise<void>)=>Promise<void>,refresh:()=>Promise<void>}
export function Projects({projects,busy,perform,actorId,refresh}:Actions & {projects:ProjectGroup[]}){
  const [name,setName]=useState('')
  function save(data:object){
    void perform(async()=>{
      await apiRequest(base+'projects','POST',{...data,actorId})
      setName('');await refresh()
    })
  }
  return <details className="panel project-manager"><summary>项目管理 · {projects.filter(p=>!p.archived).length} 个进行中</summary>
    <form onSubmit={e=>{e.preventDefault();save({name,id:crypto.randomUUID()})}}>
      <label>项目名称<input placeholder="例如：春季活动" value={name} onChange={e=>setName(e.target.value)} maxLength={60} required/></label>
      <button disabled={busy||!name.trim()}>新建项目</button>
    </form>
    <small>归档后保留原任务，不再接受新任务。所有项目对本团队可见。</small>
    {projects.map(p=><div className="section-row" key={p.id}>
      <strong>{p.name}{p.archived?' · 已归档':''}</strong>
      <button disabled={busy} onClick={()=>save({...p,archived:!p.archived})}>{p.archived?'恢复项目':'归档项目'}</button>
    </div>)}
  </details>
}
export function Discussion({task,editable,actorId,perform,busy,refresh,count}:Actions & {task:string,editable:boolean,count:number}){
  const [open,toggle]=useState(false)
  const [notes,setNotes]=useState<Note[]>([])
  const [error,fail]=useState('')
  const [content,setContent]=useState('')
  const [id,renew]=useState(()=>crypto.randomUUID())
  const path=base+'tasks/'+task+'/comments'
  useEffect(()=>{
    if(!open)return
    let live=true
    fail('')
    void apiRequest<Note[]>(path).then(data=>{if(live)setNotes(data)}).catch(e=>{if(live)fail(e.message)})
    return ()=>{live=false}
  },[path,open,count,id])
  return <div className="discussion">
    <button aria-expanded={open} onClick={()=>toggle(!open)}>{open?'收起评论':'评论 '+count}</button>
    {open && <div>
      {editable && <form onSubmit={e=>{
        e.preventDefault()
        void perform(async()=>{
          await apiRequest(path,'POST',{actorId,id,content})
          setContent('');renew(crypto.randomUUID());await refresh()
        })
      }}>
        <label>评论内容<textarea disabled={busy} rows={2} value={content} maxLength={1000} onChange={e=>{setContent(e.target.value);renew(crypto.randomUUID())}}/></label>
        <button disabled={busy||!content.trim()}>发表评论</button>
      </form>}
      {error && <p role="alert">{error}</p>}
      {notes.map(note=><div key={note.id}><small>{note.name} · {new Date(note.created_at).toLocaleString('zh-CN')}</small><p>{note.content}</p></div>)}
      {count>100 && <small>显示最近 100 条</small>}
    </div>}
  </div>
}
