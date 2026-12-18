import {useEffect,useRef,useState} from 'react'
import {apiRequest,ApiError} from '../api'
import {teamDate,type TeamTask} from '../operations'
import {shift,localTime,type Appointment,type CalendarData,type Profile} from '../hub'
import type {ProjectGroup} from '../work'

const base='/api/operations/'
const today=()=>teamDate(new Date())
const taskLink=(id:string)=>'./apps/operation-agent/?view=team&task='+id+'#task-'+id
const weekdays=['一','二','三','四','五','六','日']
const mondayOffset=(day:string)=>(new Date(day).getUTCDay()+6)%7
function changeMonth(month:string,direction:number){
  const d=new Date(month+'-01')
  d.setUTCMonth(d.getUTCMonth()+direction)
  return d.toISOString().slice(0,7)
}
function initialDate(){
  const date=new URLSearchParams(location.search).get('date')||''
  return /^[1-9]\d{3}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date)?date:today()
}

export function Calendar({user}:{user:Profile}){
  const [selected,choose]=useState(initialDate)
  const [month,move]=useState(selected.slice(0,7))
  const [data,set]=useState<CalendarData>()
  const [editing,edit]=useState<Appointment|null>()
  const [error,fail]=useState('')
  const [busy,lock]=useState(false)
  const ticket=useRef(0)
  const first=month+'-01'
  const start=shift(first,-mondayOffset(first))
  const path=base+'hub/calendar'
  function visit(date:string){
    choose(date);move(date.slice(0,7));edit(undefined)
  }
  useEffect(()=>{
    set(undefined)
    const tick=()=>{if(!document.hidden)void load()}
    tick()
    const timer=setInterval(tick,30000)
    window.addEventListener('focus',tick)
    return ()=>{ticket.current++;clearInterval(timer);window.removeEventListener('focus',tick)}
  },[start])
  async function load(){
    const n=++ticket.current
    try{
      const next=await apiRequest<CalendarData>(path+'?after='+start)
      if(n!==ticket.current)return
      if(next.actorId!==user.id)throw Error('账号已变化，请刷新')
      set(next)
    }catch(e){if(n===ticket.current){fail((e as Error).message);set(undefined)}}
  }
  async function save(body:object,remove=false){
    lock(true);fail('')
    try{
      await apiRequest(path,remove?'DELETE':'POST',{actorId:user.id,...body})
      edit(undefined)
      if('starts' in body)visit(String(body.starts).slice(0,10))
      await load()
    }catch(e){fail((e as Error).message);await load()}finally{lock(false)}
  }
  const days=Array.from({length:42},(_,i)=>shift(start,i))
  function entries(date:string){
    const events=(data?.events??[]).filter(e=>localTime(e.starts).slice(0,10)<=date && localTime(new Date(Date.parse(e.ends)-1).toISOString()).slice(0,10)>=date)
    const tasks=(data?.tasks??[]).filter(t=>t.due===date)
    const reminders=(data?.reminders??[]).filter(r=>r.day===date)
    return {events,tasks,reminders,count:events.length+tasks.length+reminders.length}
  }
  const details=entries(selected)
  return <>
    <div className="toolbar"><h2>{month.replace('-',' 年 ')} 月</h2><div className="controls">
      <button disabled={busy} onClick={()=>visit(changeMonth(month,-1)+'-01')}>上个月</button>
      <button disabled={busy} onClick={()=>visit(today())}>今天</button>
      <button disabled={busy} onClick={()=>visit(changeMonth(month,1)+'-01')}>下个月</button>
    </div></div>
    {error && <p role="alert">{error} <button onClick={()=>{fail('');void load()}}>刷新日程</button></p>}
    <div className="calendar-body">
      <div className="panel">
        <div className="month-grid">
          {weekdays.map(d=><b key={d}>{d}</b>)}
          {days.map(date=>{
            const {events,tasks,reminders,count}=entries(date)
            return <button className="month-day" key={date} aria-pressed={date===selected} disabled={busy} aria-label={date+' · '+count+' 项'}
              data-out={!date.startsWith(month)} data-today={today()===date} onClick={()=>visit(date)}>
              <span>{Number(date.slice(-2))}</span>
              <div className="day-dots">{!!events.length&&<i/>}{!!tasks.length&&<i className="due-dot"/>}{!!reminders.length&&<i className="pet-dot"/>}</div>
              <small>{events[0]?.title||tasks[0]?.title||reminders[0]?.name}</small>
            </button>
          })}
        </div>
        <div className="day-dots legend"><i/>日程<i className="due-dot"/>任务截止<i className="pet-dot"/>宠物提醒</div>
      </div>
      <aside className="panel">
        <div className="section-row"><h3>{selected}</h3><button className="primary" disabled={busy} onClick={()=>edit(null)}>新建日程</button></div>
        <small>上海时间 · {details.count} 项</small>
        {editing!==undefined && <form key={editing?.id||selected} className="separated" onSubmit={e=>{
          e.preventDefault()
          const fields=new FormData(e.currentTarget)
          const shared=fields.has('shared')
          if(shared&&!editing?.shared&&!confirm('将此日程和备注共享给「'+user.team+'」的全部成员？'))return
          void save({...Object.fromEntries(fields),shared,id:editing?.id??crypto.randomUUID(),version:editing?.version??0})
        }}>
          <label>日程标题<input name="title" maxLength={140} defaultValue={editing?.title} required/></label>
          <label>开始时间<input type="datetime-local" name="starts" required defaultValue={editing?localTime(editing.starts):selected+'T09:00'}/></label>
          <label>结束时间<input type="datetime-local" name="ends" required defaultValue={editing?localTime(editing.ends):selected+'T10:00'}/></label>
          <label>备注<textarea name="note" maxLength={1000} defaultValue={editing?.note}/></label>
          <label className="inline"><input type="checkbox" name="shared" defaultChecked={editing?.shared}/>共享给团队</label>
          <div className="controls"><button className="primary" disabled={busy}>保存日程</button><button type="button" disabled={busy} onClick={()=>edit(undefined)}>取消</button>
          {editing && <button type="button" disabled={busy} onClick={()=>{if(confirm('删除此日程？'))void save({id:editing.id,version:editing.version},true)}}>删除日程</button>}</div>
        </form>}
        {!details.count && editing===undefined && <p className="muted separated">当天没有安排。</p>}
        {details.events.map(e=><article className="agenda" key={e.id}><small>{e.shared?'团队 · '+e.name:'私人'}</small><strong>{e.title}</strong>
          <p>{localTime(e.starts).replace('T',' ')} 至 {localTime(e.ends).replace('T',' ')}</p><p>{e.note}</p>
          {e.owner===user.id && <button disabled={busy} onClick={()=>edit(e)}>编辑日程</button>}</article>)}
        {details.tasks.map(t=><a className="agenda deadline" key={t.id} href={taskLink(t.id)}><small>截止 · {t.stage}</small><strong>{t.title} ↗</strong></a>)}
        {details.reminders.map((r,i)=><a className="agenda pet" key={i} href={'./apps/pet-street/?view=care&pet='+r.id}><small>{r.name} · 提醒</small><strong>{r.note} ↗</strong></a>)}
      </aside>
    </div>
  </>
}

type Board={user:{id:string,can_edit:boolean},tasks:TeamTask[],projects:ProjectGroup[],revision:string}
export function Gantt({user}:{user:Profile}){
  const [board,set]=useState<Board>()
  const [project,filter]=useState('')
  const [page,turn]=useState(0)
  const [search,query]=useState('')
  const [start,move]=useState(()=>shift(today(),-mondayOffset(today())))
  const [span,zoom]=useState(14)
  const [editing,edit]=useState<TeamTask>()
  const [error,fail]=useState('')
  const [busy,lock]=useState(false)
  const ticket=useRef(0)
  async function load(){
    const n=++ticket.current
    try{
      const result=await apiRequest<Board>(base+'board')
      if(n!==ticket.current)return
      if(result.user.id!==user.id)throw Error('登录账号已变化，请刷新')
      set(result)
    }catch(e){if(n===ticket.current){set(undefined);edit(undefined);fail((e as Error).message)}}
  }
  useEffect(()=>{
    void load()
    const tick=()=>{if(!document.hidden)void load()}
    window.addEventListener('focus',tick)
    return ()=>{ticket.current++;window.removeEventListener('focus',tick)}
  },[])
  const tasks=(board?.tasks??[]).filter(t=>(!project||(t.project||'none')===project) && (t.title+' '+t.owner).toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>(a.starts||a.due||'z').localeCompare(b.starts||b.due||'z'))
  const pages=Math.max(1,Math.ceil(tasks.length/50))
  const current=Math.min(page,pages-1)
  const end=shift(start,span-1)
  const days=Array.from({length:span},(_,i)=>shift(start,i))
  const date=today()
  async function save(task:TeamTask,starts:string,due:string){
    lock(true);fail('')
    try{
      await apiRequest(base+'tasks/'+task.id,'PATCH',{actorId:user.id,requestId:crypto.randomUUID(),version:task.version,starts,due})
      edit(undefined)
      if(due&&(due<start||(starts||due)>end))move(starts||due)
      await load()
    }catch(e){
      if(e instanceof ApiError && e.status===409){
        fail('任务已更新，请核对最新日期再重新排期。');edit(undefined);await load()
      }else fail((e as Error).message)
    }finally{lock(false)}
  }
  return <>
    <div className="toolbar">
      <div className="controls">
        <input type="search" aria-label="查找排期" placeholder="任务或负责人" value={search} onChange={e=>{query(e.target.value);turn(0)}}/>
        <select aria-label="项目范围" value={project} onChange={e=>{filter(e.target.value);turn(0);edit(undefined)}}>
          <option value="">全部项目</option><option value="none">未分组</option>
          {board?.projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.archived?'（已归档）':''}</option>)}
        </select>
        <button onClick={()=>{fail('');void load()}}>刷新任务</button>
        <a className="text-link" href="./apps/operation-agent/?view=team">团队看板 ↗</a>
      </div>
      <div className="controls">
        <button aria-label="上一周期" onClick={()=>move(shift(start,-span))}>←</button>
        <button onClick={()=>move(shift(date,-mondayOffset(date)))}>本周</button>
        <button aria-label="下一周期" onClick={()=>move(shift(start,span))}>→</button>
        <select aria-label="时间跨度" value={span} onChange={e=>zoom(Number(e.target.value))}><option value="14">两周</option><option value="28">四周</option></select>
      </div>
    </div>
    <div className="section-row"><h2>{start} 至 {end}</h2><small>共 {tasks.length} 项 · {tasks.filter(t=>!t.due).length} 项待排期</small></div>
    {error && <p role="alert">{error}</p>}
    {editing && board?.user.can_edit && <form key={editing.id} className="panel hub-schedule" onSubmit={e=>{
      e.preventDefault();const data=new FormData(e.currentTarget)
      void save(editing,String(data.get('starts')),String(data.get('due')))
    }}>
      <h3>{editing.title}</h3>
      <div className="controls"><label>开始日期<input type="date" name="starts" defaultValue={editing.starts||editing.due||start} required/></label>
      <label>截止日期<input type="date" name="due" defaultValue={editing.due||start} required/></label>
      <button className="primary" disabled={busy}>保存排期</button>
      {editing.due && <button type="button" disabled={busy} onClick={()=>{if(confirm('清空此任务的起止日期？'))void save(editing,'','')}}>清空日期</button>}
      <button type="button" onClick={()=>edit(undefined)}>取消</button></div>
    </form>}
    <div className="timeline-scroll" role="region" aria-label="项目排期" tabIndex={0}>
      <div className="timeline" style={{gridTemplateColumns:'minmax(164px,1fr) repeat('+span+',minmax(43px,1fr))'}}>
        <strong className="timeline-title">任务 / 负责人</strong>
        {days.map(d=><div className="timeline-date" data-today={date===d} key={d}>{d.slice(5)}<small>周{weekdays[mondayOffset(d)]}</small></div>)}
        {tasks.slice(current*50,current*50+50).map((task,i)=>{
          const left=task.starts||task.due
          const show=task.due && left<=end && task.due>=start
          const a=left<start?0:days.indexOf(left)
          const b=task.due>end?span-1:days.indexOf(task.due)
          const label=task.due?left.slice(5)+' 至 '+task.due.slice(5):'待排期'
          return <div className="timeline-row" key={task.id}>
            <div className="timeline-title" style={{gridRow:i+2}}>
              <a href={taskLink(task.id)}>{task.title} ↗</a><small>{task.owner||'待指派'} · {task.stage}</small>
              {board?.user.can_edit && <button disabled={busy} onClick={()=>edit(task)}>调整排期</button>}
            </div>
            {days.map((d,n)=><div key={d} className="day-slot" data-today={d===date} data-rest={mondayOffset(d)>=5} style={{gridRow:i+2,gridColumn:n+2}}/>)}
            {show?<button className="range-bar" data-stage={task.stage} title={task.title+' · '+label} style={{gridRow:i+2,gridColumn:(a+2)+' / '+(b+3)}}
              disabled={!board?.user.can_edit||busy} onClick={()=>edit(task)}>{label}</button>:
              <button className="range-out" style={{gridRow:i+2,gridColumn:'2 / -1'}} disabled={!task.due&&!board?.user.can_edit}
                onClick={()=>task.due?move(left):edit(task)}>{task.due?'定位至 '+left+' →':'待排期'}</button>}
          </div>
        })}
      </div>
    </div>
    {pages>1 && <div className="controls">
      <button disabled={current===0} onClick={()=>turn(current-1)}>上一页</button>
      <span>{current+1} / {pages}</span>
      <button disabled={current===pages-1} onClick={()=>turn(current+1)}>下一页</button>
    </div>}
    {!tasks.length && <p>这个项目暂时没有任务。</p>}
    <div className="day-dots legend"><i/>待处理<i className="due-dot"/>进行中<i className="pet-dot"/>已完成</div>
  </>
}
