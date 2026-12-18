import {Discussion,Projects} from './Collaboration'
import {priorities,type ProjectGroup} from '../../shared/work'
import {inDirectory} from '../../shared/ui'
import {Briefs} from '../../shared/Briefs'
import { AccountForm } from '../../shared/AccountForm'
import { TaskImport } from './TaskImport'
import {FeedbackInbox} from './FeedbackInbox'
import { ApiError, apiRequest } from '../../shared/api'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {isOverdue,stages,teamDate,type TeamTask,type Stage,type TaskHistory,type TeamReport} from '../../shared/operations'
import {TaskEditor,HistoryPanel,ReportPanel,memberName,type Member} from './TeamTasks'

type Board = {projects:ProjectGroup[],user:{id:string,team_id:string,display_name:string,admin:boolean,can_edit:boolean},team:string,editorial:boolean,members:Member[],tasks:TeamTask[],revision:string}
type Edit={original:TeamTask,initialStage?:Stage}
function request<T>(path:string, method='GET', body?:object) {
  return apiRequest<T>('/api/operations'+path,method,body)
}
function fields(form: HTMLFormElement) {
  return Object.fromEntries(new FormData(form).entries()) as Record<string,string>
}

export function TeamBoard() {
  const [board,setBoard] = useState<Board | null>(null)
  const [ready,setReady] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [invite,setInvite] = useState('')
  const [passwordOpen,setPasswordOpen]=useState(false)
  const [create,setCreate] = useState(false)
  const [importing,setImporting] = useState(false)
  const [report,setReport]=useState<TeamReport|null>(null)
  const [reportStale,setReportStale]=useState(false)
  const [history,setHistory]=useState<{task:TeamTask,rows:TaskHistory[]}|null>(null)
  const [edit,setEdit]=useState<Edit|null>(null)
  const [project,group]=useState('')
  const [priority,rank]=useState('')
  const [query,setQuery]=useState('')
  const [owner,setOwner]=useState('')
  const [deadline,setDeadline]=useState('')
  const [notice,setNotice]=useState('')
  const [syncError,setSyncError]=useState(false)
  const [date,setDate]=useState(()=>teamDate(new Date()))
  const [dragOver,setDragOver]=useState<Stage|null>(null)
  const dragging=useRef<TeamTask|null>(null)
  const focusTarget=useRef('')
  const search=useRef<HTMLInputElement>(null)
  const retryKeys=useRef(new Map<string,{payload:string,id:string}>())
  const pending=useRef(false)
  const account=useRef('')
  const revision=useRef('')
  const sequence=useRef(0)
  const syncing=useRef(false)

  function clearPrivate(){
    setPasswordOpen(false);setBoard(null);setHistory(null);setInvite('');setReport(null);setCreate(false);setImporting(false)
    group('');rank('');setEdit(null);setQuery('');setOwner('');setDeadline('');setNotice('');retryKeys.current.clear()
    account.current='';revision.current='';dragging.current=null;focusTarget.current='';setSyncError(false)
    sequence.current++
  }
  async function load(background=false){
    const ticket=++sequence.current
    try{
      const suffix=background && revision.current?'?after='+revision.current:''
      const next=await request<Board|{unchanged:true}>('/board'+suffix)
      if(ticket!==sequence.current)return
      setSyncError(false)
      if('unchanged' in next)return
      if(account.current && account.current!==next.user.id)clearPrivate()
      if(!account.current){
        const target=new URLSearchParams(location.search).get('task')
        if(target && next.tasks.some(t=>t.id===target))focusTarget.current=target
      }
      account.current=next.user.id
      revision.current=next.revision
      if(!next.user.can_edit){setEdit(null);setCreate(false);setImporting(false)}
      setBoard(next)
      if(background)setReportStale(true)
      else setReport(null)
      setHistory(null)
      if(background)setNotice('团队看板已更新')
      setDate(teamDate(new Date()))
    }catch(e){
      if(ticket!==sequence.current)return
      if(e instanceof ApiError && e.status===401)clearPrivate()
      else if(background)setSyncError(true)
      else throw e
    }finally{setReady(true)}
  }
  useEffect(()=>{
    void load().catch(e=>setError(e.message))
    async function tick(){
      setDate(teamDate(new Date()))
      if(document.hidden || !account.current || pending.current || syncing.current || dragging.current)return
      syncing.current=true
      try{await load(true)}finally{syncing.current=false}
    }
    const timer=window.setInterval(tick,30000)
    document.addEventListener('visibilitychange',tick)
    window.addEventListener('online',tick)
    return ()=>{
      sequence.current++
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',tick)
      window.removeEventListener('online',tick)
    }
  },[])
  useLayoutEffect(()=>{
    if(!focusTarget.current || edit || busy)return
    const target=document.getElementById('task-'+focusTarget.current)??search.current
    target?.focus()
    focusTarget.current=''
  },[edit,busy,history,board])
  function returnToCard(id:string){
    focusTarget.current=id
  }
  async function perform(action:()=>Promise<void>){
    if(pending.current)return
    sequence.current++
    pending.current=true;setBusy(true);setError('');setNotice('')
    try{await action()}
    catch(e){
      setError(e instanceof Error?e.message:'操作失败，请重试')
      if(e instanceof ApiError && e.status===401)clearPrivate()
      if(e instanceof ApiError && (e.status===409 || e.status===403))await load().catch(()=>{})
    }finally{pending.current=false;setBusy(false)}
  }
  async function saveTask(data:object,task?:TeamTask,initialStage?:Stage){
    const path=task?'/tasks/'+task.id:'/tasks'
    const payload=JSON.stringify([account.current,path,data])
    const previous=retryKeys.current.get(path)
    const requestId=previous?.payload===payload?previous.id:crypto.randomUUID()
    retryKeys.current.set(path,{payload,id:requestId})
    const actorId=account.current
    try{
      const result=await request<{id:string}>(path,task?'PATCH':'POST',{...data,actorId,requestId})
      await load()
      if(account.current!==actorId)return
      retryKeys.current.delete(path)
      setEdit(null)
      if(!task)setCreate(false)
      setNotice(initialStage?'已移至'+initialStage:task?'任务已更新':'任务已创建')
      returnToCard(result.id)
    }catch(e){
      if(task && e instanceof ApiError && e.status===409 && e.latest){
        const latest=e.latest as TeamTask
        setBoard(previous=>previous && {...previous,tasks:previous.tasks.map(row=>row.id===task.id?latest:row)})
        setEdit(current=>current??{original:task,initialStage})
        setReport(null)
      }
      throw e
    }
  }
  function move(task:TeamTask,stage:Stage){
    if(stage!==task.stage)void perform(()=>saveTask({stage,version:task.version},task,stage))
  }
  async function generateReport(){
    const next=await request<TeamReport & {actorId:string}>('/report')
    if(next.actorId!==account.current){await load();return}
    setReportStale(false)
    setReport(next)
  }

  if(!ready)return <p role="status">正在连接团队服务…</p>
  const alert=error && <p role="alert">{error}</p>
  if(!board)return <>{notice && <p role="status">{notice}</p>}{alert}<AccountForm onSignedIn={load}/></>
  const latest=edit && board.tasks.find(t=>t.id===edit.original.id)
  const editable=board.user.can_edit
  const keyword=query.trim().toLowerCase()
  const visible=board.tasks.filter(task=>{
    if(project && (task.project||'none')!==project)return false
    if(priority && task.priority!==priority)return false
    if(keyword && ![task.title,task.owner].some(text=>text.toLowerCase().includes(keyword)))return false
    if(owner && (task.assignee||'none')!==owner)return false
    if(deadline==='overdue')return isOverdue(task,date)
    if(deadline==='today')return task.due===date && task.stage!=='已完成'
    if(deadline==='unset')return !task.due
    return true
  })
  const filtered=!!(project || priority || keyword || owner || deadline)
  function clearFilters(){group('');rank('');setQuery('');setOwner('');setDeadline('');search.current?.focus()}
  return <section className="team-board">
    <div className="toolbar"><div><h2>{board.team}</h2><p>{board.user.display_name} · {editable?'可编辑':'只读'}</p></div>
      <div className="controls">
        {inDirectory && <a className="button" href="../../?view=gantt">项目甘特图</a>}
        {board.user.admin && inDirectory && <a className="button" href="../../?view=admin">管理后台</a>}
        <button disabled={busy} onClick={()=>void perform(load)}>刷新看板</button>
        <button disabled={busy} onClick={()=>void perform(generateReport)}>{report?'更新团队简报':'生成团队简报'}</button>
        {report && <button onClick={()=>setReport(null)}>收起简报</button>}
        {editable && <button disabled={busy} aria-expanded={importing} onClick={()=>setImporting(!importing)}>导入本机任务</button>}
        {editable && <button disabled={busy} className="primary" onClick={()=>setCreate(!create)}>{create?'取消新建':'新建团队任务'}</button>}
        <button disabled={busy} aria-expanded={passwordOpen} onClick={()=>{setError('');setPasswordOpen(!passwordOpen)}}>{passwordOpen?'取消改密':'修改密码'}</button>
        <button disabled={busy} onClick={()=>void perform(async()=>{await request('/logout','POST',{});clearPrivate()})}>退出登录</button>
      </div>
    </div>
    {!edit && alert}
    {syncError && <p role="status">自动刷新暂时失败，正在显示上次读取的看板。连接恢复后会重试。</p>}
    <p role="status">{notice}</p>
    {editable && <Projects key={'projects-'+board.user.id} actorId={board.user.id} projects={board.projects} busy={busy} perform={perform} refresh={load}/>}
    <Briefs key={'brief-'+board.user.id} actorId={board.user.id}/>
    {passwordOpen && <form className="editor panel" onSubmit={e=>{
      e.preventDefault()
      const {currentPassword,newPassword,repeat}=fields(e.currentTarget)
      if(newPassword!==repeat){setError('两次输入的新密码不一致');return}
      void perform(async()=>{
        await request('/password','POST',{actorId:board.user.id,currentPassword,newPassword})
        clearPrivate()
        setNotice('密码已更新，所有设备已退出。请使用新密码登录。')
      })
    }}>
      <h3>修改密码</h3>
      <p>更改后所有设备都需要重新登录，请先保存未提交的内容。</p>
      <label>原密码<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={256}/></label>
      <label>新密码（至少 12 位）<input name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={256}/></label>
      <label>确认新密码<input name="repeat" type="password" autoComplete="new-password" required minLength={12} maxLength={256}/></label>
      <button className="primary" disabled={busy}>更新密码并退出</button>
    </form>}
    {importing && editable && <TaskImport key={'imports-'+board.user.id} user={board.user} team={board.team} members={board.members}
      tasks={board.tasks} busy={busy} perform={perform} refresh={load} close={()=>setImporting(false)}/>}
    {create && editable && <form className="editor panel" onSubmit={e=>{
      e.preventDefault()
      const data=fields(e.currentTarget)
      void perform(()=>saveTask(data))
    }}><label>任务名称<input disabled={busy} name="title" autoFocus maxLength={140} required/></label>
      <div className="form-grid"><label>负责人<select disabled={busy} name="assignee"><option value="">待指派</option>
        {board.members.filter(m=>m.can_edit && !m.disabled).map(m=><option key={m.id} value={m.id}>{memberName(board.members,m.id)}</option>)}</select></label>
      <label>截止日期<input disabled={busy} type="date" name="due"/></label></div>
      <div className="form-grid">
        <label>所属项目<select disabled={busy} name="project" defaultValue={board.projects.some(p=>p.id===project&&!p.archived)?project:''}><option value="">未分组</option>
          {board.projects.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>优先级<select disabled={busy} name="priority" defaultValue={priority||'普通'}>{priorities.map(v=><option key={v}>{v}</option>)}</select></label>
      </div>
      <label>开始日期<input disabled={busy} type="date" name="starts"/></label>
      <button className="primary" disabled={busy}>保存团队任务</button>
    </form>}
    {report && <ReportPanel key={report.generatedAt} report={report} stale={reportStale || date!==report.date}/>}
    <div className="task-filters">
      <label>搜索任务或负责人<input ref={search} type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label>负责人筛选<select value={owner} onChange={e=>setOwner(e.target.value)}>
        <option value="">全部负责人</option><option value="none">待指派</option>
        {board.members.map(m=><option key={m.id} value={m.id}>{memberName(board.members,m.id)}</option>)}
      </select></label>
      <label>截止日期筛选<select value={deadline} onChange={e=>setDeadline(e.target.value)}>
        <option value="">全部日期</option><option value="overdue">已逾期</option>
        <option value="today">今天到期且未完成</option><option value="unset">未设截止日</option>
      </select></label>
      <label>项目筛选<select value={project} onChange={e=>group(e.target.value)}>
        <option value="">全部项目</option><option value="none">未分组</option>
        {board.projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.archived?'（已归档）':''}</option>)}
      </select></label>
      <label>优先级筛选<select value={priority} onChange={e=>rank(e.target.value)}>
        <option value="">全部级别</option>{priorities.map(v=><option key={v}>{v}</option>)}
      </select></label>
      {filtered && <button onClick={clearFilters}>清除筛选</button>}
    </div>
    <p role="status">{filtered?'匹配 '+visible.length+' 项，共 '+board.tasks.length+' 项':'共 '+board.tasks.length+' 项'} · 上海日期 {date}</p>
    {edit && latest && editable && <TaskEditor projects={board.projects} original={edit.original} latest={latest} initialStage={edit.initialStage}
      members={board.members} busy={busy} error={error}
      save={(data,version)=>void perform(()=>saveTask({...data,version},latest))}
      clearError={()=>setError('')} close={()=>{setEdit(null);setError('');returnToCard(latest.id)}}/>}
    {history && <HistoryPanel projects={board.projects} title={history.task.title} members={board.members} rows={history.rows}
      close={()=>{setHistory(null);returnToCard(history.task.id)}}/>}
    {!visible.length && <p className="empty">{filtered?'当前条件下没有任务':editable?'点击“新建团队任务”创建第一项任务。':'暂无团队任务。'}</p>}
    <div className="board">{stages.map((stage,i)=>{
      const tasks=visible.filter(t=>t.stage===stage)
      return <section key={stage} className={'lane lane-'+i+(dragOver===stage?' drag-over':'')}
        onDragOver={e=>{if(dragging.current && editable && !busy){e.preventDefault();setDragOver(stage)}}}
        onDrop={e=>{
          const task=dragging.current
          if(!task || busy || !editable)return
          e.preventDefault();dragging.current=null;setDragOver(null);move(task,stage)
        }}>
        <div className="section-row"><h3>{stage}</h3><span>{tasks.length}</span></div>
        {tasks.map(t=><article className="task" key={board.user.id+t.id} draggable={editable && !busy}
          onDragStart={e=>{dragging.current=t;e.dataTransfer.setData('application/x-appsbases-task',t.id)}}
          onDragEnd={()=>{dragging.current=null;setDragOver(null)}}>
          <div className="task-meta"><span data-level={t.priority}>{t.priority}</span>{board.projects.find(p=>p.id===t.project)?.name}</div>
          {editable?<button className="task-title" id={'task-'+t.id} disabled={busy} onClick={()=>{setError('');setEdit({original:t})}}>{t.title}</button>:<h3>{t.title}</h3>}
          <p>{memberName(board.members,t.assignee)} · {t.starts && t.starts+' 至 '}{t.due?<time dateTime={t.due} className={isOverdue(t,date)?'late':''}>{isOverdue(t,date)&&'逾期 · '}{t.due}</time>:'未设截止日'}</p>
          {t.original_owner && <p>导入时的负责人：{t.original_owner}</p>}
          <div className="controls">
            {editable && <select aria-label={t.title+'状态'} value={t.stage} disabled={busy} onChange={e=>move(t,e.target.value as Stage)}>
              {stages.map(s=><option key={s}>{s}</option>)}</select>}
            <button id={editable?undefined:'task-'+t.id} disabled={busy} onClick={()=>void perform(async()=>{
              const rows=await request<TaskHistory[]>('/tasks/'+t.id+'/history')
              setHistory({task:t,rows})
            })}>查看历史</button>
          </div>
          <div className="task-bottom">
            <Discussion editable={editable} task={t.id} count={t.comments} actorId={board.user.id} perform={perform} busy={busy} refresh={load}/>
            {inDirectory && <a href={'../orange-agent/?view=hosted&split='+t.id} className="text-link">AI 拆解 ↗</a>}
          </div>
        </article>)}
      </section>
    })}</div>
    {board.editorial && board.user.admin && <FeedbackInbox key={board.user.id} actor={board.user.id}/>}
    {board.user.admin && <details className="panel separated"><summary>团队成员与邀请</summary><form className="separated" onSubmit={e=>{
      e.preventDefault(); const data=fields(e.currentTarget)
      void perform(async()=>{const result=await request<{invite:string}>('/invitations','POST',{actorId:board.user.id,canEdit:data.role==='member'});setInvite(result.invite)})
    }}><label>邀请身份<select name="role"><option value="supervisor">主管（只读）</option><option value="member">成员（可编辑）</option></select></label><button disabled={busy}>生成一次性邀请码</button></form>
    {invite && <label>邀请码（24 小时内有效）<input readOnly value={invite} onFocus={e=>e.currentTarget.select()}/></label>}
    <ul className="member-list">{board.members.map(m=><li key={m.id}><strong>{memberName(board.members,m.id)}</strong>
    <span>{m.admin ? '管理员' : m.can_edit ? '可编辑' : '只读'}</span> {!m.admin && !m.disabled && <button disabled={busy} onClick={()=>perform(async()=>{
      await request('/members/'+m.id,'PATCH',{actorId:board.user.id,version:m.access_version,canEdit:!m.can_edit});await load()
    })}>{m.can_edit ? '撤销编辑权' : '授予编辑权'}</button>}
    {board.editorial && !m.disabled && <label>作品权限<select value={m.editorial_role} disabled={busy} onChange={e=>{
      const role=e.target.value;void perform(async()=>{await request('/members/'+m.id+'/editorial','PATCH',{actorId:board.user.id,version:m.access_version,role});await load()})
    }}><option value="none">无</option><option value="editor">编辑者</option><option value="publisher">发布负责人</option></select></label>}
    {!m.admin && <button disabled={busy} onClick={()=>{
      const action=m.disabled?'恢复':'停用'
      const effect=m.disabled?'成员将可按原权限重新登录。':'所有设备将退出，原任务和档案保留。'
      if(!window.confirm(action+'成员「'+memberName(board.members,m.id)+'」？'+effect))return
      void perform(async()=>{
        await request('/members/'+m.id+'/status','PATCH',{actorId:board.user.id,version:m.access_version,disabled:!m.disabled})
        await load()
        setNotice('已'+action+'成员 '+m.name)
      })
    }}>{m.disabled?'恢复成员':'停用成员'}</button>}
    </li>)}</ul></details>}
  </section>
}
