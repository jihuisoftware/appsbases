import {useEffect,useRef,useState,type ReactNode} from 'react'
import {apiRequest,ApiError,uploadJson} from '../../shared/api'
import {activities,localInput,species,type PetEntry,type PetProfile} from '../../shared/pets'
import type {Run} from './Timeline'
import {preparePhoto} from '../../shared/preparePhoto'
import './pets.css'

type EditProps={
  pet:PetProfile
  ownerId:string
  busy:boolean
  run:Run
  close:()=>void
}

function EditDialog({children,title,busy,close}:{children:ReactNode,title:string,busy:boolean,close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>{window.removeEventListener('beforeunload',warn);el.close()}
  },[])
  return <dialog className="pet-dialog" ref={dialog} aria-labelledby="pet-editor-title"
    onCancel={event=>{event.preventDefault();if(!busy)close()}}>
    <h2 id="pet-editor-title">{title}</h2>
    {children}
  </dialog>
}

export function avatarUrl(pet:PetProfile){
  return '/api/pets/'+pet.id+'/avatar?version='+pet.version
}

type ImageChange=string|null|undefined

export function UploadProgress({percent}:{percent:number|null}){
  if(percent===null)return null
  return <label>{percent===100?'正在等待保存确认…':'正在上传图片 '+percent+'%'}
    <progress max={100} value={percent}/>
  </label>
}

export function ImageField({label,original,change,setChange,run,busy,optional=false}:{label:string,original:string|null,change:ImageChange,optional?:boolean,
  setChange:(value:ImageChange)=>void,run:Run,busy:boolean}){
  const [error,setError]=useState('')
  const [compressed,setCompressed]=useState(false)
  const [preparing,setPreparing]=useState(false)
  const preview=change===undefined?original:change
  return <div className="image-field">
    {preview && <img className="work-cover" src={preview} alt={label+'预览'}/>}
    <label>{preview?'替换':'添加'}{label}（{optional?'可选，':''}PNG 或 JPEG，最多 12 MiB）
      <input type="file" accept="image/png,image/jpeg" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if(!file)return
        void run(async()=>{
          setPreparing(true);setError('')
          try{
            const result=await preparePhoto(file,label==='头像')
            setCompressed(result.compressed)
            setChange(result.url)
          }catch(e){setError(e instanceof Error?e.message:'照片读取失败，请重新选择')}
          finally{setPreparing(false)}
        })
      }}/>
    </label>
    {preparing && <p role="status">正在本机处理图片…</p>}
    {compressed && change && <small>已在本机生成 256 KiB 以内的 JPEG 副本，保存时会上传预览中的图片。</small>}
    {error && <p role="alert">{error}</p>}
    <div className="controls">
      {preview && <button type="button" disabled={busy} onClick={()=>setChange(original?null:undefined)}>移除{label}</button>}
      {original && change!==undefined && <button type="button" disabled={busy} onClick={()=>setChange(undefined)}>撤销{label}改动</button>}
    </div>
    {change===null && <p>保存后将移除{label}。</p>}
  </div>
}

export function ProfileEditor({pet,ownerId,busy,run,close,saved}:EditProps & {saved:(value:PetProfile)=>void}){
  const [base,setBase]=useState(pet)
  const [name,setName]=useState(pet.name)
  const [kind,setKind]=useState(pet.species)
  const [avatar,setAvatar]=useState<ImageChange>()
  const [progress,setProgress]=useState<number|null>(null)
  const [latest,setLatest]=useState<PetProfile|null>(null)
  const [error,setError]=useState('')
  async function submit(){
    setError('')
    try{
      const url='/api/pets/'+pet.id
      const body={ownerId,version:base.version,name,species:kind,avatar}
      if(avatar)setProgress(0)
      const result=avatar?await uploadJson<PetProfile>(url,'PATCH',body,setProgress):await apiRequest<PetProfile>(url,'PATCH',body)
      saved(result)
    }catch(e){
      if(e instanceof ApiError && e.status===401)throw e
      if(e instanceof ApiError && e.latest)setLatest(e.latest as PetProfile)
      else setError(e instanceof Error?e.message:'保存失败，请重试')
    }finally{setProgress(null)}
  }
  return <EditDialog title="编辑宠物档案" busy={busy} close={close}>
    <p>档案 {pet.id.slice(-8)} · {pet.name} · {pet.species}</p>
    <form onSubmit={e=>{e.preventDefault();if(!latest)void run(submit)}}>
      <label>宠物名字<input autoFocus required maxLength={40} disabled={busy} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>种类<select disabled={busy} value={kind} onChange={e=>setKind(e.target.value)}>{species.map(s=><option key={s}>{s}</option>)}</select></label>
      <ImageField label="头像" original={base.has_avatar?avatarUrl(base):null} change={avatar} setChange={setAvatar} run={run} busy={busy}/>
      <UploadProgress percent={progress}/>
      {latest && <div className="pet-conflict"><p role="alert">档案已在其他设备更新。最新资料为 {latest.name} · {latest.species}。</p>
        {latest.has_avatar?<img className="work-cover" src={avatarUrl(latest)} alt="最新档案头像"/>:<p>暂未设置头像</p>}
        <button type="button" disabled={busy} onClick={()=>{
          if(avatar===null && !latest.has_avatar)setAvatar(undefined)
          if(name===base.name)setName(latest.name)
          if(kind===base.species)setKind(latest.species)
          setBase(latest);setLatest(null)
        }}>保留我的改动并合并其余字段</button>
        <button type="button" disabled={busy} onClick={()=>saved(latest)}>采用最新档案</button>
      </div>}
      {error && <p role="alert">{error}</p>}
      <div className="controls"><button className="primary" disabled={busy || !!latest || !name.trim() || (name.trim()===base.name && kind===base.species && avatar===undefined)}>保存档案</button>
        <button type="button" disabled={busy} onClick={close}>取消</button></div>
    </form>
  </EditDialog>
}

export function photoUrl(path:string,entry:PetEntry){
  return path+'/entries/'+entry.id+'/photo?version='+entry.version
}

export function EntryEditor({pet,ownerId,busy,run,close,entry,saved}:EditProps & {entry:PetEntry,saved:(message:string)=>void}){
  const path='/api/pets/'+pet.id
  const [base,setBase]=useState(entry)
  const [activity,setActivity]=useState(entry.activity)
  const [note,setNote]=useState(entry.note)
  const [when,setWhen]=useState(()=>localInput(new Date(entry.occurred_at)))
  const [photo,setPhoto]=useState<string|null|undefined>(undefined)
  const [progress,setProgress]=useState<number|null>(null)
  const [latest,setLatest]=useState<PetEntry|null>(null)
  const [error,setError]=useState('')
  const originalTime=localInput(new Date(base.occurred_at))
  const changed=activity!==base.activity || note.trim()!==base.note || when!==originalTime || photo!==undefined
  function merge(next:PetEntry){
    if(activity===base.activity)setActivity(next.activity)
    if(note===base.note)setNote(next.note)
    if(when===originalTime)setWhen(localInput(new Date(next.occurred_at)))
    if(!next.has_photo && photo===null)setPhoto(undefined)
    setBase(next);setLatest(null)
  }
  async function submit(){
    setError('')
    const instant=new Date(when)
    if(!Number.isFinite(instant.getTime()) || localInput(instant)!==when){
      setError('请填写有效的当地日期和时间')
      return
    }
    const time=when===originalTime?base.occurred_at:instant.toISOString()
    const zone=when===originalTime?base.zone:Intl.DateTimeFormat().resolvedOptions().timeZone
    try{
      const url=path+'/entries/'+entry.id
      const body={ownerId,version:base.version,activity,note,time,zone,photo}
      if(photo){
        setProgress(0)
        await uploadJson(url,'PATCH',body,setProgress)
      }else await apiRequest(url,'PATCH',body)
      saved('更正已保存，时间线已按发生时间重新排列。')
    }catch(e){
      if(e instanceof ApiError && e.status===401)throw e
      if(e instanceof ApiError && e.latest)setLatest(e.latest as PetEntry)
      else setError(e instanceof Error?e.message:'保存失败，请重试')
    }finally{setProgress(null)}
  }
  return <EditDialog title={'更正'+pet.name+'的日常'} busy={busy} close={close}>
    <p>{pet.species} · 档案 {pet.id.slice(-8)} · 录入于 {new Date(entry.created_at).toLocaleString('zh-CN')}</p>
    <form onSubmit={e=>{e.preventDefault();if(changed && !latest)void run(submit)}}>
      <div className="form-grid">
        <label>活动<select disabled={busy} value={activity} onChange={e=>setActivity(e.target.value)}>
          {activities.map(a=><option key={a}>{a}</option>)}
        </select></label>
        <label>发生时间（当地）<input required type="datetime-local" value={when} disabled={busy} onChange={e=>setWhen(e.target.value)}/></label>
      </div>
      <label>备注<textarea maxLength={1000} rows={3} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
      <ImageField label="照片" original={base.has_photo?photoUrl(path,base):null} change={photo} setChange={setPhoto} run={run} busy={busy}/>
      <UploadProgress percent={progress}/>
      {latest && <div className="pet-conflict">
        <p role="alert">其他设备已更改这条记录。请核对最新内容后再保存。</p>
        <p>{new Date(latest.occurred_at).toLocaleString('zh-CN')} · {latest.activity}</p>
        <p>{latest.note||'没有备注'}</p>
        {latest.has_photo?<img className="work-cover" src={photoUrl(path,latest)} alt="最新版本的照片"/>:<p>没有照片</p>}
        <button type="button" disabled={busy} onClick={()=>merge(latest)}>保留我的改动并合并其余字段</button>
        <button type="button" disabled={busy} onClick={()=>saved('已读取最新记录。')}>采用最新记录</button>
      </div>}
      {error && <p role="alert">{error}</p>}
      <div className="controls"><button className="primary" disabled={busy || !!latest || !changed}>保存更正</button>
        <button type="button" disabled={busy} onClick={close}>取消</button></div>
    </form>
  </EditDialog>
}
