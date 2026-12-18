import {useMemo, useState} from 'react'
import {apiRequest} from '../../shared/api'
import {useSaved} from '../../shared/storage'
import {inspectTasks, maxTransferBytes, readTransferFile} from '../../shared/task-transfer'
import type {BoardTask} from '../../shared/operations'

type Props = {
  user: {id:string, team_id:string, display_name:string}
  team: string
  members: {id:string, name:string, can_edit:boolean, disabled:boolean}[]
  tasks: {import_source:string | null, import_key:string | null}[]
  busy: boolean
  perform: (action:()=>Promise<void>)=>Promise<void>
  refresh: ()=>Promise<void>
  close: ()=>void
}

export function TaskImport({user, team, members, tasks, busy, perform, refresh, close}: Props) {
  const [local] = useSaved<unknown>('operations.tasks', [])
  const [preview,setPreview] = useState(() => ({
    source:location.origin, tasks:Array.isArray(local) ? local : [], label:'本机看板'
  }))
  const [selected,setSelected] = useState<Map<string,string>>(new Map())
  const [message,setMessage] = useState('')
  const [page,setPage] = useState(0)
  const rows = useMemo(() => inspectTasks(preview.tasks),[preview.tasks])
  const pageSize = 25
  const existing = new Set(tasks.filter(t=>t.import_source === preview.source).map(t=>t.import_key))
  const pending = rows.flatMap(({task})=>task && selected.has(task.id) && !existing.has(task.id) ? [task] : [])

  function choose(id:string, assignee:string | null) {
    setSelected(previous=>{
      const next = new Map(previous)
      if (assignee === null) next.delete(id)
      else next.set(id,assignee)
      return next
    })
  }

  async function submit() {
    let imported = 0
    let skipped = 0
    let attempted = 0
    try {
      for (const task of pending) {
        attempted++
        const {id,title,stage,owner,due} = task
        const result = await apiRequest<{imported:boolean}>('/api/operations/imports','POST',{
          teamId:user.team_id, actorId:user.id, source:preview.source,
          task:{id,title,stage,owner,due} satisfies BoardTask, assignee:selected.get(id)
        })
        if (result.imported) imported++
        else skipped++
        choose(id,null)
      }
    } finally {
      const failed = attempted - imported - skipped
      setMessage('已导入 '+imported+' 项，已存在 '+skipped+' 项，未确认结果 '+failed+' 项，尚未提交 '+(pending.length-attempted)+' 项。')
      await refresh()
    }
  }

  return <section className="panel editor" aria-label="本机任务导入">
    <div className="section-row"><h3>导入本机任务</h3><button disabled={busy} onClick={close}>关闭预览</button></div>
    <p>选中的任务将共享给「{team}」的成员，操作人是{user.display_name}。原负责人姓名会随任务保存。</p>
    <label>从其他设备或站点读取任务文件<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0]
      e.target.value=''
      if (file) void perform(async()=>{
        if (file.size > maxTransferBytes) throw Error('任务文件超过 4 MiB')
        const data=readTransferFile(await file.text())
        setPreview({...data,label:file.name});setSelected(new Map());setMessage('');setPage(0)
      })
    }}/></label>
    <p>{preview.label} · {preview.source} · 共 {rows.length} 项</p>
    {rows.length === 0 && <p className="empty">当前来源没有任务。可选择其他来源导出的 JSON 文件。</p>}
    {rows.slice(page*pageSize,(page+1)*pageSize).map(({title,issue,task},i)=>{
      if (!task || issue) return <p key={i}>{title} · 已跳过（{issue}）</p>
      if (existing.has(task.id)) return <p key={i}>{title} · 已导入此团队</p>
      const checked=selected.has(task.id)
      return <div key={i} className="task">
        <label className="inline"><input type="checkbox" checked={checked} disabled={busy}
          onChange={e=>choose(task.id,e.target.checked ? '' : null)}/>{title}</label>
        <p>{task.stage} · {task.due || '未设截止日'} · 原负责人：{task.owner || '未填写'}</p>
        {checked && <label>团队负责人<select disabled={busy} value={selected.get(task.id)} onChange={e=>choose(task.id,e.target.value)}>
          <option value="">待指派</option>{members.filter(m=>m.can_edit && !m.disabled).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>}
      </div>
    })}
    {rows.length > pageSize && <div className="controls separated">
      <button disabled={busy || page===0} onClick={()=>setPage(page-1)}>上一页</button>
      <span>第 {page+1} / {Math.ceil(rows.length/pageSize)} 页</span>
      <button disabled={busy || (page+1)*pageSize>=rows.length} onClick={()=>setPage(page+1)}>下一页</button>
    </div>}
    <div className="controls separated"><button className="primary" disabled={busy || !pending.length}
      onClick={()=>void perform(submit)}>确认导入 {pending.length} 项</button></div>
    <p role="status">{message}</p>
  </section>
}

