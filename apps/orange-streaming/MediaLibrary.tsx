import {Upload,Subtitles} from './Upload'
import './library.css'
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
    save({assetId:asset,title,category:form.get('category'),tags:form.get('tags'),viewer:form.get('viewer'),until:form.get('until')?new Date(String(form.get('until'))).toISOString():null})
  }}><h3>{item?'编辑片目':'登记片目'}</h3>
    <p>团队编号 <code>{desk.user.team_id}</code></p>
    {desk.assets.length===0?<p>还没有受控素材。使用项目中的 prepare-media.py 将获授权的视频加入本团队，再刷新片库。</p>:<>
      <label>受控素材<select disabled={busy} value={asset} onChange={e=>{setAsset(e.target.value);setTitle(desk.assets.find(a=>a.id===e.target.value)?.title ?? '')}}>{desk.assets.map(a=><option key={a.id} value={a.id}>{a.title} · {mediaTime(a.duration)} · {a.id.slice(-8)}</option>)}</select></label>
      <p>{meta?.source}</p><label>片名<input required maxLength={140} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <div className="form-grid">
        <label>分类<input name="category" maxLength={60} defaultValue={item?.category}/></label>
        <label>标签<input name="tags" maxLength={160} defaultValue={item?.tags} placeholder="用逗号分隔"/></label>
      </div>
      <label>允许观看<select name="viewer" defaultValue={item?.viewer ?? ''}><option value="">全体本团队成员</option>{desk.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>授权截止时间（当地，可选）<input name="until" type="datetime-local" defaultValue={date}/></label>
      <button disabled={busy} className="primary">保存待上架片目</button>
    </>}</form>
}

export function MediaLibrary() {
  const [desk,setDesk]=useState<MediaDesk|null>(null)
  const [query,search]=useState('')
  const [category,choose]=useState('')
  const [scope,filter]=useState('')
  const [uploaded,select]=useState('')
  const [ready,setReady]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [editor,setEditor]=useState<MediaItem|null|undefined>(undefined)
  const [current,setCurrent]=useState<{item:MediaItem,lease:Playback,preview:boolean}|null>(null)
  const [bookmark,setBookmark]=useState<string|null>(null)
  const pending=useRef(false)
  const draftId=useRef(crypto.randomUUID())
  function signOut(){search('');choose('');filter('');select('');setDesk(null);setCurrent(null);setBookmark(null);setEditor(undefined)}
  async function load(){
    try {
      const data=await apiRequest<MediaDesk>(base+'/')
      if(desk && desk.user.id!==data.user.id)signOut()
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
  useEffect(()=>{
    const target=new URLSearchParams(location.search).get('item')
    if(target && desk?.items.some(i=>i.id===target))document.getElementById('media-'+target)?.scrollIntoView({block:'center'})
  },[ready,desk?.user.id])
  if(!ready)return <p role="status">正在读取媒体库…</p>
  if(!desk)return <>{error && <p role="alert">{error} <button onClick={()=>run(load)}>重新连接</button></p>}<AccountForm loginHeading="登录团队媒体库" onSignedIn={load}/></>
  const ownerId=desk.user.id
  const personal=desk.bookmarks.find(source=>source.id===bookmark)
  function play(item:MediaItem,preview:boolean){void run(async()=>{
    const lease=await apiRequest<Playback>(base+'/items/'+item.id+'/play','POST',{ownerId,preview})
    setBookmark(null);setCurrent({item,lease,preview});await load()
  })}
  const list=desk.lists.find(l=>l.id===scope)
  const visible=desk.items.filter(i=>
    [i.title,i.category,i.tags,i.source].join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
    (!category||category===i.category) &&
    (!scope|| (scope==='favorites'?i.favorite:scope==='history'?i.watched_at:i.lists.includes(scope))))
  if(scope==='history')visible.sort((a,b)=>Date.parse(b.watched_at!)-Date.parse(a.watched_at!))
  const playable=visible.filter(i=>i.published && (!i.viewer||i.viewer===ownerId) && (!i.until||Date.parse(i.until)>Date.now()))
  const index=playable.findIndex(i=>i.id===current?.item.id)
  const next=list && index>=0 && !current?.preview?playable[index+1]:undefined
  function organize(body:object,route='/organize',method='POST'){
    void run(async()=>{
      await apiRequest(base+route,method,{...body,ownerId})
      if(method==='DELETE')filter('')
      await load()
    })
  }
  function change(item:MediaItem,action:string){void run(async()=>{
    await apiRequest(base+'/items/'+item.id+'/'+action,'POST',{ownerId,version:item.version})
    await load();setEditor(undefined)
  })}
  return <section className="library"><div className="toolbar"><div><h2>团队媒体库</h2><p>{desk.user.name} · {desk.user.admin?'媒体管理员':'受邀成员'}</p></div><div className="controls">
    <button disabled={busy} onClick={()=>run(load)}>刷新片库</button>
    {desk.user.admin && <button disabled={busy} onClick={()=>{select('');setEditor(editor===null?undefined:null);draftId.current=crypto.randomUUID()}}>登记片目</button>}
    <button disabled={busy} onClick={()=>run(async()=>{await apiRequest('/api/operations/logout','POST',{});signOut()})}>退出登录</button></div></div>
    {error && <p role="alert">{error}</p>}
    {desk.storage && <div className="storage">
      <div>已用 {(desk.storage.used/1048576).toFixed(1)} MiB / {desk.storage.capacity/1048576} MiB
        <progress max={desk.storage.capacity} value={desk.storage.used}/></div>
      <strong>{desk.assets.length} 份素材 · {desk.items.filter(i=>i.published).length} 部上架 · {desk.items.reduce((sum,i)=>sum+Number(i.plays),0)} 次点播</strong>
    </div>}
    {desk.user.admin && <details className="panel separated"><summary>未使用的素材</summary>
      <p>仅列出没有片目引用的素材。清理会永久删除对应视频、封面、字幕和分片。</p>
      {desk.assets.filter(asset=>!desk.items.some(i=>i.asset_id===asset.id)).map(asset=><div key={asset.id} className="toolbar">
        <span>{asset.title} · {asset.id.slice(-8)}</span><button disabled={busy} onClick={()=>{
          if(confirm('永久删除未使用素材「'+asset.title+'」？'))void run(async()=>{
            await apiRequest(base+'/assets','DELETE',{ownerId,assetId:asset.id})
            setEditor(undefined);select('');await load()
          })
        }}>清理素材</button></div>)}
    </details>}
    {desk.user.admin && <Upload key={ownerId} owner={ownerId} complete={async asset=>{
      await load();select(asset);setEditor(null);draftId.current=crypto.randomUUID()
    }}/>}
    {editor!==undefined && desk.user.admin && <CatalogEditor key={editor?.id ?? (uploaded||(desk.assets.length?'new':'empty'))} desk={uploaded?{...desk,assets:[...desk.assets].sort((a,b)=>Number(b.id===uploaded)-Number(a.id===uploaded))}:desk} item={editor} busy={busy} save={data=>void run(async()=>{
      if(editor)await apiRequest(base+'/items/'+editor.id+'/edit','PATCH',{...data,ownerId,version:editor.version})
      else await apiRequest(base+'/items','POST',{...data,ownerId,id:draftId.current})
      setEditor(undefined);await load()
    })}/>}
    {current && <LibraryPlayer next={next?()=>play(next,false):undefined} key={current.lease.id} {...current} ownerId={ownerId}/>}
    {personal && <BookmarkPlayer key={personal.id} source={personal}/>}
    <section className="panel separated">
      <div className="controls">
        <label>搜索片库<input type="search" placeholder="片名、分类、标签、来源" value={query} onChange={e=>search(e.target.value)}/></label>
        <label>分类筛选<select value={category} onChange={e=>choose(e.target.value)}><option value="">全部分类</option>
          {[...new Set(desk.items.map(i=>i.category).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>播放列表<select value={scope} onChange={e=>filter(e.target.value)}><option value="">全部片目</option>
          <option value="favorites">我的收藏</option><option value="history">观看历史</option>
          {desk.lists.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
        {list && <button disabled={busy} onClick={()=>{if(confirm('删除列表「'+list.title+'」？片目保留。'))organize({list:list.id},'/lists','DELETE')}}>删除列表</button>}
      </div>
      <form className="list-builder" onSubmit={e=>{e.preventDefault();organize({title:new FormData(e.currentTarget).get('title')},'/lists');e.currentTarget.reset()}}>
        <input required aria-label="新列表名称" name="title" maxLength={60} placeholder="新建私人播放列表"/><button disabled={busy}>创建列表</button>
      </form>
      <h3>{list?.title||'片目'} · {visible.length}</h3>
      {!visible.length && <p className="empty">暂无匹配的片目。</p>}
      {visible.map(i=>{
        const expired=!!i.until && Date.parse(i.until)<=Date.now()
        const resume=i.position>0 && i.position<i.duration-Math.min(1,i.duration*.02)
        return <article className="separated media-entry" id={'media-'+i.id} key={i.id}>
          {i.variants && !expired && <img loading="lazy" alt={i.title+'封面'} src={base+'/items/'+i.id+'/poster?v='+i.version}/>}
          <div><small>{i.category||'未分类'}　{i.tags} {desk.user.admin?' · '+i.plays+' 次点播':''}</small>
          <h3>{i.title}</h3><p>{mediaTime(i.duration)} · HLS / MP4 · {i.captions?'含字幕':'无字幕'}</p>
          <p>{i.source} · {i.viewer?(desk.members.find(m=>m.id===i.viewer)?.name ?? '指定成员'):'本团队'}{i.until && ' · 有效至 '+new Date(i.until).toLocaleString('zh-CN')}</p>
          <div className="controls">{i.published && !expired && (!i.viewer || i.viewer===ownerId) && <button disabled={busy} onClick={()=>play(i,false)}>{resume?'从 '+mediaTime(i.position)+' 继续':i.position>0?'重新播放':'开始播放'}</button>}
            {desk.user.admin && <><span>{i.published?'已上架':'待上架'} · v{i.version}</span><button disabled={busy || expired} onClick={()=>play(i,true)}>预览</button>
            {!i.published && <button disabled={busy} onClick={()=>setEditor(i)}>编辑</button>}
            <button disabled={busy || (!i.published && expired)} onClick={()=>change(i,i.published?'withdraw':'publish')}>{i.published?'下架':'上架'}</button></>}
          </div>
          {i.published && !expired && (!i.viewer || i.viewer===ownerId) && <div className="controls">
            <button disabled={busy} aria-pressed={i.favorite} onClick={()=>organize({item:i.id,active:!i.favorite})}>{i.favorite?'取消收藏':'收藏片目'}</button>
            {desk.lists.map(l=><button key={l.id} disabled={busy} aria-pressed={i.lists.includes(l.id)}
              onClick={()=>organize({item:i.id,list:l.id,active:!i.lists.includes(l.id)})}>{i.lists.includes(l.id)?'移出':'加入'}「{l.title}」</button>)}
            {i.watched_at && <small>上次打开 {new Date(i.watched_at).toLocaleString()}</small>}
          </div>}
          {!i.published && desk.user.admin && <Subtitles item={i} owner={ownerId} refresh={load}/>}
          </div></article>
      })}</section>
    <PersonalSources key={ownerId} desk={desk} busy={busy} run={run} reload={load}
      play={source=>{setCurrent(null);setBookmark(source.id)}}/>
  </section>
}
