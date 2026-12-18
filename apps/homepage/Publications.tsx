import { useEffect, useState } from 'react'
import {usePublication} from '../../shared/usePublication'
import { ApiError, apiRequest } from '../../shared/api'
import { AccountForm } from '../../shared/AccountForm'
import {Artwork,inDirectory} from '../../shared/ui'
import {projects} from '../../shared/projects'
import {sharePath,type WorkText} from '../../shared/publication'
import {StoryContent,WorkList,type WorkCard} from './PublishedWorks'

type Text = WorkText
type Revision = Text & {version:number,cover:string|null}
type Kind = 'work' | 'profile'
type Profile = {name:string,bio:string}
type PublishedProfile = Profile & {id:string,version:number}
type Work = Text & {kind:Kind,id:string,author:string,draft:number,published:number|null,cover:string|null}
type Desk = {user:{id:string,role:'editor'|'publisher'},works:Work[],profile:PublishedProfile|null}
const blank:Text = {title:'',summary:'',body:'',category:'',experience:'',cover_credit:'',cover_alt:''}
const path = '/api/publications'
const reason = (e:unknown) => e instanceof Error ? e.message : '请求失败，请重试'

function DraftEditor({work,kind,actorId,localProfile,onDone}:{work:Work|null,kind:Kind,actorId:string,localProfile:Profile|null,onDone:(saved:boolean)=>void}) {
  const profile = kind==='profile'
  const [id]=useState(()=>work?.id || crypto.randomUUID())
  const [text,setText]=useState<Text>(work ?? blank)
  const [cover,setCover]=useState<string|null>(work?.cover ?? null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const dirty=cover!==(work?.cover??null) || Object.keys(blank).some(key=>text[key as keyof Text]!== (work??blank)[key as keyof Text])
  useEffect(()=>{
    if(!dirty)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  return <form className="panel editor" onSubmit={async e=>{
    e.preventDefault(); setBusy(true); setError('')
    try {
      await apiRequest(path+(work ? '/'+id+'/draft' : '/drafts'),work ? 'PATCH':'POST',
        {id,kind,actorId,version:work?.draft,title:text.title,summary:text.summary,body:text.body,cover,
          category:text.category,experience:text.experience,cover_alt:text.cover_alt,cover_credit:text.cover_credit})
      onDone(true)
    } catch(e){setError(reason(e))} finally {setBusy(false)}
  }}><h3>{profile ? '个人简介草稿' : '作品草稿'} {work && 'v'+work.draft}</h3>
    <fieldset className="draft-fields" disabled={busy}>
    {profile && localProfile && <button type="button" disabled={busy} onClick={()=>setText({...blank,title:localProfile.name,summary:'',body:localProfile.bio})}>从本机简介填入</button>}
    <label>{profile ? '显示名称' : '作品名'}<input required maxLength={profile ? 60 : 140} value={text.title} onChange={e=>setText({...text,title:e.target.value})}/></label>
    {!profile && <div className="form-grid">
      <label>作品分类<input maxLength={40} placeholder="例如：产品设计" value={text.category} onChange={e=>setText({...text,category:e.target.value})}/></label>
      <label>体验地址<input maxLength={1024} list="experience-links" placeholder={inDirectory?'选择站内应用或填写 HTTPS 地址':'填写 HTTPS 地址'}
        value={text.experience} onChange={e=>setText({...text,experience:e.target.value})}/></label>
      {inDirectory && <datalist id="experience-links">{projects.map(item=><option key={item.slug} value={'/apps/'+item.slug+'/'}>{item.name}</option>)}</datalist>}
    </div>}
    {!profile && <label>摘要<textarea required maxLength={400} value={text.summary} onChange={e=>setText({...text,summary:e.target.value})}/></label>}
    <label>{profile ? '个人介绍' : '正文'}<textarea required={!profile} rows={profile ? 3 : 6} maxLength={profile ? 500 : 20000} value={text.body} onChange={e=>setText({...text,body:e.target.value})}/></label>
    {!profile && <label>封面（PNG 或 JPEG，最多 256 KB）<input type="file" accept="image/png,image/jpeg" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0]; if (!file) return
      if (file.size>262144) {setError('封面超过 256 KB');return}
      const reader=new FileReader(); setBusy(true);setError('')
      reader.onload=()=>{setCover(String(reader.result));setBusy(false)}
      reader.onerror=()=>{setError('封面读取失败');setBusy(false)}
      reader.readAsDataURL(file)
    }}/></label>}
    {cover && <><img className="work-cover" src={cover} alt={text.cover_alt||'草稿封面'}/>
      <label>图片说明<input maxLength={200} value={text.cover_alt} onChange={e=>setText({...text,cover_alt:e.target.value})}/></label>
      <label>来源与署名<input maxLength={200} value={text.cover_credit} onChange={e=>setText({...text,cover_credit:e.target.value})}/></label>
      <button type="button" disabled={busy} onClick={()=>{setCover(null);setText({...text,cover_alt:'',cover_credit:''})}}>移除封面</button></>}
    </fieldset>
    {error && <p role="alert">{error}</p>}<div className="controls"><button className="primary" disabled={busy}>保存草稿</button><button type="button" disabled={busy} onClick={()=>{if(!dirty || window.confirm('放弃未保存的修改？'))onDone(false)}}>取消</button></div>
  </form>
}

type Action='publish'|'withdraw'
type PublicationEvent={id:string,action:Action,actor:string,version:number,occurred_at:string}
type Preview={work:Work,revisions:Revision[],version:number,events:PublicationEvent[]}

function Review({preview,desk,busy,choose,apply}:{preview:Preview,desk:Desk,busy:boolean,choose:(version:number)=>void,apply:(action:Action)=>void}){
  const [mobile,setMobile]=useState(false)
  const [decision,confirm]=useState<Action|null>(null)
  const {work,revisions,version}=preview
  const selected=revisions.find(item=>item.version===version)
  if(!selected)return <p role="alert">无法读取该版本，请刷新工作台。</p>
  const published=revisions.find(item=>item.version===work.published)
  const profile=work.kind==='profile'
  const url=profile?new URL('./',location.href).href:new URL(sharePath(work.id),location.origin).href
  return <section className={'panel '+(mobile?'preview-mobile':'')}>
    <div className="toolbar"><label className="inline">私有预览<select value={version} disabled={busy} onChange={e=>{
      confirm(null);choose(Number(e.target.value))
    }}>{revisions.map(r=><option key={r.version} value={r.version}>版本 {r.version}</option>)}</select></label>
      <button aria-pressed={mobile} onClick={()=>setMobile(!mobile)}>{mobile?'切换到桌面宽度':'预览手机宽度'}</button>
    </div>
    <StoryContent work={selected} cover={selected.cover}/>
    {selected.experience && <p className="preview-address">体验地址 · {selected.experience}</p>}
    <details className="publication-events"><summary>最近 30 条发布记录</summary>
      {preview.events.length?<ol>{preview.events.map(event=><li key={event.id}>
        {new Date(event.occurred_at).toLocaleString('zh-CN')} · {event.actor} · {event.action==='publish'?'发布':'撤回'}版本 {event.version}
      </li>)}</ol>:<p>暂无发布记录。</p>}
    </details>
    {desk.user.role==='publisher' && <>
      {profile && desk.profile && <p>当前公开简介为「{desk.profile.name}」版本 {desk.profile.version}。</p>}
      {decision?<div className="confirmation">
        {decision==='publish'?<p>即将公开「{selected.title}」版本 {version}。访客可从以下地址查看。</p>:
          <p>即将撤回「{published?.title}」版本 {work.published}。{profile?'主页将恢复默认介绍。':'作品列表、分享页和封面地址将停止提供此版本。'}</p>}
        <p>{url}</p>
        <div className="controls">
          <button className="primary" disabled={busy} onClick={()=>apply(decision)}>{decision==='publish'?'确认发布':'确认撤回'}</button>
          <button disabled={busy} onClick={()=>confirm(null)}>取消</button>
        </div>
      </div>:<div className="controls">
        <button disabled={busy || version===work.published} onClick={()=>confirm('publish')}>发布版本 {version}</button>
        {published && <button disabled={busy} onClick={()=>confirm('withdraw')}>撤回公开版本 {published.version}</button>}
      </div>}
    </>}
  </section>
}

export function Publications({localProfile}:{localProfile:Profile|null}) {
  const profileRequest=usePublication<PublishedProfile|null>('profile')
  const listRequest=usePublication<WorkCard[]>('')
  const profile=profileRequest.data
  const works=listRequest.data??[]
  const [kind,setKind]=useState<Kind>('work')
  const [desk,setDesk]=useState<Desk|null>(null)
  const [editing,setEditing]=useState<Work|null|undefined>(undefined)
  const [preview,setPreview]=useState<Preview|null>(null)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [login,setLogin]=useState(false)
  const [busy,setBusy]=useState(false)
  async function loadDesk() {
    const data=await apiRequest<Desk>(path+'/desk')
    setDesk(data);setLogin(false)
  }
  async function act(action:()=>Promise<void>) {
    setBusy(true);setError('');setNotice('')
    try {await action()}
    catch(e){setError(reason(e));if(e instanceof ApiError && (e.status===401||e.status===403)){
      setLogin(e.status===401);setDesk(null);setEditing(undefined);setPreview(null)
    }} finally {setBusy(false)}
  }
  const revision=preview?.revisions.find(r=>r.version===preview.version)
  async function publish(action:'publish'|'withdraw') {
    if (!desk || !preview || !revision) return
    const work=preview.work
    const current=desk?.profile
    await apiRequest(path+'/'+work.id+'/'+action,'POST',{actorId:desk.user.id,version:revision.version,expectedPublished:work.published,
      expectedProfile:current ? current.id+'/'+current.version : null})
    setPreview(null)
    if(work.kind==='profile')profileRequest.reload()
    else listRequest.reload()
    setNotice(action==='publish'?'所选版本已发布':'公开版本已撤回')
    await loadDesk()
  }
  const locked=busy || editing!==undefined
  const ownProfile=desk?.works.find(w=>w.kind==='profile' && w.author===desk.user.id)
  return <section><div className="profile"><div><p className="eyebrow">个人主页</p>
    <h2>{profile?.name || 'APPSBASES 作品集'}</h2>
    <p className="bio">{profile ? profile.bio : '浏览已发布的作品和可体验的项目。'}</p>
    {profileRequest.error && <p role="alert">{profileRequest.error} <button onClick={profileRequest.reload}>重新读取简介</button></p>}
    <a className="text-link" href="?view=local">我的本机简介</a></div><div className="portrait steps-surface"><Artwork shape="steps"/></div></div>
    <div id="published" className="toolbar"><h2>已发布作品</h2><button disabled={locked} onClick={()=>act(async()=>{await loadDesk();setPreview(null);setEditing(undefined)})}>{desk ? '刷新工作台' : '作品发布工作台'}</button></div>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {login && <AccountForm onSignedIn={()=>act(loadDesk)}/>}
    {listRequest.error && <p role="alert">{listRequest.error} <button onClick={listRequest.reload}>重新读取作品</button></p>}
    {works.length ? <WorkList works={works}/> : !listRequest.error && <p className="empty">{listRequest.data ? '暂无已发布作品。' : '正在读取公开作品…'}</p>}
    {desk && <section className="panel separated"><div className="section-row"><h3>工作台 · {desk.user.role==='publisher'?'发布负责人':'编辑者'}</h3>
      <div className="controls"><button disabled={locked} onClick={()=>{setEditing(null);setKind('work');setPreview(null)}}>新建作品草稿</button>
      <button disabled={locked} onClick={()=>{setEditing(ownProfile ?? null);setKind('profile');setPreview(null)}}>编辑个人简介草稿</button>
      <button disabled={locked} onClick={()=>act(async()=>{
        await apiRequest('/api/operations/logout','POST',{});setDesk(null);setEditing(undefined);setPreview(null);setLogin(false)
      })}>退出登录</button></div></div>
      <ul>{desk.works.map(w=><li key={w.id}><strong>{w.title}</strong> · {w.kind==='profile' ? '个人简介' : '作品'} · 草稿 v{w.draft} · {w.published ? '公开 v'+w.published : '未公开'}
        <div className="controls">{w.author===desk.user.id && <button disabled={locked} onClick={()=>{setEditing(w);setKind(w.kind);setPreview(null)}}>编辑</button>}
        <button disabled={locked} onClick={()=>act(async()=>{
          const [revisions,events]=await Promise.all([
            apiRequest<Revision[]>(path+'/'+w.id+'/revisions'),apiRequest<PublicationEvent[]>(path+'/'+w.id+'/events')
          ])
          setPreview({work:w,revisions,events,version:w.draft});setEditing(undefined)
        })}>预览版本</button></div></li>)}</ul>
      {editing!==undefined && <DraftEditor key={editing?.id || kind} kind={kind} actorId={desk.user.id} localProfile={localProfile} work={editing} onDone={saved=>{setEditing(undefined);if(saved)void act(async()=>{await loadDesk();setNotice('私有草稿已保存')})}}/>}
      {preview && <Review key={preview.work.id+':'+preview.work.draft} preview={preview} desk={desk} busy={busy}
        choose={version=>setPreview({...preview,version})} apply={action=>void act(()=>publish(action))}/>}
    </section>}</section>
}
