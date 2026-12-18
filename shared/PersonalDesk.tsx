import {hubs} from './hub'
import {useEffect,useRef,useState} from 'react'
import {AccountForm} from './AccountForm'
import {apiRequest,ApiError} from './api'
import {projects} from './projects'
import {Artwork,Masthead,SiteFooter} from './ui'
import type {PersonalDesk as Desk} from './work'
import './desk.css'

const base='/api/operations/desk'
const team='./apps/operation-agent/?view=team'
const accountViews:Record<string,string>={'orange-agent':'hosted','operation-agent':'team','pet-street':'private'}
export function PersonalDesk(){
  const [data,set]=useState<Desk|null>(null)
  const [ready,loaded]=useState(false)
  const [busy,lock]=useState(false)
  const [error,fail]=useState('')
  const [editing,edit]=useState(false)
  const seq=useRef(0)
  const owner=useRef('')
  async function refresh(){
    const ticket=++seq.current
    try{
      const result=await apiRequest<Desk>(base)
      if(ticket!==seq.current)return
      if(owner.current!==result.user.id)edit(false)
      owner.current=result.user.id
      set(result);fail('')
    }catch(e){
      if(ticket!==seq.current)return
      if(e instanceof ApiError && e.status===401){set(null);owner.current='';fail('')}
      else fail('暂时无法刷新工作台，请重试。')
    }finally{loaded(true)}
  }
  useEffect(()=>{
    document.title='个人工作台 · APPSBASES.com'
    const tick=()=>{if(!document.hidden)void refresh()}
    tick()
    const timer=setInterval(tick,30000)
    window.addEventListener('pageshow',tick)
    document.addEventListener('visibilitychange',tick)
    return ()=>{seq.current++;clearInterval(timer);window.removeEventListener('pageshow',tick);document.removeEventListener('visibilitychange',tick)}
  },[])
  async function change(path:string,body:object){
    if(busy || !data)return
    lock(true);fail('')
    try{
      await apiRequest(path==='logout'?'/api/operations/logout':base+'/'+path,'POST',{...body,actorId:data.user.id})
      if(path==='profile')edit(false)
      await refresh()
    }catch(e){
      if(e instanceof ApiError && [401,409].includes(e.status))await refresh()
      fail(e instanceof Error?e.message:'操作失败')
    }finally{lock(false)}
  }
  const user=data?.user
  const favorites=new Set(data?.apps.filter(a=>a.favorite).map(a=>a.slug))
  const recent=data?.apps.filter(a=>a.opened_at).map(a=>a.slug)??[]
  const appLink=(slug:string)=>slug==='orange-streaming'?'./products/orange-streaming/':'./apps/'+slug+'/'+(accountViews[slug]?'?view='+accountViews[slug]:'')
  const taskLink=(id:string)=>team+'&task='+id+'#task-'+id
  return <div className="page workspace personal">
    <Masthead home="./"><a href="./#projects">项目目录</a></Masthead>
    <main>
      {error && <p role="alert">{error} <button onClick={()=>void refresh()}>刷新</button></p>}
      {!ready?<p>正在打开工作台…</p>:!data||!user?<div className="desk-login">
        <div><span className="eyebrow">APPSBASES / WORKSPACE</span><h1>个人工作台</h1><p>登录后继续团队任务，查看消息和收藏的应用。</p></div>
        <AccountForm onSignedIn={refresh} loginHeading="登录个人工作台"/>
      </div>:<>
      <section className="desk-welcome">
        <span className="desk-avatar">{user.symbol}</span>
        <div><small>{user.team} · {user.login}</small><h1>{user.display_name}</h1><p>{user.bio}</p></div>
        <div className="controls">{user.admin && <a className="button" href="?view=admin">管理后台</a>}<button onClick={()=>edit(!editing)}>{editing?'取消编辑':'个人资料'}</button>
          <button disabled={busy} onClick={()=>void change('logout',{})}>退出登录</button></div>
      </section>
      <nav className="desk-hubs" aria-label="协作工具">{Object.entries(hubs).map(([page,title],i)=>
        <a key={page} href={'?view='+page}><b>{['▤','◍','▦','▰'][i]}</b>{title}{page==='messages'&&data.chatUnread>0&&<strong>{data.chatUnread}</strong>}<span>↗</span></a>)}</nav>
      {editing && <form key={user.id} className="panel separated" onSubmit={e=>{
        e.preventDefault();void change('profile',Object.fromEntries(new FormData(e.currentTarget)))
      }}>
        <div className="form-grid"><label>昵称（团队可见）<input name="name" defaultValue={user.display_name} required maxLength={60}/></label>
        <label>头像符号<input name="symbol" defaultValue={user.symbol} required maxLength={8}/></label></div>
        <label>个人简介（仅自己可见）<textarea name="bio" defaultValue={user.bio} maxLength={300}/></label>
        <div className="controls"><button disabled={busy} className="primary">保存资料</button><a className="text-link" href={team}>前往看板修改密码</a></div>
      </form>}
      <div className="toolbar"><h2>我的应用</h2><small>{favorites.size} 个收藏 · 收藏优先显示</small></div>
      <section className="desk-apps">{[...projects].sort((a,b)=>Number(favorites.has(b.slug))-Number(favorites.has(a.slug))).map(p=>
        <article className="desk-app" key={p.slug}>
          <a href={appLink(p.slug)}><div className={'card-image '+p.shape+'-surface'}><Artwork shape={p.shape}/></div><strong>{p.label}</strong></a>
          <button disabled={busy} aria-label={'收藏'+p.label} title={favorites.has(p.slug)?'取消收藏':'收藏'} aria-pressed={favorites.has(p.slug)}
            onClick={()=>void change('app',{slug:p.slug,favorite:!favorites.has(p.slug)})}>{favorites.has(p.slug)?'★':'☆'}</button>
        </article>)}</section>
      {!!recent.length && <nav className="desk-recent" aria-label="最近使用">最近使用 {recent.map(slug=><a key={slug} className="text-link" href={appLink(slug)}>{projects.find(p=>p.slug===slug)?.label}</a>)}</nav>}
      <div className="desk-panels">
        <section className="panel"><div className="section-row"><h2>我的待办</h2><a className="text-link" href={team}>全部任务 ↗</a></div>
          {data.reminders?.map(p=><a className="desk-line" key={p.id} href={'./apps/pet-street/?view=care&pet='+p.id}>
            <strong>{p.name} · 照护提醒</strong><small>{p.due} 项已到期</small></a>)}
          {!data.pending.length && !data.reminders?.length && <p>暂时没有待办任务。</p>}
          {data.pending.map(t=><a className="desk-line" key={t.id} href={taskLink(t.id)}><strong>{t.title}</strong><small>{t.priority} · {t.due||'未设截止日'}</small></a>)}
        </section>
        <section className="panel"><div className="section-row"><h2>消息中心 · {data.unread} 未读</h2>
          {!!data.unread && <button disabled={busy} onClick={()=>void change('read',{ids:data.notices.filter(n=>!n.seen).map(n=>n.id)})}>本页已读</button>}</div>
          {!data.notices.length && <p>任务交接与评论消息将显示在这里。</p>}
          {data.notices.map(n=><div className="desk-line" key={n.id}><a href={taskLink(n.task_id)}><small>{n.message} · {new Date(n.created_at).toLocaleString('zh-CN')}</small><br/>{n.title}</a>
            {!n.seen && <button disabled={busy} onClick={()=>void change('read',{ids:[n.id]})}>标为已读</button>}</div>)}
        </section>
      </div></>}
    </main><SiteFooter/>
  </div>
}
