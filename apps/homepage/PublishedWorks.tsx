import {useEffect,useState} from 'react'
import {coverPath,sharePath,type PublishedWork,type WorkText} from '../../shared/publication'
import {usePublication} from '../../shared/usePublication'
import './publication.css'

export function StoryContent({work,cover}:{work:WorkText,cover:string|null}){
  return <div className="story-copy">
    {work.category && <p className="eyebrow">{work.category}</p>}
    <h2>{work.title}</h2><p>{work.summary}</p>
    {cover && <figure>
      <a href={cover} target="_blank" rel="noreferrer" aria-label="在新标签页查看原图">
        <img className="work-cover" src={cover} alt={work.cover_alt||work.title}/>
      </a>
      {work.cover_credit && <figcaption>{work.cover_credit}</figcaption>}
    </figure>}
    <p className="story-body">{work.body}</p>
    {work.experience && <a className="button" href={work.experience} target="_blank" rel="noreferrer">体验作品</a>}
  </div>
}

function ShareLink({id}:{id:string}){
  const url=new URL(sharePath(id),location.origin).href
  const [status,setStatus]=useState<'idle'|'copied'|'manual'>('idle')
  async function copy(){
    try{
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    }catch{setStatus('manual')}
  }
  return <div className="controls">
    <button onClick={()=>void copy()}>复制分享链接</button>
    {status==='copied' && <span role="status">链接已复制</span>}
    {status==='manual' && <label>请手动复制分享地址<input readOnly autoFocus value={url} onFocus={e=>e.currentTarget.select()}/></label>}
    <a className="text-link" href={url}>打开分享页</a>
  </div>
}

function categoryQuery(){
  return new URLSearchParams(location.search).get('category')??''
}

export function PublicStory({id}:{id:string}){
  const {data:work,error,reload}=usePublication<PublishedWork>(encodeURIComponent(id))
  const category=categoryQuery()
  useEffect(()=>{
    const title=document.title
    if(work)document.title=work.title+' · HOMEPAGE · APPSBASES.com'
    return ()=>{document.title=title}
  },[work?.title])
  return <article className="panel public-story">
    <a className="text-link" href={category?'?category='+encodeURIComponent(category)+'#published':'./#published'}>返回作品列表</a>
    {error?<><p role="alert">{error}</p><button onClick={reload}>重新读取作品</button></>:
      work?<><StoryContent work={work} cover={work.has_cover?coverPath(id,work.version):null}/><ShareLink id={id}/></>:
      <p>正在载入作品…</p>}
  </article>
}

export type WorkCard=Pick<PublishedWork,'id'|'version'|'title'|'summary'|'category'|'has_cover'|'cover_alt'>

export function WorkList({works}:{works:WorkCard[]}){
  const [category,choose]=useState(categoryQuery)
  const categories=[...new Set(works.map(work=>work.category||'未分类'))]
  const active=categories.includes(category)?category:''
  const visible=active?works.filter(work=>(work.category||'未分类')===active):works
  function filter(value:string){
    const url=new URL(location.href)
    if(value)url.searchParams.set('category',value)
    else url.searchParams.delete('category')
    history.replaceState(history.state,'',url)
    choose(value)
  }
  return <>
    {categories.length>1 && <div className="controls publication-filter">
      <label className="inline">作品分类<select value={active} onChange={e=>filter(e.target.value)}>
        <option value="">全部分类</option>
        {categories.map(name=><option key={name}>{name}</option>)}
      </select></label>
      <span role="status">共 {visible.length} 件作品</span>
    </div>}
    <div className="portfolio-grid">{visible.map(work=><article className="panel published-card" key={work.id}>
      {work.has_cover && <img loading="lazy" className="work-cover" src={coverPath(work.id,work.version)} alt={work.cover_alt||work.title}/>}
      {work.category && <p className="eyebrow">{work.category}</p>}
      <h3><a className="text-link" href={'?work='+work.id+(active?'&category='+encodeURIComponent(active):'')}>{work.title}</a></h3>
      <p>{work.summary}</p>
    </article>)}</div>
  </>
}
