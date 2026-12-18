import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Workspace } from '../../shared/ui'
import { useSaved } from '../../shared/storage'

import { stages as states, isOverdue, summarize, type Stage, type BoardTask as Task } from '../../shared/operations'
import { TeamBoard } from './TeamBoard'
import {maxTransferBytes, transferFormat} from '../../shared/task-transfer'

const blank: Task = { id:'', title:'', owner:'', due:'', stage:'待处理' }
function today() {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

function Board() {
  const [tasks, save] = useSaved<Task[]>('operations.tasks', [])
  const [draft, edit] = useState<Task | null>(null)
  const [query, filter] = useState('')
  const [report, showReport] = useState(false)
  const [notice, setNotice] = useState('')
  const [exportNotice,setExportNotice] = useState('')
  const date = today()
  const overdue = (t: Task) => isOverdue(t, date)
  const visible = tasks.filter(t => [t.title, t.owner].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
  const reportText = summarize(tasks, date).text
  function move(id: string, stage: Stage) {
    save(all => all.map(t => t.id === id ? {...t, stage} : t))
  }
  function exportTasks() {
    const file = new Blob([JSON.stringify({format:transferFormat, version:1, source:location.origin, tasks})],{type:'application/json'})
    if (file.size > maxTransferBytes) {
      setExportNotice('任务文件超过 4 MiB，请在本站团队工作区逐项导入。')
      return
    }
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = 'operation-tasks-' + date + '.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
    setExportNotice('已生成包含 '+tasks.length+' 项本机任务的 JSON 文件。')
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!draft || !draft.title.trim()) return
    const due = String(new FormData(e.currentTarget).get('due') ?? '')
    const item = {...draft, due, id: draft.id || crypto.randomUUID(), title:draft.title.trim(), owner:draft.owner.trim()}
    save(all => draft.id ? all.map(t => t.id === item.id ? item : t) : [...all, item])
    edit(null)
  }
  return <>
    <div className="toolbar"><h2>运营看板</h2><div className="controls"><input aria-label="筛选任务" placeholder="搜索任务或负责人" value={query} onChange={e => filter(e.target.value)}/>
      <button aria-expanded={report} onClick={() => { showReport(!report); setNotice('') }}>{report ? '收起简报' : '生成简报'}</button><button disabled={!tasks.length} onClick={exportTasks}>导出本机任务</button><button className="primary" onClick={() => edit({...blank})}>新建任务</button></div></div>
    {exportNotice && <p role="status">{exportNotice}</p>}
    {draft && <form key={draft.id} className="panel editor" onSubmit={submit}><h3>{draft.id ? '编辑任务' : '新建任务'}</h3>
      <label>任务名称<input required autoFocus maxLength={140} value={draft.title} onChange={e => edit({...draft, title:e.target.value})}/></label>
      <div className="form-grid"><label>负责人<input value={draft.owner} onChange={e => edit({...draft, owner:e.target.value})}/></label>
      <label>截止日期<input name="due" type="date" defaultValue={draft.due}/></label></div>
      <div className="controls"><button className="primary" disabled={!draft.title.trim()}>保存任务</button><button type="button" onClick={() => edit(null)}>取消</button></div></form>}
    {report && <section className="panel report"><div className="section-row"><h3>看板简报</h3><button onClick={async () => {
      try { await navigator.clipboard.writeText(reportText); setNotice('已复制简报') } catch { setNotice('请选中下方简报文字复制') }
    }}>复制简报</button></div><pre>{reportText}</pre><p role="status">{notice}</p></section>}
    <div className="board">{states.map((s, i) => <section className={'lane lane-' + i} key={s}
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('application/x-appsbases-task'); if (id) move(id, s) }}>
      <div className="section-row"><h3>{s}</h3><span>{visible.filter(t => t.stage === s).length}</span></div>
      {visible.filter(t => t.stage === s).map(t => <article className="task" key={t.id} draggable onDragStart={e => e.dataTransfer.setData('application/x-appsbases-task', t.id)}>
        <button className="task-title" onClick={() => edit(t)}>{t.title}</button><p>{t.owner || '待指派'} {t.due && <time className={overdue(t) ? 'late' : ''}>{overdue(t) && '逾期 · '}{t.due}</time>}</p>
        <select aria-label={t.title + '状态'} value={t.stage} onChange={e => move(t.id, e.target.value as Stage)}>{states.map(v => <option key={v}>{v}</option>)}</select></article>)}
      {!visible.some(t => t.stage === s) && <p className="empty">{query ? '无匹配任务' : '暂无任务'}</p>}
    </section>)}</div></>
}
function Operations() {
  const team = new URLSearchParams(location.search).get('view') === 'team'
  return <Workspace slug="operation-agent"><nav className="controls" aria-label="看板范围">
    <a className="button" href="?view=local" aria-current={team ? undefined : 'page'}>本机看板</a>
    <a className="button" href="?view=team" aria-current={team ? 'page' : undefined}>团队工作区</a>
  </nav>{team ? <TeamBoard/> : <Board/>}</Workspace>
}
createRoot(document.getElementById('root')!).render(<Operations/>)
