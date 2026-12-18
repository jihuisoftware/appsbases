import {useEffect,useRef,useState} from 'react'
import {ApiError,apiRequest} from '../api'
import {AccountForm} from '../AccountForm'
import {Masthead,SiteFooter} from '../ui'
import {hubs,type HubPage,type Profile} from '../hub'
import {Files,Messages} from './Exchange'
import {Calendar,Gantt} from './Planning'
import './hub.css'

export function Hub({view}:{view:HubPage}){
  const [user,set]=useState<Profile>()
  const [ready,loaded]=useState(false)
  const [error,fail]=useState('')
  const generation=useRef(0)
  async function refresh(){
    const n=++generation.current
    try{
      const result=await apiRequest<Profile>('/api/operations/hub')
      if(n===generation.current){set(result);fail('')}
    }catch(e){
      if(n!==generation.current)return
      set(undefined)
      if(!(e instanceof ApiError && e.status===401))fail((e as Error).message)
    }finally{loaded(true)}
  }
  useEffect(()=>{
    document.title=hubs[view]+' · APPSBASES.com'
    const tick=()=>{if(!document.hidden)void refresh()}
    void refresh()
    const timer=setInterval(tick,view==='messages'?5000:30000)
    document.addEventListener('visibilitychange',tick)
    window.addEventListener('pageshow',tick)
    return ()=>{generation.current++;clearInterval(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('pageshow',tick)}
  },[view])
  const unread=Object.values(user?.unread??{}).reduce((a,b)=>a+b,0)
  return <div className="page workspace hub">
    <Masthead home="./"><a className="text-link" href="?view=desk">个人工作台 ↗</a></Masthead>
    <main>
      <div className="hub-head"><div><small>{user?user.team+' / '+user.name:'APPSBASES'}</small><h1>{hubs[view]}</h1></div>
        <nav className="controls" aria-label="协作工具">{Object.entries(hubs).map(([id,title])=>
          <a key={id} href={'?view='+id} className="button" aria-current={id===view?'page':undefined}>{title}{id==='messages'&&unread?' · '+unread:''}</a>)}</nav></div>
      {error && <p role="alert">{error} <button onClick={()=>void refresh()}>重新连接</button></p>}
      {!ready?<p>正在读取工作台…</p>:!user?<AccountForm onSignedIn={refresh}/>:<section key={user.id}>
        {view==='files'?<Files user={user}/>:view==='messages'?<Messages user={user} refresh={refresh}/>:view==='calendar'?<Calendar user={user}/>:<Gantt user={user}/>}
      </section>}
    </main><SiteFooter/>
  </div>
}
