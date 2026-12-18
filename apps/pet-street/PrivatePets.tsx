import {useCallback,useEffect,useRef,useState} from 'react'
import {AccountForm} from '../../shared/AccountForm'
import {ApiError,apiRequest} from '../../shared/api'
import {activities,species,validInstant,type LegacyPet,type LegacyEntry,type PetProfile} from '../../shared/pets'
import {useSaved} from '../../shared/storage'
import {Timeline,type Run} from './Timeline'
import {avatarUrl} from './PetChanges'

type Account={id:string,name:string}
type Desk={user:Account,pets:PetProfile[]}
const base='/api/pets/'

function LocalImport({owner,busy,run,onSaved}:{owner:Account,busy:boolean,run:Run,onSaved:(id:string)=>Promise<void>}) {
  const [value]=useSaved<unknown>('pet-street.pets',[])
  const [chosen,choose]=useState('')
  const [report,setReport]=useState('')
  const locals=Array.isArray(value) ? value.filter((p):p is LegacyPet=>p && typeof p.id==='string' && typeof p.name==='string' && species.includes(p.species) && Array.isArray(p.entries)):[]
  const current=locals.find(p=>p.id===chosen)
  const usable:LegacyEntry[]=current?.entries.filter(e=>e && typeof e.id==='string' && !!e.id.trim() && e.id.length<=128 && !e.id.includes('\0') && activities.some(a=>a===e.activity)
    && typeof e.note==='string' && e.note.length<=1000 && !e.note.includes('\0') && validInstant(e.time)) ?? []
  const times=usable.map(e=>e.time).sort()
  return <details className="panel separated"><summary>从本机档案导入</summary>
    {!locals.length ? <p>当前浏览器没有可导入的宠物档案。</p> : <><label>选择要保存到「{owner.name}」的宠物<select value={chosen} disabled={busy} onChange={e=>{choose(e.target.value);setReport('')}}>
      <option value="">请选择档案</option>{locals.map(p=><option key={p.id} value={p.id}>{p.name} · {p.species} · {p.id.slice(-8)}</option>)}</select></label>
      {current && <><p>可导入 {usable.length} 条，跳过 {current.entries.length-usable.length} 条。{times.length>0 && times[0].slice(0,10)+' 至 '+times[times.length-1].slice(0,10)+'（UTC）'}</p>
        <button disabled={busy} onClick={()=>void run(async()=>{
          const common={ownerId:owner.id,origin:location.origin}
          const pet=await apiRequest<{id:string}>(base,'POST',{...common,id:current.id,name:current.name,species:current.species})
          let added=0,existing=0
          for (const entry of usable) {
            const {created}=await apiRequest<{created:boolean}>(base+pet.id+'/entries','POST',{...common,id:entry.id,activity:entry.activity,note:entry.note,time:entry.time,zone:'UTC'})
            if (created) added++; else existing++
            setReport('新增 '+added+' 条，已存在 '+existing+' 条。')
          }
          await onSaved(pet.id);setReport('已核对 '+current.name+'：新增 '+added+' 条，已存在 '+existing+' 条。')
        })}>确认导入这份档案</button></>}
    </>}{report && <p role="status">{report}</p>}</details>
}

export function PrivatePets() {
  const [desk,setDesk]=useState<Desk|null>(null)
  const [ready,setReady]=useState(false)
  const [selected,setSelected]=useState('')
  const [adding,setAdding]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [revision,setRevision]=useState(0)
  const pending=useRef(false)
  const dirty=useRef(false)
  const owner=useRef('')
  const createId=useRef(crypto.randomUUID())
  const reset=useCallback(()=>{
    owner.current=''
    setDesk(null);setAdding(false);setSelected('');dirty.current=false;createId.current=crypto.randomUUID()
  },[])
  const load=useCallback(async(id?:string)=>{
    try {
      const result=await apiRequest<Desk>(base)
      if(owner.current && owner.current!==result.user.id)reset()
      owner.current=result.user.id
      setDesk(result)
      if (id) setSelected(id)
      setError('')
    } catch(e) {
      if (e instanceof ApiError && e.status===401) reset()
      else throw e
    } finally {setReady(true)}
  },[reset])
  useEffect(()=>{
    void load().catch(e=>setError(e.message))
    const warn=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue=true}}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[load])
  useEffect(()=>{
    if(!desk)return
    const expected=desk.user.id
    let check=0
    async function verify(){
      const ticket=++check
      if(document.hidden)return
      try{
        const current=await apiRequest<Desk>(base)
        if(ticket!==check || owner.current!==expected)return
        if(current.user.id!==expected){
          reset()
          setError('登录账号已切换，请重新连接私人档案。')
        }
      }catch(e){
        if(ticket===check && owner.current===expected && e instanceof ApiError && e.status===401)reset()
      }
    }
    document.addEventListener('visibilitychange',verify)
    window.addEventListener('pageshow',verify)
    return ()=>{
      check++
      document.removeEventListener('visibilitychange',verify)
      window.removeEventListener('pageshow',verify)
    }
  },[desk,reset])
  const run:Run=async action=>{
    if (pending.current) return
    pending.current=true;setBusy(true);setError('')
    try {await action()}
    catch(e){setError(e instanceof Error?e.message:'请求失败，请重试');if(e instanceof ApiError && e.status===401) reset()}
    finally {setBusy(false);pending.current=false}
  }
  const leaveDraft=()=>!dirty.current || window.confirm('这条日常尚未完成，离开会放弃表单中的输入。继续吗？')
  if (!ready) return <p role="status">正在读取私人档案…</p>
  if (!desk) return <>{error && <p role="alert">{error} <button onClick={()=>void run(load)}>重新连接</button></p>}<AccountForm onSignedIn={load} loginHeading="登录私人档案"/></>
  const pet=desk.pets.find(p=>p.id===selected) ?? desk.pets[0]
  async function afterImport(id:string) {
    // Refresh visible records without replacing an unfinished entry form.
    await load(dirty.current ? undefined : id)
    if (!dirty.current) setRevision(n=>n+1)
  }
  return <section><div className="toolbar"><div><h2>{desk.user.name}的私人档案</h2><p>使用此账号可在其他设备继续记录。</p></div>
    <div className="controls"><button disabled={busy} onClick={()=>void run(async()=>{await load();if (!dirty.current)setRevision(n=>n+1)})}>刷新档案</button>
      <button disabled={busy} onClick={()=>{if(leaveDraft())void run(async()=>{await apiRequest('/api/operations/logout','POST',{});reset()})}}>退出登录</button></div></div>
    {pet && <a className="text-link" href={'?view=care&pet='+pet.id}>打开照护中心 · {pet.name} ↗</a>}
    {error && <p role="alert">{error}</p>}
    <div className="split agent-layout"><aside className="panel"><div className="section-row"><h3>宠物档案</h3>
      {desk.pets.length>0 && <button disabled={busy} onClick={()=>setAdding(!adding)}>{adding?'取消建档':'添加宠物'}</button>}</div>
      <div className="items">{desk.pets.map(p=><button key={p.id} className="item pet-choice" disabled={busy} aria-pressed={p.id===pet?.id} onClick={()=>{
        if (p.id!==pet?.id && leaveDraft()) {dirty.current=false;setSelected(p.id);setError('')}
      }}>
        {p.has_avatar && <img className="pet-avatar" src={avatarUrl(p)} alt=""/>}
        <span>{p.name} · {p.species} · {p.id.slice(-8)}</span>
      </button>)}</div>
      {(adding || !desk.pets.length) && <form onSubmit={e=>{
        e.preventDefault();if(!leaveDraft())return
        const data=new FormData(e.currentTarget)
        void run(async()=>{
          const result=await apiRequest<{id:string}>(base,'POST',{ownerId:desk.user.id,id:createId.current,name:data.get('name'),species:data.get('species')})
          await load(result.id);createId.current=crypto.randomUUID();setAdding(false);dirty.current=false
        })
      }}><label>宠物名字<input name="name" required maxLength={40} disabled={busy}/></label>
        <label>种类<select name="species" disabled={busy}>{species.map(s=><option key={s}>{s}</option>)}</select></label>
        <button className="primary" disabled={busy}>建立宠物档案</button></form>}
      <LocalImport key={desk.user.id} owner={desk.user} run={run} busy={busy} onSaved={afterImport}/></aside>
      {pet ? <Timeline key={desk.user.id+pet.id+revision} pet={pet} ownerId={desk.user.id} run={run} busy={busy} onExpired={reset} onDirty={v=>{dirty.current=v}}
        onProfile={value=>setDesk(current=>current && {...current,pets:current.pets.map(row=>row.id===value.id?value:row)})}/>
        : <section className="panel"><h2>日常时间线</h2><p>先为第一只宠物建档，或导入本机已有的日常。</p></section>}
    </div></section>
}
