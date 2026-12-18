import {useEffect,useRef,useState} from 'react'
import type {SearchResponse} from './console'
import {projects} from './projects'
import './tools.css'

export function countPage(area:string){
  void fetch('/api/operations/open',{method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',body:JSON.stringify({area})}).catch(()=>{})
}

function GlobalSearch({home}:{home:string}){
  const dialog=useRef<HTMLDialogElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const [query,type]=useState('')
  const [response,show]=useState<SearchResponse>()
  const [error,fail]=useState(false)
  const [filter,choose]=useState('')
  const [active,select]=useState(0)
  function open(){
    dialog.current?.showModal()
    input.current?.focus()
  }
  function clear(){
    type('');show(undefined);choose('');select(0);fail(false)
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k' && !document.querySelector('dialog[open]')){
        e.preventDefault();open()
      }
    }
    const hide=()=>{if(document.hidden)dialog.current?.close()}
    const leave=()=>dialog.current?.close()
    document.addEventListener('keydown',shortcut)
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('pagehide',leave)
    return ()=>{
      document.removeEventListener('keydown',shortcut)
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('pagehide',leave)
    }
  },[])
  useEffect(()=>{
    if(!query.trim())return
    const abort=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const r=await fetch('/api/operations/search',{method:'POST',headers:{'Content-Type':'application/json'},
          cache:'no-store',signal:abort.signal,body:JSON.stringify({query})})
        if(!r.ok || !r.headers.get('Content-Type')?.includes('application/json'))throw Error()
        const data:SearchResponse=await r.json()
        if(!abort.signal.aborted)show(data)
      }catch{if(!abort.signal.aborted)fail(true)}
    },200)
    return ()=>{abort.abort();clearTimeout(timer)}
  },[query])
  const initial=projects.map(p=>({title:p.name,kind:'应用',path:'apps/'+p.slug+'/',detail:p.label}))
  const matches=(query.trim()?response?.results??[]:initial).filter(r=>!filter||r.kind===filter)
  const groups=[...new Set(response?.results.map(r=>r.kind))]
  return <>
    <button type="button" className="search-trigger" aria-label="全局搜索" aria-haspopup="dialog" onClick={open}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
      <span>搜索</span><kbd>⌘ K</kbd>
    </button>
    <dialog ref={dialog} className="finder" onClose={clear} aria-label="全局搜索">
      <div className="finder-head">
        <input ref={input} aria-label="搜索关键词" placeholder="搜索应用、作品、任务…" maxLength={80} value={query}
          onChange={e=>{clear();type(e.target.value)}}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing||!matches.length)return
            if(e.key==='Enter'){e.preventDefault();location.assign(home+matches[active].path)}
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){
              e.preventDefault()
              const n=(active+(e.key==='ArrowUp'?-1:1)+matches.length)%matches.length
              select(n);dialog.current?.querySelectorAll('.finder-link')[n]?.scrollIntoView({block:'nearest'})
            }
          }}/>
        <button onClick={()=>dialog.current?.close()} aria-label="关闭搜索">Esc</button>
      </div>
      {groups.length>1 && <div className="finder-groups">{['',...groups].map(kind=>
        <button key={kind} aria-pressed={filter===kind} onClick={()=>{choose(kind);select(0);input.current?.focus()}}>{kind||'全部'}</button>)}</div>}
      <div className="finder-results" aria-live="polite">
        {!matches.length && <p>{error?'搜索暂不可用，请稍后重试。':!response?'正在搜索…':'没有找到匹配内容。'}</p>}
        {matches.map((m,i)=><a className="finder-link" key={m.path} href={home+m.path} data-active={active===i} onMouseMove={()=>select(i)}>
          <span>{m.kind}</span><div><strong>{m.title}</strong><small>{m.detail}</small></div><b aria-hidden="true">↗</b>
        </a>)}
      </div>
      <small className="finder-help">{!query.trim()?'输入关键词，或直接打开应用':response?.signedIn?'按你的权限显示 · 每类最多 10 条':'登录后还可搜索团队和个人内容'}</small>
    </dialog>
  </>
}

export function SiteTools({home}:{home?:string}){
  const [night,set]=useState(false)
  function mode(dark:boolean){
    document.documentElement.dataset.mode=dark?'night':'day';set(dark)
  }
  useEffect(()=>{
    function read(){try{mode(localStorage.getItem('appsbases.mode')==='night')}catch{}}
    read()
    window.addEventListener('storage',read)
    return ()=>window.removeEventListener('storage',read)
  },[])
  return <div className="site-tools">
    {home && <GlobalSearch home={home}/>}
    <button aria-label={night?'切换到浅色':'切换到深色'} title={night?'浅色模式':'深色模式'} onClick={()=>{
      mode(!night)
      try{localStorage.setItem('appsbases.mode',night?'day':'night')}catch{}
    }}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{night?<><circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/></>:<path d="M20 15a9 9 0 0 1-11-12 9 9 0 1 0 11 12Z"/>}</svg>
    </button>
  </div>
}
