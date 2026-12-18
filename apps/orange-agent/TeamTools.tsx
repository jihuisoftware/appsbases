import {useState,useEffect} from 'react'
import {apiRequest} from '../../shared/api'
import {Briefs} from '../../shared/Briefs'
import {teamDate,isOverdue,type TeamTask} from '../../shared/operations'
import type {ProjectGroup,Attachment} from '../../shared/work'

type Board={user:{id:string,can_edit:boolean},team:string,projects:ProjectGroup[],tasks:TeamTask[]}
const base='/api/operations/'
async function load(owner:string){
  const board=await apiRequest<Board>(base+'board')
  if(board.user.id!==owner)throw Error('账号已变化，请刷新对话')
  return board
}
function line(task:TeamTask,board:Board){
  return [board.projects.find(p=>p.id===task.project)?.name,task.title,task.owner||'待指派',task.stage,task.priority,task.due].filter(Boolean).join(' · ')
}

export function TeamTools({owner,attach}:{owner:string,attach:(a:Attachment,prompt:string)=>void}){
  const [board,setBoard]=useState<Board>()
  const [error,fail]=useState('')
  const [query,search]=useState('')
  const [filter,select]=useState('pending')
  const [open,expand]=useState(false)
  function split(task:TeamTask,data:Board){
    attach({name:'任务 · '+task.title.slice(0,60),content:line(task,data)},
      '请将这项任务拆成 3 至 8 个独立、可执行的步骤。只输出有序列表，每行一个任务，每项不超过 100 字。')
  }
  function report(text:string){
    attach({name:'团队运营报告.md',content:text},'请根据这份报告整理出已完成事项、风险、下一步及负责人。保持日期和数字准确，不补充未提供的事实。')
  }
  useEffect(()=>{
    const url=new URL(location.href)
    const task=url.searchParams.get('split'),period=url.searchParams.get('brief')
    if(!task && !/^(day|week)(?:\/\d{4}-\d{2}-\d{2})?$/.test(period??''))return
    let active=true
    async function prepare(){
      if(task){
        const data=await load(owner)
        if(!active)return
        const target=data.tasks.find(t=>t.id===task)
        if(!target)throw Error('该任务不存在或不可见')
        setBoard(data);split(target,data)
      }else{
        const route=period!.includes('/')?'archive?after='+encodeURIComponent(period!):period
        const result=await apiRequest<{actorId:string,text?:string,content?:string}>(base+'brief/'+route)
        if(!active)return
        if(result.actorId!==owner)throw Error('账号已切换')
        report(result.text??result.content??'')
      }
      url.searchParams.delete('split');url.searchParams.delete('brief')
      history.replaceState(history.state,'',url)
    }
    void prepare().catch(e=>{if(active)fail(e.message)})
    return ()=>{active=false}
  },[owner])
  const today=teamDate(new Date())
  const matches=board?.tasks.filter(t=>line(t,board).toLowerCase().includes(query.trim().toLowerCase())
    && (filter==='all' || (t.stage!=='已完成' && (filter==='pending' || (filter==='today'?t.due===today:isOverdue(t,today))))))
  return <details open={open} onToggle={e=>expand(e.currentTarget.open)}><summary>运营助手 · 查询任务、拆解、日报与周报</summary>
    <p>查询只读取当前团队。核对引用的材料后再发送。</p>
    <button onClick={async()=>{try{fail('');setBoard(await load(owner))}catch(e){setBoard(undefined);fail((e as Error).message)}}}>{board?'刷新任务':'查询团队任务'}</button>
    {error && <p role="alert">{error}</p>}
    {board && matches && <>
      <div className="form-grid"><label>搜索任务、项目或成员<input value={query} onChange={e=>search(e.target.value)}/></label>
      <label>范围<select value={filter} onChange={e=>select(e.target.value)}>
        <option value="pending">未完成</option><option value="today">今日到期未完成</option><option value="late">逾期</option><option value="all">全部</option>
      </select></label></div>
      <p>{board.team} · 上海日期 {today} · 共 {matches.length} 项{matches.length>30?'，显示前 30 项':''}</p>
      <div className="source-list">{matches.slice(0,30).map(t=><div key={t.id}>
        <span>{line(t,board)}</span><button onClick={()=>split(t,board)}>拆解任务</button>
      </div>)}</div>
      {!!matches.length && <button onClick={()=>attach({name:'团队任务.txt',content:matches.slice(0,30).map(t=>line(t,board)).join('\n')},'请根据这些任务按优先级给出跟进建议。')}>引用显示的任务</button>}
    </>}
    <Briefs actorId={owner} insert={report}/>
  </details>
}

async function stepId(run:string,index:number){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('task/'+run+'/'+index))
  const hex=Array.from(new Uint8Array(hash).slice(0,16),v=>v.toString(16).padStart(2,'0')).join('')
  return [hex.slice(0,8),hex.slice(8,12),'5'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20)].join('-')
}

export function CreateTasks({owner,answer,run}:{owner:string,answer:string,run:string}){
  const [board,set]=useState<Board>()
  const [busy,lock]=useState(false)
  const [error,fail]=useState('')
  const [rows,update]=useState<{id:string,title:string,checked:boolean,done:boolean}[]>([])
  const [project,choose]=useState('')
  async function prepare(){
    lock(true);fail('')
    try{
      const data=await load(owner)
      if(!data.user.can_edit)throw Error('当前账号仅可读取任务')
      const titles=answer.split('\n').map(s=>s.match(/^\s*(?:[-*+]\s+|\d+[.)、]\s*)(.+)$/)?.[1]?.replaceAll('**','').trim()).filter((s):s is string=>!!s)
      if(!titles.length)throw Error('暂未找到列表，请让模型每行输出一个编号任务。')
      update(await Promise.all(titles.slice(0,12).map(async(title,i)=>({title,id:await stepId(run,i),checked:false,done:false}))))
      set(data)
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  async function save(){
    lock(true);fail('')
    try{
      for(const row of rows.filter(r=>r.checked&&!r.done)){
        await apiRequest(base+'tasks','POST',{actorId:owner,requestId:row.id,title:row.title,project})
        update(old=>old.map(r=>r.id===row.id?{...r,done:true}:r))
      }
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  return <details className="create-tasks"><summary>从回复创建团队任务</summary>
    {!board?<button disabled={busy} onClick={()=>void prepare()}>提取列表并预览</button>:<>
      <p>仅显示前 12 项。勾选后将标题共享至「{board.team}」，新任务为待处理、待指派。</p>
      <label>目标项目<select value={project} disabled={busy} onChange={e=>choose(e.target.value)}><option value="">未分组</option>
        {board.projects.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {rows.map(row=><div className="controls" key={row.id}>
        <input type="checkbox" aria-label={'选择 '+row.title} disabled={busy||row.done} checked={row.checked} onChange={()=>update(rows.map(r=>r===row?{...r,checked:!r.checked}:r))}/>
        <input aria-label="子任务标题" value={row.title} disabled={busy||row.done} onChange={e=>update(rows.map(r=>r===row?{...r,title:e.target.value}:r))}/>
        {row.done && <span>已创建</span>}
      </div>)}
      <button disabled={busy||!rows.some(r=>r.checked&&!r.done)||rows.some(r=>r.checked&&(!r.title.trim()||r.title.length>140))} onClick={()=>void save()}>确认创建选中任务</button>
      <small>标题限 140 字</small>
    </>}
    {error && <p role="alert">{error}</p>}
  </details>
}
