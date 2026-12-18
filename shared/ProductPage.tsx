import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {Arrow,PublicFooter,PublicHeader,siteOnly} from './Showcase'
import {introductions} from './introductions'
import {projects,type Project} from './projects'
import {FeedbackForm} from './FeedbackForm'
import {brand} from './brand'

const Example=lazy(()=>import('./ProductExample'))
const root='../../'
function shot(p:Project,i:number){
  return root+'showcase/'+p.slug+'-'+(i+1)+(p.slug==='orange-streaming'?'.svg':'.webp')
}

export function ProductPage({project:p}:{project:Project}){
  const info=introductions[p.slug]
  const next=projects[(projects.findIndex(item=>item.slug===p.slug)+1)%projects.length]
  const [preview,show]=useState(false)
  const [index,select]=useState(0)
  const [zoom,enlarge]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  const live=p.slug==='orange-streaming'
  const label=live?'直播场景示意图':p.slug==='orange-agent'?'应用实拍 · AI 回答为模拟内容':'应用实拍 · 示例数据'
  const action=live||!siteOnly?p.action:'咨询产品'
  const flip=()=>select(i=>1-i)
  useEffect(()=>{
    if(zoom)dialog.current?.showModal()
  },[zoom])
  function picture(i:number){
    const title=info.scenes[i][2]
    return <button className="shot" type="button" aria-label={'放大查看 · '+title} onClick={()=>{select(i);enlarge(true)}}>
      <span className="frame-bar" aria-hidden="true"><i/><i/><i/><b>{p.name}</b></span>
      <img key={i} width="1060" height="680" alt={title} src={shot(p,i)} loading={i?'lazy':'eager'}/>
      <span className="zoom-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/></svg></span>
    </button>
  }
  return <div className="showcase">
    <PublicHeader root={root}/>
    <main className={'detail detail-'+p.slug}>
      <div className="detail-intro">
        <div className="detail-copy">
          <span className="category-name"><img src={root+'brand/'+p.slug+'.svg'} alt="" width="32" height="32"/>{info.category}</span>
          <h1>{p.name}</h1>
          <h2>{info.headline}</h2>
          <p>{info.description}</p>
          <a className="experience" href={live||siteOnly?'mailto:'+brand.email+'?subject='+encodeURIComponent('产品咨询 · '+p.name):root+'apps/'+p.slug+'/'}>
            {action}<Arrow diagonal/></a>
          <small>{info.note}</small>
        </div>
        <div className="media-stage">
          <div className={'media-mat cover-'+p.slug}>{picture(index)}</div>
          <div className="switcher">
            <span>{label}</span>
            <div>
              <button aria-label="上一张" onClick={flip}><Arrow/></button>
              <span aria-live="polite">{index+1} / 2</span>
              <button aria-label="下一张" onClick={flip}><Arrow/></button>
            </div>
          </div>
        </div>
      </div>
      <section className="highlights" aria-label="产品特点">
        {info.highlights.map(([title,detail],i)=><article key={title}>
          <span aria-hidden="true">0{i+1}</span><h3>{title}</h3><p>{detail}</p>
        </article>)}
      </section>
      <section className="scenario" aria-label="使用场景">
        <div className={'media-mat cover-'+p.slug}>{picture(1-index)}</div>
        <div className="scenario-copy">
          <span>{live?'直播场景示意':'使用场景'}</span>
          <h2>{info.scenes[1-index][0]}</h2>
          <p>{info.scenes[1-index][1]}</p>
          {p.slug==='orange-agent' && <small>{label}</small>}
        </div>
      </section>
      {info.example && !(siteOnly&&p.slug==='homepage') && <details className="sample" onToggle={e=>show(e.currentTarget.open)}>
        <summary>{info.example}</summary>
        <noscript>启用 JavaScript 后可查看示例。</noscript>
        {preview && <Suspense fallback={<p>正在载入示例…</p>}><Example slug={p.slug}/></Suspense>}
      </details>}
      <nav className="browse-products" aria-label="继续浏览">
        <a href="../../#projects">全部产品</a>
        <a href={'../'+next.slug+'/'}><span>下一个产品</span> {next.name} <Arrow/></a>
      </nav>
    </main>
    {zoom && <dialog className="image-viewer" aria-label={p.name+' 图片预览'} ref={dialog}
      onClose={()=>enlarge(false)} onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key))flip()}}>
      <div className="switcher"><span>{label}</span><button onClick={()=>dialog.current?.close()}>关闭 ×</button></div>
      <img src={shot(p,index)} alt={info.scenes[index][2]}/>
      <div className="switcher"><strong>{info.scenes[index][0]}</strong>
        <div><button onClick={flip} aria-label="上一张"><Arrow/></button><span>{index+1} / 2</span><button onClick={flip} aria-label="下一张"><Arrow/></button></div></div>
    </dialog>}
    {!siteOnly && <FeedbackForm initial={p.slug}/>}
    <PublicFooter root={root}/>
  </div>
}
