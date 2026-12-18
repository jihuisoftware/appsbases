import {priorities,type ProjectGroup} from '../../shared/work'
import {useEffect,useRef,useState} from 'react'
import {stages,type TaskHistory,type TeamTask,type TeamReport,type Stage} from '../../shared/operations'
import './team.css'

export type Member={id:string,name:string,can_edit:boolean,admin:boolean,editorial_role:string,disabled:boolean,access_version:number}
type Draft=Pick<TeamTask,'title'|'assignee'|'due'|'stage'|'project'|'priority'|'starts'>
const labels={title:'任务名称',assignee:'负责人',due:'截止日期',stage:'状态',project:'所属项目',priority:'优先级',starts:'开始日期'}
const keys=Object.keys(labels) as (keyof Draft)[]

export function memberName(members:Member[],id:string){
  if(!id)return '待指派'
  const member=members.find(person=>person.id===id)
  if(!member)return '原成员'
  const duplicate=members.some(other=>other.id!==id && other.name===member.name)
  return (duplicate?member.name+' · '+id.slice(-8):member.name)+(member.disabled?'（已停用）':'')
}

export function TaskEditor({projects,original,latest,initialStage,members,busy,error,save,close,clearError}:{
  projects:ProjectGroup[],original:TeamTask,latest:TeamTask,initialStage?:Stage,members:Member[],busy:boolean,error:string,
  save:(data:Draft,version:number)=>void,close:()=>void,clearError:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [base,setBase]=useState(original)
  const [draft,setDraft]=useState<Draft>({
    starts:original.starts,project:original.project,priority:original.priority,title:original.title,stage:initialStage??original.stage,due:original.due,assignee:original.assignee
  })
  const [choices,choose]=useState<Record<string,string>>({})
  useEffect(()=>choose({}),[latest.version])
  const changed=keys.filter(key=>base[key]!==draft[key])
  const remote=keys.filter(key=>base[key]!==latest[key])
  const conflict=latest.version!==base.version
  const disputed=remote.filter(key=>changed.includes(key) && draft[key]!==latest[key])
  const eligible=members.filter(m=>m.can_edit && !m.disabled || m.id===draft.assignee)
  const invalidOwner=draft.assignee && draft.assignee!==base.assignee && !members.some(m=>m.id===draft.assignee && m.can_edit && !m.disabled)
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    const target=dialog.current?.querySelector<HTMLElement>(conflict?'.task-conflict h3':'input')
    target?.focus()
  },[conflict,busy])
  function value(key:keyof Draft,row:Draft){
    if(key==='project')return projects.find(p=>p.id===row.project)?.name||'未分组'
    if(key==='assignee')return memberName(members,row.assignee)
    return row[key]||(key==='starts'?'未设开始日':'未设截止日')
  }
  function reconcile(){
    const next={...draft}
    for(const key of remote){
      if(!changed.includes(key) || choices[key]==='server')Object.assign(next,{[key]:latest[key]})
    }
    setDraft(next)
    setBase(latest)
    clearError()
    choose({})
  }
  return <dialog className="task-dialog" ref={dialog} aria-labelledby="edit-heading" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={e=>{
      e.preventDefault()
      if(!busy && !conflict && !invalidOwner && draft.title.trim())save({...draft,title:draft.title.trim()},base.version)
    }}>
      <div className="section-row"><h2 id="edit-heading">编辑团队任务</h2><span>版本 {base.version}</span></div>
      <fieldset disabled={busy || conflict}>
        <label>任务名称<input required value={draft.title} maxLength={140} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <div className="form-grid"><label>负责人<select value={draft.assignee} onChange={e=>setDraft({...draft,assignee:e.target.value})}>
          <option value="">待指派</option>
          {eligible.map(m=><option key={m.id} value={m.id} disabled={!m.can_edit || m.disabled}>{memberName(members,m.id)}{!m.disabled && !m.can_edit?'（已转只读）':''}</option>)}
        </select></label>
        <label>截止日期<input type="date" value={draft.due} onChange={e=>setDraft({...draft,due:e.target.value})}/></label></div>
        <label>开始日期<input type="date" value={draft.starts} max={draft.due||undefined} onChange={e=>setDraft({...draft,starts:e.target.value})}/></label>
        <label>状态<select value={draft.stage} onChange={e=>setDraft({...draft,stage:e.target.value as Stage})}>
          {stages.map(stage=><option key={stage}>{stage}</option>)}
        </select></label>
        <div className="form-grid">
          <label>所属项目<select value={draft.project} onChange={e=>setDraft({...draft,project:e.target.value})}>
            <option value="">未分组</option>
            {projects.filter(p=>!p.archived || p.id===draft.project || p.id===base.project).map(p=><option key={p.id} value={p.id}>{p.name}{p.archived?'（已归档）':''}</option>)}
          </select></label>
          <label>优先级<select value={draft.priority} onChange={e=>setDraft({...draft,priority:e.target.value})}>{priorities.map(v=><option key={v}>{v}</option>)}</select></label>
        </div>
      </fieldset>
      {error && !conflict && <p role="alert">{error}</p>}
      {invalidOwner && <p role="alert">这位成员已转为只读，请另选负责人。</p>}
      {conflict && <section className="task-conflict">
        <h3 role="alert" tabIndex={-1}>这项任务刚被更新，请比较两个版本</h3>
        {keys.filter(key=>changed.includes(key)||remote.includes(key)).map(key=><div key={key}>
          <strong>{labels[key]}</strong>
          <p>原值 · {value(key,base)}</p>
          <p>最新版本 {latest.version} · {value(key,latest)}</p>
          <p>我的输入 · {value(key,draft)}</p>
          {disputed.includes(key) && <label>选择要保留的{labels[key]}
            <select value={choices[key]??''} onChange={e=>choose({...choices,[key]:e.target.value})}>
              <option value="">请选择</option><option value="server">采用最新值</option><option value="mine">保留我的输入</option>
            </select></label>}
        </div>)}
        <button type="button" disabled={busy || disputed.some(key=>!choices[key])} onClick={reconcile}>合并到编辑框</button>
      </section>}
      <div className="controls">
        <button className="primary" disabled={busy || conflict || !!invalidOwner || !draft.title.trim() || !changed.length}>保存更改</button>
        <button type="button" disabled={busy} onClick={close}>取消</button>
      </div>
    </form>
  </dialog>
}

function historyValue(row:NonNullable<TaskHistory['after']>,key:keyof Draft,members:Member[],projects:ProjectGroup[]){
  if(key==='project')return projects.find(p=>p.id===row.project)?.name||'未分组'
  if(key==='priority')return row.priority||'普通'
  if(key==='assignee')return row.assignee?(row.owner||memberName(members,row.assignee))+' · '+row.assignee.slice(-8):'待指派'
  return row[key]||(key==='starts'?'未设开始日':'未设截止日')
}

export function HistoryPanel({title,rows,members,projects,close}:{projects:ProjectGroup[],title:string,rows:TaskHistory[],members:Member[],close:()=>void}){
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>heading.current?.focus(),[rows])
  return <section className="panel task-history">
    <div className="section-row"><h3 ref={heading} tabIndex={-1}>{title} · 变更历史</h3><button onClick={close}>关闭历史</button></div>
    <ol>{rows.map(event=>{
      const {before,after}=event
      return <li key={event.version}>
        <strong>版本 {event.version} · {event.actor} · {event.action==='create'?'创建':event.action==='import'?'从本机导入':'更新'}</strong>
        <time dateTime={event.time}>{new Date(event.time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}（上海时间）</time>
        {after?keys.filter(key=>key in after && (!before||after[key]!==before[key])).map(key=><p key={key}>
          {labels[key]} · {before && historyValue(before,key,members,projects)+' → '}{historyValue(after,key,members,projects)}
        </p>):<p>状态 · {event.stage}</p>}
      </li>
    })}</ol>
  </section>
}

export function ReportPanel({report,stale}:{report:TeamReport,stale:boolean}){
  const [notice,setNotice]=useState('')
  const [manual,setManual]=useState('')
  async function copy(text:string){
    try{
      await navigator.clipboard.writeText(text)
      setNotice('已复制');setManual('')
    }catch{
      setNotice('请选中下方文字复制');setManual(text)
    }
  }
  return <section className="panel report">
    <div className="section-row"><h3>团队简报</h3>
      <div className="controls"><button onClick={()=>void copy(report.text)}>复制全部</button>
        <button onClick={()=>void copy(report.unfinished)}>复制未完成项</button></div>
    </div>
    {stale && <p role="status">看板或日期已变化。点击“更新团队简报”可重新生成。</p>}
    <p role="status">{notice}</p>
    {manual && <textarea readOnly aria-label="手动复制简报" rows={5} value={manual} onFocus={e=>e.target.select()}/>}
    <pre>{report.text}</pre>
  </section>
}
