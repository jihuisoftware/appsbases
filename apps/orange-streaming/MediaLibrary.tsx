import {useEffect,useRef,useState} from 'react'
import {AccountForm} from '../../shared/AccountForm'
import {ApiError,apiRequest} from '../../shared/api'
import {mediaTime,type MediaDesk,type MediaItem,type Playback} from '../../shared/media'
import {LibraryPlayer} from './LibraryPlayer'
import {BookmarkPlayer,PersonalSources} from './PersonalSources'

const base='/api/media'
type Run=(action:()=>Promise<void>)=>Promise<void>
function CatalogEditor({desk,item,busy,save}:{desk:MediaDesk,item:MediaItem|null,busy:boolean,save:(data:object)=>void}) {
  const [asset,setAsset]=useState(item?.asset_id ?? desk.assets[0]?.id ?? '')
  const [title,setTitle]=useState(item?.title ?? desk.assets[0]?.title ?? '')
  const meta=desk.assets.find(a=>a.id===asset)
  const until=item?.until?new Date(item.until):null
  const date=until?new Date(until.getTime()-until.getTimezoneOffset()*60000).toISOString().slice(0,16):''
  return <form className="panel editor" onSubmit={e=>{
    e.preventDefault();const form=new FormData(e.currentTarget)
    save({assetId:asset,title,viewer:form.get('viewer'),until:form.get('until')?new Date(String(form.get('until'))).toISOString():null})
  }}><h3>{item?'编辑片目':'登记片目'}</h3>
    <p>团队编号 <code>{desk.user.team_id}</code></p>
    {desk.assets.length===0?<p>还没有受控素材。使用项目中的 prepare-media.py 将获授权的视频加入本团队，再刷新片库。</p>:<>
      <label>受控素材<select disabled={busy} value={asset} onChange={e=>{setAsset(e.target.value);setTitle(desk.assets.find(a=>a.id===e.target.value)?.title ?? '')}}>{desk.assets.map(a=><option key={a.id} value={a.id}>{a.title} · {mediaTime(a.duration)} · {a.id.slice(-8)}</option>)}</select></label>
      <p>{meta?.source}</p><label>片名<input required maxLength={140} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label>允许观看<select name="viewer" defaultValue={item?.viewer ?? ''}><option value="">全体本团队成员</option>{desk.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>授权截止时间（当地，可选）<input name="until" type="datetime-local" defaultValue={date}/></label>
      <button disabled={busy} className="primary">保存待上架片目</button>
    </>}</form>
}

export function MediaLibrary() {
  const [desk,setDesk]=useState<MediaDesk|null>(null)
  const [ready,setReady]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [editor,setEditor]=useState<MediaItem|null|undefined>(undefined)
  const [current,setCurrent]=useState<{item:MediaItem,lease:Playback,preview:boolean}|null>(null)
  const [bookmark,setBookmark]=useState<string|null>(null)
  const pending=useRef(false)
  const draftId=useRef(crypto.randomUUID())
  function signOut(){setDesk(null);setCurrent(null);setBookmark(null);setEditor(undefined)}
  async function load(){
    try {
      const data=await apiRequest<MediaDesk>(base+'/')
      setDesk(data);setCurrent(value=>value && data.items.some(i=>i.id===value.item.id && i.version===value.item.version)?value:null)
    } catch(e){if(e instanceof ApiError && e.status===401)signOut();else throw e}
    finally{setReady(true)}
  }
  const run:Run=async action=>{
    if(pending.current)return
    pending.current=true;setBusy(true);setError('')
    try{await action()}catch(e){
      setError(e instanceof Error?e.message:'操作失败，请重试')
      if(e instanceof ApiError && e.status===401)signOut()
      if(e instanceof ApiError && [409,403].includes(e.status)){setEditor(undefined);await load().catch(()=>{})}
    }finally{pending.current=false;setBusy(false)}
  }
  useEffect(()=>{void load().catch(e=>setError(e.message))},[])
  if(!ready)return <p role="status">正在读取媒体库…</p>
  if(!desk)return <>{error && <p role="alert">{error} <button onClick={()=>run(load)}>重新连接</button></p>}<AccountForm loginHeading="登录团队媒体库" onSignedIn={load}/></>
  const ownerId=desk.user.id
  const personal=desk.bookmarks.find(source=>source.id===bookmark)
  function play(item:MediaItem,preview:boolean){void run(async()=>{
    const lease=await apiRequest<Playback>(base+'/items/'+item.id+'/play','POST',{ownerId,preview})
    setBookmark(null);setCurrent({item,lease,preview})
  })}
  function change(item:MediaItem,action:string){void run(async()=>{
    await apiRequest(base+'/items/'+item.id+'/'+action,'POST',{ownerId,version:item.version})
    await load();setEditor(undefined)
  })}
  return <section><div className="toolbar"><div><h2>团队媒体库</h2><p>{desk.user.name} · {desk.user.admin?'媒体管理员':'受邀成员'}</p></div><div className="controls">
    <button disabled={busy} onClick={()=>run(load)}>刷新片库</button>
    {desk.user.admin && <button disabled={busy} onClick={()=>{setEditor(editor===null?undefined:null);draftId.current=crypto.randomUUID()}}>登记片目</button>}
    <button disabled={busy} onClick={()=>run(async()=>{await apiRequest('/api/operations/logout','POST',{});signOut()})}>退出登录</button></div></div>
    {error && <p role="alert">{error}</p>}
    {editor!==undefined && desk.user.admin && <CatalogEditor key={editor?.id ?? (desk.assets.length?'new':'empty')} desk={desk} item={editor} busy={busy} save={data=>void run(async()=>{
      if(editor)await apiRequest(base+'/items/'+editor.id+'/edit','PATCH',{...data,ownerId,version:editor.version})
      else await apiRequest(base+'/items','POST',{...data,ownerId,id:draftId.current})
      setEditor(undefined);await load()
    })}/>}
    {current && <LibraryPlayer key={current.lease.id} {...current} ownerId={ownerId}/>}
    {personal && <BookmarkPlayer key={personal.id} source={personal}/>}
    <section className="panel separated"><h3>片目</h3>{desk.items.length===0 && <p className="empty">当前账号暂无可观看的片目。</p>}
      {desk.items.map(i=>{
        const expired=!!i.until && Date.parse(i.until)<=Date.now()
        const resume=i.position>0 && i.position<i.duration-Math.min(1,i.duration*.02)
        return <article className="separated" key={i.id}><h3>{i.title}</h3><p>{mediaTime(i.duration)} · HLS / MP4 · {i.captions?'含字幕':'无字幕'}</p>
          <p>{i.source} · {i.viewer?(desk.members.find(m=>m.id===i.viewer)?.name ?? '指定成员'):'本团队'}{i.until && ' · 有效至 '+new Date(i.until).toLocaleString('zh-CN')}</p>
          <div className="controls">{i.published && !expired && (!i.viewer || i.viewer===ownerId) && <button disabled={busy} onClick={()=>play(i,false)}>{resume?'从 '+mediaTime(i.position)+' 继续':i.position>0?'重新播放':'开始播放'}</button>}
            {desk.user.admin && <><span>{i.published?'已上架':'待上架'} · v{i.version}</span><button disabled={busy || expired} onClick={()=>play(i,true)}>预览</button>
            {!i.published && <button disabled={busy} onClick={()=>setEditor(i)}>编辑</button>}
            <button disabled={busy || (!i.published && expired)} onClick={()=>change(i,i.published?'withdraw':'publish')}>{i.published?'下架':'上架'}</button></>}
          </div></article>
      })}</section>
    <PersonalSources key={ownerId} desk={desk} busy={busy} run={run} reload={load}
      play={source=>{setCurrent(null);setBookmark(source.id)}}/>
  </section>
}
