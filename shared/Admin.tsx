import {useEffect,useRef,useState} from 'react'
import {AccountForm} from './AccountForm'
import {FeedbackInbox} from '../apps/operation-agent/FeedbackInbox'
import {apiRequest,ApiError} from './api'
import type {AdminData,MemberAccess} from './console'
import {projects} from './projects'
import {Masthead,SiteFooter} from './ui'
import './admin.css'

const base='/api/operations'
const date=(stamp:string)=>new Date(stamp).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})
const sections=['运营概览','成员权限','团队邀请','操作记录','官网反馈']
const roles={none:'无作品权限',editor:'编辑者',publisher:'发布负责人'}
type Run=(path:string,data:object,method?:'PATCH'|'POST')=>Promise<void>

function Overview({data}:{data:AdminData}){
  const [range,change]=useState(7)
  const [metric,measure]=useState(data.editorial?'访问量':'任务变动')
  const days=data.days.slice(-range).map(day=>{
    const views=data.traffic.filter(row=>row.day===day.day).reduce((n,r)=>n+r.opens,0)
    return {...day,views,value:metric==='访问量'?views:metric==='完成次数'?day.completed:day.changes}
  })
  const peak=Math.max(1,...days.map(day=>day.value))
  const [highlight,select]=useState('')
  const focus=days.find(d=>d.day===highlight)??days.at(-1)!
  const {stats}=data
  const active=data.members.filter(m=>!m.disabled).length
  const clicks=[['portal','官网首页'],['desk','个人工作台'],...projects.map(p=>['app/'+p.slug,p.label]),['product/','产品介绍页']]
    .map(([area,name])=>({name,count:data.traffic.filter(v=>v.day>=days[0].day && (area==='product/'?v.area.startsWith(area):v.area===area))
      .reduce((sum,v)=>sum+v.opens,0)})).sort((a,b)=>b.count-a.count)
  const total=clicks.reduce((sum,row)=>sum+row.count,0)
  const csv=[['日期','任务变动','完成次数',...(data.editorial?['全站访问量']:[])],
    ...days.map(d=>[d.day,d.changes,d.completed,...(data.editorial?[d.views]:[])])].map(row=>row.join(',')).join('\r\n')
  return <>
    <section className="admin-cards">
      {[
        ['正常成员',active,'共 '+data.members.length+' 人'],
        ['未完成任务',stats.tasks-stats.complete,stats.late+' 项逾期'],
        ['公开作品',stats.works,stats.sites+' 个公开站点'],
        ['在架视频',stats.media,stats.plays+' 次累计点播']
      ].map(([label,count,note])=><article key={label}><span>{label}</span><strong>{count}</strong><small>{note}</small></article>)}
    </section>
    <div className="admin-grid">
      <section className="panel">
        <div className="section-row"><h2>{data.editorial?'访问与协作趋势':'协作趋势'}</h2>
          <div className="controls">{[7,30].map(n=><button key={n} aria-pressed={range===n} onClick={()=>{change(n);select('')}}>{n} 天</button>)}</div></div>
        <div className="section-row chart-caption">
          <select aria-label="趋势指标" value={metric} onChange={e=>measure(e.target.value)}>
            {data.editorial && <option>访问量</option>}<option>任务变动</option><option>完成次数</option>
          </select>
          <strong>{focus.day} · {focus.value} 次</strong>
        </div>
        <div className="admin-bars" role="group" aria-label={metric+'每日明细'}>
          {days.map(d=><button key={d.day} className="admin-bar" aria-label={d.day+' '+metric+' '+d.value+' 次'}
            data-current={d===focus} onFocus={()=>select(d.day)} onPointerEnter={()=>select(d.day)} onClick={()=>select(d.day)}>
            <span style={{height:Math.max(2,d.value/peak*100)+'%'}}/>
          </button>)}
        </div>
        <div className="section-row"><small>{days[0].day}</small><small>{days.at(-1)!.day}</small></div>
        <div className="section-row separated"><small>上海时间 · 含今天</small>
          <a className="text-link" download={'运营趋势-'+range+'天.csv'} href={'data:text/csv;charset=utf-8,%EF%BB%BF'+encodeURIComponent(csv)}>导出 CSV ↓</a></div>
      </section>
      {data.editorial?<section className="panel"><div className="section-row"><h2>全站访问分布</h2><strong>{total} 次</strong></div>
        <div className="admin-distribution">{clicks.map(row=><div key={row.name}><span>{row.name}</span>
          <meter min="0" max={Math.max(1,total)} value={row.count}/><strong>{row.count}</strong></div>)}</div>
        <small>按页面打开计数，含重复访问。其余指标仅统计本团队。</small>
      </section>:<section className="panel"><h2>任务完成情况</h2><p>已完成 {stats.complete} / {stats.tasks} 项</p>
        <progress value={stats.complete} max={stats.tasks||1}/></section>}
    </div>
    <div className="panel admin-links"><h3>业务入口</h3>
      <a href="./apps/operation-agent/?view=team">团队看板 ↗</a>
      <a href="./apps/homepage/?view=studio">站点审核 ↗</a>
      <a href="./apps/orange-streaming/?view=library">团队媒体库 ↗</a>
    </div>
  </>
}

function Members({data,run,busy}:{data:AdminData,run:Run,busy:boolean}){
  const [q,type]=useState('')
  const [filter,choose]=useState('')
  const rows=data.members.filter(m=>(m.login+' '+m.name).toLowerCase().includes(q.trim().toLowerCase()) &&
    (!filter||(filter==='disabled'?m.disabled:filter==='admin'?m.admin:!m.disabled && (filter==='edit'?m.can_edit:!m.can_edit))))
  function action(m:MemberAccess,label:string,path:string,body:object){
    if(!confirm('确认对 '+m.name+'（'+m.login+'）执行「'+label+'」？'))return
    void run(path,{...body,version:m.access_version},path.startsWith('/members/')?'PATCH':'POST')
  }
  return <section className="panel">
    <div className="section-row"><h2>团队成员 · {rows.length}</h2>
      <div className="controls"><input type="search" placeholder="搜索姓名或登录名" aria-label="搜索成员" value={q} onChange={e=>type(e.target.value)}/>
      <select aria-label="成员状态" value={filter} onChange={e=>choose(e.target.value)}>
        <option value="">全部成员</option><option value="admin">管理员</option><option value="edit">可编辑任务</option>
        <option value="read">只读任务</option><option value="disabled">已停用</option>
      </select></div></div>
    {!rows.length && <p>没有匹配的成员。</p>}
    {rows.map(m=>{
      const path='/members/'+m.id
      return <article className="admin-member" key={m.id}>
        <div><strong>{m.name} {m.admin?'· 管理员':''}{m.disabled?' · 已停用':''}</strong>
          <small>{m.login} · {m.sessions} 个有效会话</small></div>
        <label>任务权限<select disabled={busy||m.disabled||m.admin} value={m.can_edit?'edit':'read'}
          onChange={()=>action(m,m.can_edit?'改为只读':'授予任务编辑权',path,{canEdit:!m.can_edit})}>
          <option value="read">只读</option><option value="edit">可编辑</option></select></label>
        {data.editorial && <label>作品权限<select disabled={busy||m.disabled} value={m.editorial_role} onChange={e=>{
          const role=e.target.value as MemberAccess['editorial_role']
          action(m,'作品权限改为'+roles[role],path+'/editorial',{role})
        }}>{Object.entries(roles).map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></label>}
        {!m.admin && <div className="controls">
          {m.sessions>0 && <button disabled={busy} onClick={()=>action(m,'结束所有设备的会话','/admin/signout',{id:m.id})}>强制下线</button>}
          <button disabled={busy} onClick={()=>action(m,m.disabled?'恢复账号及原有权限':'停用账号并退出所有设备',path+'/status',{disabled:!m.disabled})}>{m.disabled?'恢复账号':'停用账号'}</button>
        </div>}
      </article>
    })}
  </section>
}

export function Admin(){
  const [data,set]=useState<AdminData>()
  const [tab,select]=useState(0)
  const [status,update]=useState('loading')
  const [busy,lock]=useState(false)
  const [invite,ticket]=useState('')
  const [notice,say]=useState('')
  const [error,fail]=useState('')
  const seq=useRef(0)
  const pending=useRef(false)
  const actor=useRef('')
  async function load(){
    const version=++seq.current
    try{
      const next=await apiRequest<AdminData>(base+'/admin')
      if(seq.current!==version)return
      if(actor.current!==next.actorId){select(0);ticket('');say('');actor.current=next.actorId}
      set(next);update('ready')
    }catch(e){
      if(seq.current!==version)return
      ticket('');set(undefined);actor.current=''
      update(e instanceof ApiError&&e.status===401?'login':e instanceof ApiError&&e.status===403?'denied':'failed')
    }
  }
  useEffect(()=>{
    document.title='管理后台 · APPSBASES.com'
    const refresh=()=>{if(!document.hidden&&!pending.current)void load()}
    const timer=setInterval(refresh,60000)
    void load()
    window.addEventListener('pageshow',refresh)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{seq.current++;clearInterval(timer);window.removeEventListener('pageshow',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[])
  const run:Run=async(path,body,method='POST')=>{
    if(!data||pending.current)return
    pending.current=true;lock(true);say('');fail('');ticket('');seq.current++
    try{
      const result=await apiRequest<{invite?:string}>(base+path,method,{...body,actorId:data.actorId})
      await load()
      if(data.actorId===actor.current){
        if(result.invite)ticket(result.invite)
        say(result.invite?'邀请码只在这里显示一次，请及时保存。':'操作已生效')
      }
    }catch(e){
      await load()
      fail((e as Error).message)
    }finally{pending.current=false;lock(false)}
  }
  return <div className="page workspace management">
    <Masthead home="./"><a className="text-link" href="?view=desk">个人工作台 ↗</a></Masthead>
    <main>
      {!data?<div className="admin-login">
        {status==='loading'?<p>正在检查权限…</p>:status==='login'?<AccountForm loginHeading="管理员登录" onSignedIn={load}/>:
          status==='denied'?<><h2>需要团队管理员权限</h2><a className="text-link" href="?view=desk">返回个人工作台</a></>:
          <button onClick={()=>void load()}>重新连接</button>}
      </div>:<>
        <div className="admin-hero"><div><small>APPSBASES / ADMIN</small><h1>管理后台</h1><p>{data.team}</p></div>
          <button disabled={busy} onClick={()=>{fail('');say('');void load()}}>刷新数据 ↻</button></div>
        <nav aria-label="管理功能" className="admin-tabs">
          {sections.map((label,i)=>i===4&&!data.editorial?null:<button key={i} aria-pressed={i===tab}
            onClick={()=>{select(i);ticket('');fail('');say('')}}>{label}{i===4 && data.stats.feedback>0?' · '+data.stats.feedback:''}</button>)}
        </nav>
        {error && <p role="alert">{error}</p>}
        {notice && <p className="admin-notice" role="status">{notice}</p>}
        {tab===0 && <Overview data={data}/>}
        {tab===1 && <Members data={data} busy={busy} run={run}/>}
        {tab===2 && <section className="panel">
          <h2>签发一次性邀请</h2>
          <form className="admin-invite" onSubmit={e=>{
            e.preventDefault()
            void run('/invitations',{canEdit:new FormData(e.currentTarget).get('role')==='edit'})
          }}><label>初始任务权限<select name="role"><option value="read">只读</option><option value="edit">可编辑</option></select></label>
            <button disabled={busy} className="primary">生成邀请码</button></form>
          {invite && <label>仅限使用一次 · 24 小时内有效<input readOnly value={invite} onFocus={e=>e.currentTarget.select()}/></label>}
          <h3 className="separated">待使用邀请 · {data.invites.length}</h3>
          {data.invites.map(i=><div className="admin-row" key={i.id}><span>编号 {i.id.slice(-8)} · {i.can_edit?'可编辑':'只读'}</span>
            <small>{date(i.expires_at)} 到期</small>
            <button disabled={busy} onClick={()=>{if(confirm('撤销编号 '+i.id.slice(-8)+' 的邀请？'))void run('/admin/revoke',{id:i.id})}}>撤销邀请</button>
          </div>)}
        </section>}
        {tab===3 && <section className="panel"><h2>最近 100 条权限与邀请记录</h2>
          {!data.events.length && <p>暂无操作记录。</p>}
          {data.events.map((event,i)=><div key={i} className="admin-row"><strong>{event.action}</strong>
            <span>{event.actor}{event.subject?' → '+event.subject:''}</span><small>{date(event.occurred_at)}</small></div>)}</section>}
        {tab===4 && data.editorial && <FeedbackInbox actor={data.actorId}/>}
      </>}
    </main><SiteFooter/>
  </div>
}
