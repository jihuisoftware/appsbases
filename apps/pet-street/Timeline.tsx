import {useEffect,useRef,useState} from 'react'
import {apiRequest,ApiError,uploadJson} from '../../shared/api'
import {activities,entryFilters,localInput,type PetEntry,type PetFilters,type PetProfile} from '../../shared/pets'

import {ProfileEditor,EntryEditor,ImageField,photoUrl,UploadProgress} from './PetChanges'

const emptyFilters:PetFilters={activity:'',from:'',until:''}
const dateFormat=new Intl.DateTimeFormat('zh-CN',{dateStyle:'long'})
const timeFormat=new Intl.DateTimeFormat('zh-CN',{timeStyle:'short'})
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
export type Run=(action:()=>Promise<void>)=>Promise<void>

function EntryForm({pet,ownerId,run,busy,onSaved,onDirty}:{pet:PetProfile,ownerId:string,run:Run,busy:boolean,onSaved:()=>void,onDirty:(dirty:boolean)=>void}) {
  const [activity,setActivity]=useState<string>(activities[0])
  const [initialTime]=useState(()=>localInput())
  const timeInput=useRef<HTMLInputElement>(null)
  const [note,setNote]=useState('')
  const [photo,setPhoto]=useState<string|null|undefined>()
  const [savedText,setSavedText]=useState(false)
  const [progress,setProgress]=useState<number|null>(null)
  const [message,setMessage]=useState('')
  const key=useRef(crypto.randomUUID())
  const url='/api/pets/'+pet.id+'/entries'
  return <form className="panel editor" onChange={()=>{onDirty(true);setMessage('')}} onSubmit={e=>{
    e.preventDefault()
    const time=timeInput.current?.value ?? ''
    void run(async()=>{
      if (!savedText) {
        const instant=new Date(time)
        if (!Number.isFinite(instant.getTime()) || localInput(instant)!==time) throw Error('请填写有效的当地日期和时间')
        await apiRequest(url,'POST',{ownerId,id:key.current,activity,note,time:instant.toISOString(),zone})
        setSavedText(true)
        onSaved()
      }
      if (photo) {
        setMessage('文字已保存。');setProgress(0)
        try { await uploadJson(url+'/'+key.current+'/photo','PUT',{ownerId,photo},setProgress) }
        catch(e) {setMessage('文字已保存。可重试照片或移除照片后完成。');throw e}
        finally {setProgress(null)}
        onSaved()
      }
      key.current=crypto.randomUUID()
      setSavedText(false);setPhoto(undefined);setNote('');onDirty(false)
      if (timeInput.current) timeInput.current.value=localInput()
      setMessage('日常已保存')
    })
  }}><h3>给{pet.name}记一笔</h3>
    <div className="form-grid"><label>活动<select disabled={busy || savedText} value={activity} onChange={e=>setActivity(e.target.value)}>
      {activities.map(a=><option key={a}>{a}</option>)}</select></label>
      <label>发生时间（当地）<input ref={timeInput} type="datetime-local" required disabled={busy || savedText} defaultValue={initialTime}/></label></div>
    <label>备注（可选）<textarea maxLength={1000} rows={2} disabled={busy || savedText} value={note} onChange={e=>setNote(e.target.value)}/></label>
    <ImageField key={key.current} label="照片" original={null} change={photo} setChange={setPhoto} run={run} busy={busy} optional/>
    <UploadProgress percent={progress}/>
    <button disabled={busy} className="primary">{savedText ? (photo ? '重试上传照片' : '完成记录') : '保存日常'}</button>
    {message && <p role="status">{message}</p>}
  </form>
}

function EntryList({path,filters,onExpired,edit,locked}:{
  path:string,filters:PetFilters,onExpired:()=>void,edit:(entry:PetEntry)=>void,locked:boolean
}) {
  const [rows,setRows]=useState<PetEntry[]>([])
  const [more,setMore]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [page,setPage]=useState<{before:string,key:string}|null>(null)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let active=true
    setBusy(true);setError('')
    const params=new URLSearchParams({...filters,...page})
    apiRequest<{entries:PetEntry[],more:boolean}>(path+'/entries?'+params).then(result=>{
      if (!active) return
      setRows(prev=>page ? [...new Map([...prev,...result.entries].map(e=>[e.id,e])).values()] : result.entries)
      setMore(result.more)
    }).catch(e=>{
      if (!active) return
      if (e instanceof ApiError && e.status===401) onExpired()
      else setError(e instanceof Error ? e.message : '时间线读取失败')
    }).finally(()=>{if(active)setBusy(false)})
    return ()=>{active=false}
  },[path,filters,page,retry,onExpired])
  return <section className="panel"><h3>日常时间线</h3>{error && <p role="alert">{error} <button onClick={()=>setRetry(r=>r+1)}>重新读取</button></p>}
    {rows.length>0 && <ol className="pet-log">{rows.map((entry,i)=>{
      const day=dateFormat.format(new Date(entry.occurred_at))
      const newDay=i===0 || day!==dateFormat.format(new Date(rows[i-1].occurred_at))
      return <li key={entry.id}>{newDay && <h4>{day}</h4>}<strong>{entry.activity}</strong>
        <time dateTime={entry.occurred_at}>{timeFormat.format(new Date(entry.occurred_at))}</time>{entry.note && <p>{entry.note}</p>}
        {entry.has_photo && <a href={photoUrl(path,entry)} target="_blank" rel="noreferrer">
          <img className="work-cover" loading="lazy" src={photoUrl(path,entry)} alt={entry.activity+'记录的照片'}/>
        </a>}
        <div className="section-row"><small>{day!==dateFormat.format(new Date(entry.created_at)) && '补记 · '}录入于 {new Date(entry.created_at).toLocaleString('zh-CN')} · 发生时区 {entry.zone}</small>
          <button disabled={locked} onClick={()=>edit(entry)}>更正日常</button>
        </div></li>
    })}</ol>}
    {!busy && !error && !rows.length && <p className="empty">{Object.values(filters).some(Boolean)?'当前筛选下没有记录。':'记下今天第一次喂食或玩耍。'}</p>}
    {busy && <p role="status">正在读取日常…</p>}
    {more && !busy && !error && <button onClick={()=>{const last=rows[rows.length-1];setPage({before:last.occurred_at,key:last.id})}}>查看更早记录</button>}
  </section>
}

export function Timeline({pet,ownerId,run,busy,onDirty,onExpired,onProfile}:{
  pet:PetProfile,ownerId:string,run:Run,busy:boolean,onDirty:(dirty:boolean)=>void,onExpired:()=>void,onProfile:(value:PetProfile)=>void
}) {
  const [editing,setEditing]=useState<PetEntry|null>(null)
  const [profileOpen,setProfileOpen]=useState(false)
  const [notice,setNotice]=useState('')
  const [filters,setFilters]=useState(emptyFilters)
  const [revision,setRevision]=useState(0)
  const [photos,setPhotos]=useState(false)
  const [download,setDownload]=useState<{id:string,count:number,expires_at:string}|null>(null)
  const path='/api/pets/'+pet.id
  function refreshEntries(){
    setRevision(v=>v+1)
    setDownload(null)
  }
  useEffect(()=>{
    if(!download)return
    const timer=window.setTimeout(()=>setDownload(null),Math.max(0,Date.parse(download.expires_at)-Date.now()))
    return ()=>window.clearTimeout(timer)
  },[download])
  return <section><div className="toolbar"><div><h2>{pet.name}的日常</h2><span>{pet.species} · {pet.id.slice(-8)}</span></div>
    <button disabled={busy} onClick={()=>{setNotice('');setProfileOpen(true)}}>编辑档案</button></div>
    {profileOpen && <ProfileEditor pet={pet} ownerId={ownerId} run={run} busy={busy} close={()=>setProfileOpen(false)}
      saved={value=>{onProfile(value);setProfileOpen(false);setDownload(null);setNotice('档案已更新。')}}/>}
    {editing && <EntryEditor pet={pet} ownerId={ownerId} run={run} busy={busy} entry={editing} close={()=>setEditing(null)}
      saved={message=>{setEditing(null);refreshEntries();setNotice(message)}}/>}
    {notice && <p role="status">{notice}</p>}
    <EntryForm pet={pet} ownerId={ownerId} run={run} busy={busy} onDirty={onDirty} onSaved={()=>{refreshEntries();setNotice('')}}/>
    <form className="panel editor" onSubmit={e=>{
      e.preventDefault();const form=new FormData(e.currentTarget)
      void run(async()=>{setFilters(entryFilters(String(form.get('activity')),String(form.get('start')),String(form.get('end'))));setDownload(null)})
    }} onReset={()=>{setFilters(emptyFilters);setDownload(null)}}><h3>筛选日常</h3>
      <div className="form-grid"><label>开始日期<input type="date" name="start"/></label><label>结束日期<input type="date" name="end"/></label></div>
      <label>活动类别<select name="activity"><option value="">全部活动</option>{activities.map(a=><option key={a}>{a}</option>)}</select></label>
      <div className="controls"><button disabled={busy}>应用筛选</button><button type="reset" disabled={busy}>清除筛选</button></div></form>
    <EntryList key={JSON.stringify([filters,revision])} path={path} filters={filters} onExpired={onExpired} locked={busy} edit={entry=>{setNotice('');setEditing(entry)}}/>
    <section className="panel separated"><h3>导出{pet.name}的日常</h3>
      <p>{filters.from ? dateFormat.format(new Date(filters.from)):'最早记录'} 至 {filters.until ? dateFormat.format(new Date(Date.parse(filters.until)-1)):'现在'} · {filters.activity || '全部活动'}</p>
      <label className="inline"><input type="checkbox" checked={photos} disabled={busy} onChange={e=>{setPhotos(e.target.checked);setDownload(null)}}/>包含照片</label>
      <button disabled={busy} onClick={()=>void run(async()=>{setDownload(await apiRequest(path+'/exports','POST',{ownerId,...filters,photos}))})}>生成 JSON 导出</button>
      {download && <p role="status"><a className="text-link" href={'/api/pets/exports/'+download.id} download>下载 {download.count} 条记录</a> · {timeFormat.format(new Date(download.expires_at))} 到期</p>}
    </section></section>
}
