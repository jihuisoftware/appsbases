import {useRef,useState} from 'react'
import {stages,summarize,type BoardTask,type Stage} from './operations'
import './directory-demo.css'

const date='2026-12-02'
const sample:BoardTask[]=[
  {id:'release',title:'核对发布说明',owner:'小林',due:'2026-12-01',stage:'进行中'},
  {id:'video',title:'复核播放样片',owner:'小周',due:date,stage:'进行中'},
  {id:'feedback',title:'整理反馈',owner:'',due:'',stage:'待处理'}
]

export function BoardDemo(){
  const [tasks,setTasks]=useState(sample)
  const [visible,setVisible]=useState(false)
  const [dragged,drag]=useState<string|null>(null)
  const first=useRef<HTMLSelectElement>(null)
  const report=summarize(tasks,date)
  function move(id:string,stage:Stage){
    setTasks(previous=>previous.map(t=>t.id===id?{...t,stage}:t))
  }
  return <div className="directory-demo"><div className="demo-heading"><h2>运营看板</h2><span>示例数据 · 12 月 2 日</span></div>
    <noscript><p>启用 JavaScript 可调整示例任务并生成简报。</p></noscript>
    <ul>{tasks.map((t,i)=><li key={t.id} draggable onDragStart={e=>{
      e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',t.id);drag(t.id)
    }} onDragEnd={()=>drag(null)}>
      <span><strong>{t.title}</strong><small>{t.owner||'待指派'} · {t.due||'未设截止日'}</small></span>
      <select ref={i===0?first:undefined} aria-label={t.title+'的状态'} value={t.stage}
        onChange={e=>move(t.id,e.target.value as Stage)}>{stages.map(stage=><option key={stage}>{stage}</option>)}</select>
    </li>)}</ul>
    {dragged && <div className="demo-targets">{stages.map(stage=><span key={stage} onDragOver={e=>e.preventDefault()}
      onDrop={e=>{e.preventDefault();move(dragged,stage);drag(null)}}>{stage}</span>)}</div>}
    <p role="status">{stages.map((stage,i)=>stage+' '+report.counts[i]).join(' · ')} · 逾期 {report.overdueCount}</p>
    <div className="demo-actions"><button disabled={tasks[0].stage==='已完成'} onClick={()=>{move('release','已完成');first.current?.focus()}}>完成核对任务</button>
      <button aria-expanded={visible} aria-controls="sample-report" onClick={()=>setVisible(!visible)}>{visible?'收起简报':'生成示例简报'}</button>
      <button onClick={()=>{setTasks(sample);setVisible(false);drag(null);first.current?.focus()}}>重置</button></div>
    <pre id="sample-report" hidden={!visible}>{report.text}</pre>
  </div>
}

export function DirectoryDemo(){
  return <section className="directory-hero"><div className="directory-intro">
    <span className="hero-label">台州集汇软件</span><h1>产品工作台<span>.</span></h1>
    <p>在这里与模型对话、协作运营、观看视频，或记录作品与宠物日常。</p>
    <a href="#projects">浏览五个产品</a> <a className="demo-team" href="./apps/operation-agent/?view=team">进入团队看板</a>
  </div><BoardDemo/></section>
}
