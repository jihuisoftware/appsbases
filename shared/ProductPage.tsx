import {lazy,Suspense,useEffect,useRef,useState,type TouchEvent} from 'react'
import {Arrow,PublicFooter,PublicHeader,siteOnly,entryFor} from './Showcase'
import {introductions} from './introductions'
import {projects,type Project} from './projects'
import {FeedbackForm} from './FeedbackForm'

const Example=lazy(()=>import('./ProductExample'))
const root='../../'
const mobileTitle={
  'orange-agent':'手机上的对话记录',
  'operation-agent':'手机上的待处理任务',
  'pet-street':'手机上的照护提醒',
  homepage:'手机上的个人网站'
}

type GalleryProps={project:Project,index:number,select:(n:number)=>void,zoom:boolean,enlarge:(open:boolean)=>void}
function Gallery({project:p,index,select,zoom,enlarge}:GalleryProps){
  const info=introductions[p.slug]
  const live=p.slug==='orange-streaming'
  const dialog=useRef<HTMLDialogElement>(null)
  const first=useRef<{x:number,y:number}|null>(null)
  const swiped=useRef(0)
  const slides=info.scenes.map(([title,,alt],i)=>({
    title,alt,src:root+'showcase/'+p.slug+'-'+(i+1)+(live?'.svg':'.webp')
  }))
  if(p.slug!=='orange-streaming'){
    const title=mobileTitle[p.slug]
    slides.push({title,alt:title,src:root+'showcase/'+p.slug+'-mobile.webp'})
  }
  const label=live?'直播场景示意图':p.slug==='orange-agent'?'界面实拍 · AI 回答为模拟内容':'界面实拍 · 示例数据'
  const current=slides[index]
  const turn=(step:number)=>select((index+step+slides.length)%slides.length)
  function start(e:TouchEvent){
    swiped.current=0
    const point=e.touches[0]
    first.current=e.touches.length===1?{x:point.clientX,y:point.clientY}:null
  }
  function end(e:TouchEvent){
    if(!first.current||e.touches.length)return
    const point=e.changedTouches[0]
    const dx=point.clientX-first.current.x,dy=point.clientY-first.current.y
    first.current=null
    if(Math.abs(dx)>44 && Math.abs(dx)>Math.abs(dy)*1.5){
      swiped.current=performance.now()
      turn(dx<0?1:-1)
    }
  }
  useEffect(()=>{if(zoom)dialog.current?.showModal()},[zoom])
  const controls=<div className="gallery-nav">
    <button aria-label="上一张" onClick={()=>turn(-1)}><Arrow/></button>
    <span aria-live="polite">{index+1} / {slides.length}</span>
    <button aria-label="下一张" onClick={()=>turn(1)}><Arrow/></button>
  </div>
  return <div className="media-stage" id="screens">
    <div className={'media-mat cover-'+p.slug} onTouchStart={start} onTouchEnd={end}>
      <button className="shot" data-mobile={index===2} type="button" aria-label={'放大查看 · '+current.alt} onClick={e=>{
        if(e.detail>0&&swiped.current&&performance.now()-swiped.current<500){swiped.current=0;return}
        enlarge(true)
      }}>
        {index!==2 && <span className="frame-bar" aria-hidden="true"><i/><i/><i/><b>{p.name}</b></span>}
        <img key={current.src} width={index===2?390:1060} height="680" alt={current.alt} src={current.src} fetchPriority="high"/>
        <span className="zoom-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/></svg></span>
      </button>
    </div>
    <div className="switcher"><span>{label}</span>{controls}</div>
    <div className="view-tabs" aria-label="选择展示图">
      {slides.map((slide,i)=><button key={slide.src} aria-pressed={index===i} onClick={()=>select(i)}>
        {(live?['推流流程','现场管理']:['桌面全览','功能特写','手机界面'])[i]}
      </button>)}
    </div>
    {zoom && <dialog className="image-viewer" aria-label={p.name+' 图片预览'} ref={dialog}
      onClose={()=>enlarge(false)} onKeyDown={e=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();turn(e.key==='ArrowLeft'?-1:1)}
      }}>
      <div className="switcher"><span>{label}</span><button onClick={()=>dialog.current?.close()}>关闭 ×</button></div>
      <img src={current.src} alt={current.alt} onTouchStart={start} onTouchEnd={end}/>
      <div className="switcher"><strong>{current.title}</strong>{controls}</div>
    </dialog>}
  </div>
}

export function ProductPage({project:p}:{project:Project}){
  const info=introductions[p.slug]
  const entry=entryFor(p)
  const next=projects[(projects.findIndex(item=>item.slug===p.slug)+1)%projects.length]
  const [preview,show]=useState(false)
  const [index,select]=useState(0)
  const [zoom,enlarge]=useState(false)
  const secondary=index===1?0:1
  function openImage(position:number){select(position);enlarge(true)}
  const example=useRef<HTMLDetailsElement>(null)
  const live=p.slug==='orange-streaming'
  const [title,story,alt]=info.scenes[secondary]
  const secondarySrc=root+'showcase/'+p.slug+'-'+(secondary+1)+(live?'.svg':'.webp')
  const canSample=info.example && !(siteOnly&&p.slug==='homepage') && !['mail','soon'].includes(entry.type)
  return <div className="showcase">
    <PublicHeader root={root}/>
    <main className={'detail detail-'+p.slug}>
      <div className="detail-intro">
        <div className="detail-copy">
          <span className="category-name"><img src={root+'brand/'+p.slug+'.svg'} alt="" width="32" height="32"/>{info.category}</span>
          <h1>{p.name}</h1>
          <h2>{info.headline}</h2>
          <p>{info.description}</p>
          <a className="experience" href={entry.href} data-type={entry.type} onClick={e=>{
            if(entry.type==='gallery'){e.preventDefault();openImage(0)}
            if(entry.type==='sample'&&example.current)example.current.open=true
          }}>{entry.action}<Arrow diagonal={entry.type!=='sample'&&entry.type!=='gallery'}/></a>
          <small>{entry.note}</small>
        </div>
        <Gallery project={p} index={index} select={select} zoom={zoom} enlarge={enlarge}/>
      </div>
      <section className="highlights" aria-label="产品特点">
        {info.highlights.map(([heading,detail],i)=><article key={heading}>
          <span aria-hidden="true">0{i+1}</span><h3>{heading}</h3><p>{detail}</p>
        </article>)}
      </section>
      <section className="scenario" aria-label="使用场景">
        <a className={'media-mat cover-'+p.slug} href={secondarySrc} aria-label={'打开原图 · '+alt}
          onClick={e=>{if(!e.ctrlKey && !e.metaKey && !e.shiftKey){e.preventDefault();openImage(secondary)}}}>
          <img src={secondarySrc} alt={alt} loading="lazy" width="1060" height="680"/>
        </a>
        <div className="scenario-copy">
          <span>{live?'直播场景示意':'使用场景'}</span>
          <h2>{title}</h2><p>{story}</p>
          {live && <ul className="live-cases">
            <li><b>带货直播</b>　主播介绍商品，运营人员分别确认各平台的画面和声音。</li>
            <li><b>发布会与活动</b>　导播切换现场机位，团队同步关注各路信号。</li>
            <li><b>线上培训与个人直播</b>　讲师或创作者面向分布在不同平台的观众开讲。</li>
          </ul>}
          {p.slug==='orange-agent' && <small>界面实拍 · AI 回答为模拟内容</small>}
        </div>
      </section>
      {canSample && <details className="sample" id="sample" ref={example} onToggle={e=>show(e.currentTarget.open)}>
        <summary>{info.example}</summary>
        <noscript>启用 JavaScript 后可查看示例。</noscript>
        {preview && <Suspense fallback={<p>正在载入示例…</p>}><Example slug={p.slug}/></Suspense>}
      </details>}
      <nav className="browse-products" aria-label="继续浏览">
        <a href="../../#projects">全部产品</a>
        <a href={'../'+next.slug+'/'}><span>下一个产品</span> {next.name} <Arrow/></a>
      </nav>
    </main>
    {!siteOnly && <FeedbackForm initial={p.slug}/>}
    <PublicFooter root={root}/>
  </div>
}
