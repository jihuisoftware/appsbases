import {LayoutEditor} from './LayoutEditor'
import {initialLayout} from '../../shared/products'
import {useEffect,useState} from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import {apiRequest,ApiError} from '../../shared/api'
import {usePublication} from '../../shared/usePublication'
import {AccountForm} from '../../shared/AccountForm'
import {themes,type SiteContent,type SiteDesk,type PublicSite,type SiteDraft} from '../../shared/products'
import {preparePhoto} from '../../shared/preparePhoto'
import './sites.css'

const base='/api/publications/sites/'
const empty:SiteContent={name:'',bio:'',theme:'薄荷',links:[],avatar:'',banner:'',articles:[],photos:[]}

function Page({data,live}:{data:SiteContent,live?:PublicSite}){
  const [query,search]=useState('')
  const [category,choose]=useState('')
  const selected=new URLSearchParams(location.search).get('article')
  const layout=data.layout??initialLayout
  const sections={
    links:<nav className="controls">{data.links.filter(url=>url.startsWith('https://')).map((url,i)=><a className="text-link" key={i} href={url} target="_blank" rel="noreferrer">{url}</a>)}</nav>,
    photos:!!data.photos.length && <><h3>相册</h3><div className="site-album">{data.photos.map((p,i)=>
        <figure key={i}><img src={p.image} alt={p.caption}/><figcaption>{p.caption}</figcaption></figure>)}</div></>,
    works:live && !!live.works.length && <><h3>公开作品</h3>{live.works.map(w=><article key={w.id}>
        <a className="text-link" href={'/works/'+w.id}>{w.title} ↗</a><p>{w.summary}</p>
      </article>)}</>,
    articles:!!data.articles.length && <><div className="toolbar"><h3>文章</h3><div className="controls">
        <input type="search" aria-label="搜索文章" placeholder="搜索标题、内容或标签" value={query} onChange={e=>search(e.target.value)}/>
        <select aria-label="文章分类" value={category} onChange={e=>choose(e.target.value)}><option value="">全部分类</option>
          {[...new Set(data.articles.map(a=>a.category).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select>
      </div></div>
      {data.articles.filter(a=>(!category||category===a.category)&&[a.title,a.body,a.tags].join(' ').toLowerCase().includes(query.toLowerCase())).map(a=>
        <details key={a.id} open={a.id===selected||!live||data.articles.length===1}>
          <summary>{a.title} <small>{a.category} {a.tags}</small></summary>
          <Markdown skipHtml remarkPlugins={[gfm]} components={{img:({alt})=><span>{alt}</span>,a:({href,children})=>
            href?.startsWith('https://')?<a className="text-link" href={href} rel="noreferrer">{children}</a>:<span>{children}</span>}}>{a.body}</Markdown>
          {live && <a className="text-link" href={'?site='+live.handle+'&article='+a.id+'#guest'}>评论这篇文章</a>}
        </details>)}</>
  }
  return <section className="personal-site" data-theme={data.theme} data-center={layout.center}
    data-serif={layout.serif} data-cover={layout.cover} data-columns={layout.columns}>
    {data.banner && <img className="site-banner" src={data.banner} alt="主页背景"/>}
    <div className="site-content">
      {data.avatar && <img className="site-avatar" src={data.avatar} alt="头像"/>}
      <h2>{data.name||'未命名主页'}</h2><p>{data.bio}</p>
      {layout.order.filter(key=>!layout.hidden.includes(key)).map(key=>sections[key]?
        <section className="site-block" key={key} data-block={key}>{sections[key]}</section>:null)}
    </div>
  </section>
}

export function Visitor({handle}:{handle:string}){
  const [site,set]=useState<PublicSite>()
  const [message,tell]=useState('')
  const [actor,login]=useState('')
  const [error,fail]=useState('')
  const [busy,lock]=useState(false)
  const identity=async()=>{login((await apiRequest<{id:string}>('/api/operations/identity')).id)}
  useEffect(()=>{
    let active=true,n=0
    async function refresh(count=false){
      const ticket=++n
      try{
        const result=await apiRequest<PublicSite>(base+encodeURIComponent(handle)+(count?'?visit=1':''))
        if(active && ticket===n){set(result);fail('');document.title=result.live.name+' · APPSBASES.com'}
      }catch(e){if(active && ticket===n){set(undefined);fail((e as Error).message)}}
    }
    void refresh(true)
    void identity().catch(()=>{})
    const tick=()=>{if(!document.hidden)void refresh()}
    const timer=setInterval(tick,60000)
    document.addEventListener('visibilitychange',tick)
    window.addEventListener('pageshow',tick)
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',tick);window.removeEventListener('pageshow',tick)}
  },[handle])
  if(!site)return <p>{error||'正在打开主页…'}</p>
  const article=site.live.articles.find(a=>a.id===new URLSearchParams(location.search).get('article'))
  return <><a className="button sites-browse" href="?view=people">浏览公开站点</a><Page data={site.live} live={site}/><section className="panel separated" id="guest">
    <h2>留言板</h2>
    {site.messages.map(m=><p key={m.id}><strong>{m.name} · {m.subject}</strong>　{m.content}</p>)}
    {actor?<form onSubmit={async e=>{
      e.preventDefault()
      const form=e.currentTarget
      lock(true)
      try{
        await apiRequest(base+'message','POST',{actorId:actor,handle,version:site.published,id:crypto.randomUUID(),article:article?.id,content:new FormData(form).get('content')})
        form.reset();tell('已提交，主页主人审核通过后显示。')
      }catch(e){tell((e as Error).message)}finally{lock(false)}
    }}><label>{article?'评论「'+article.title+'」':'给主页留言'}<textarea name="content" required maxLength={600}/></label>
    <button disabled={busy}>提交留言</button></form>:<details><summary>登录后留言</summary><AccountForm onSignedIn={identity}/></details>}
    <p role="status">{message}</p></section></>
}

export function SiteStudio(){
  const [desk,set]=useState<SiteDesk>()
  const [ready,loaded]=useState(false)
  const [draft,change]=useState(empty)
  const [handle,address]=useState('')
  const [phone,preview]=useState(false)
  const [review,check]=useState<SiteDraft>()
  const [notice,tell]=useState('')
  const [error,fail]=useState('')
  const [busy,lock]=useState(false)
  async function load(reset=true){
    try{
      const result=await apiRequest<SiteDesk>(base)
      if(reset || desk?.user.id!==result.user.id){
        change(result.mine?.draft??{...empty,name:result.user.display_name})
        address(result.mine?.handle??'')
      }
      check(undefined);set(result)
    }catch(e){if(e instanceof ApiError && e.status===401)set(undefined);else throw e}
    finally{loaded(true)}
  }
  useEffect(()=>{void load().catch(e=>fail(e.message))},[])
  async function act(action:()=>Promise<void>){
    lock(true);tell('');fail('')
    try{await action()}catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  if(!ready)return <p>正在加载…</p>
  if(!desk)return <>{error}<AccountForm onSignedIn={load} loginHeading="登录个人站点"/></>
  const actorId=desk.user.id
  const post=(route:string,body:object)=>apiRequest(base+route,'POST',{...body,actorId})
  function picture(key:'avatar'|'banner'|'photos',label:string){
    return <label>{label}<input type="file" accept="image/jpeg,image/png" onChange={e=>{
      const file=e.target.files?.[0];e.target.value=''
      if(file)void act(async()=>{
        const {url}=await preparePhoto(file,key==='avatar',true)
        change(key==='photos'?{...draft,photos:[...draft.photos,{image:url,caption:''}]}:{...draft,[key]:url})
      })
    }}/>{key!=='photos' && draft[key] && <button type="button" onClick={()=>change({...draft,[key]:''})}>移除{label}</button>}</label>
  }
  return <section className="site-studio">
    <div className="toolbar"><div><h2>我的个人站点</h2><p>{desk.mine?'草稿 v'+desk.mine.version+' · 访问 '+desk.mine.views+' 次':'先保存草稿，再由发布负责人审核。'}</p></div>
      {desk.mine?.published && <a className="button" href={'/works/@'+desk.mine.handle}>打开公开地址 ↗</a>}</div>
    {error && <p role="alert">{error}</p>}<p role="status">{notice}</p>
    <div className="site-grid"><form className="panel" onSubmit={e=>{e.preventDefault();void act(async()=>{
      const saved=await post('save',{handle,version:desk.mine?.version??0,draft:{...draft,links:draft.links.filter(s=>s.trim())}})
      if(saved){await load();tell('已保存草稿，公开页仍使用已发布版本。')}
    })}}>
      <fieldset disabled={busy}>
        <label>个人地址 · /works/@<input pattern="[a-z0-9][a-z0-9\-]{2,31}" required readOnly={!!desk.mine} placeholder="3 至 32 位英文小写、数字或连字符" value={handle} onChange={e=>address(e.target.value)}/></label>
        <small>首次保存即固定地址。草稿仅本人和本团队发布负责人可见。</small>
        <label>主页名称<input value={draft.name} maxLength={60} required onChange={e=>change({...draft,name:e.target.value})}/></label>
        <label>个人介绍<textarea value={draft.bio} maxLength={600} onChange={e=>change({...draft,bio:e.target.value})}/></label>
        <label>主题<select value={draft.theme} onChange={e=>change({...draft,theme:e.target.value})}>{themes.map(t=><option key={t}>{t}</option>)}</select></label>
        <LayoutEditor value={draft.layout} change={layout=>change({...draft,layout})}/>
        <label>社交链接（每行一条，最多五条）<textarea value={draft.links.join('\n')} onChange={e=>change({...draft,links:e.target.value?e.target.value.split('\n'):[]})}/></label>
        {picture('avatar','头像')}{picture('banner','背景图')}{picture('photos','添加相册图片')}
        {draft.photos.map((photo,i)=><div key={i}><label>图片说明 {i+1}<input required value={photo.caption} maxLength={140} onChange={e=>change({...draft,photos:draft.photos.map((p,j)=>i===j?{...p,caption:e.target.value}:p)})}/></label>
          <button type="button" onClick={()=>change({...draft,photos:draft.photos.filter((_,j)=>j!==i)})}>移除图片</button></div>)}
        {draft.articles.map((a,i)=><details key={a.id} open><summary>{a.title||'新文章'}</summary>
          {(['title','category','tags','body'] as const).map((key,j)=>{
            const props={value:a[key],required:key==='title'||key==='body',onChange:(e:{target:{value:string}})=>change({...draft,articles:draft.articles.map(row=>row.id===a.id?{...row,[key]:e.target.value}:row)})}
            return <label key={key}>{['文章标题','分类','标签','Markdown 正文'][j]}{key==='body'?<textarea {...props} rows={8} maxLength={20000}/>:<input {...props} maxLength={key==='category'?40:120}/>}</label>
          })}
          <button type="button" onClick={()=>change({...draft,articles:draft.articles.filter((_,j)=>i!==j)})}>移除文章</button>
        </details>)}
        <button type="button" disabled={draft.articles.length>=30} onClick={()=>change({...draft,articles:[...draft.articles,{id:crypto.randomUUID(),title:'',body:'',category:'',tags:''}]})}>添加文章</button>
        <button className="primary">保存站点草稿</button>
      </fieldset>
    </form><div className="builder-preview">
      <div className="section-row"><h3>实时预览</h3><div className="controls">
        <button aria-pressed={!phone} onClick={()=>preview(false)}>宽屏</button>
        <button aria-pressed={phone} onClick={()=>preview(true)}>手机</button>
      </div></div>
      <div className={phone?'preview-phone':''}><Page data={draft}/></div>
    </div></div>
    {desk.user.editorial_role==='publisher' && <section className="panel separated"><h3>站点发布审核</h3>
      {desk.queue.map(s=><div className="toolbar" key={s.owner}>@{s.handle} · 草稿 v{s.version} · {s.published?'公开 v'+s.published:'未公开'}
        <button disabled={busy} onClick={()=>void act(async()=>check(await apiRequest<SiteDraft>(base+'review?owner='+s.owner)))}>审核 @{s.handle}</button></div>)}
      {review && <><Page data={review.draft}/><div className="controls">
        {['publish','withdraw'].map(action=><button key={action} disabled={busy||(action==='withdraw'?!review.published:review.published===review.version)} onClick={()=>{
          const label=action==='publish'?'公开草稿 v'+review.version:'撤回公开版 v'+review.published
          if(confirm('确认'+label+' · @'+review.handle+'？'))void act(async()=>{
            await post(action,{owner:review.owner,version:review.version,published:review.published})
            await load(false);tell('已完成 · '+label)
          })
        }}>{action==='publish'?'发布站点':'撤回站点'}</button>)}</div></>}
    </section>}
    {!!desk.messages.length && <section className="panel separated"><h3>留言审核</h3>{desk.messages.map(m=><div className="toolbar" key={m.id}>
      <p>{m.name} · {m.subject} · {m.content}</p><button disabled={busy} onClick={()=>void act(async()=>{await post('moderate',{id:m.id,approved:!m.approved});await load(false)})}>{m.approved?'隐藏留言':'通过留言'}</button>
    </div>)}</section>}
  </section>
}

export function People(){
  const {data,error}=usePublication<{handle:string,name:string,bio:string}[]>('sites/directory/')
  const [query,filter]=useState('')
  const visible=data?.filter(s=>[s.handle,s.name,s.bio].join(' ').toLowerCase().includes(query.toLowerCase()))
  return <>
    <div className="toolbar"><h2>公开站点</h2><a className="text-link" href="./">返回作品集</a></div>
    <label>查找站点<input type="search" placeholder="姓名、介绍或个人地址" value={query} onChange={e=>filter(e.target.value)}/></label>
    {error && <p role="alert">{error}</p>}
    {visible && !visible.length && <p>暂无匹配的公开站点。</p>}
    <div className="portfolio-grid separated">{visible?.map(s=><a key={s.handle} className="panel site-link" href={'?site='+s.handle}>
      <small>@{s.handle}</small><h3>{s.name} ↗</h3><p>{s.bio}</p>
    </a>)}</div>
  </>
}
