import {useState} from 'react'
import {usePublication} from './usePublication'
import {Arrow,Cover,PublicFooter,PublicHeader} from './Showcase'
import {introductions} from './introductions'
import {projects,type Project} from './projects'
import {BoardDemo} from './DirectoryDemo'
import {FeedbackForm} from './FeedbackForm'
import {lookup} from './project-lookup'


function QueryExample(){
  const questions=['这些项目由谁开发？','有哪些流媒体项目？']
  const [question,choose]=useState(questions[0])
  return <section className="product-example"><h2>试用项目查询</h2>
    <div className="example-questions">{questions.map(q=><button key={q} aria-pressed={q===question} onClick={()=>choose(q)}>{q}</button>)}</div>
    <p className="example-answer" role="status">{lookup(question)}</p></section>
}
type Work={id:string,title:string,summary:string}
function PublishedExample(){
  const {data:works,error,reload}=usePublication<Work[]>('?limit=3')
  return <section className="product-example"><h2>已发布作品</h2>
    <noscript><p>启用 JavaScript 可读取最新的公开作品。</p></noscript>
    {error?<><p role="alert">{error}</p><button onClick={reload}>重新读取</button></>:
      !works?.length && <p role="status">{works?'暂无已发布作品。':'正在读取公开作品…'}</p>}
    {works?.map(work=><article key={work.id}><h3><a className="text-link" href={'../../apps/homepage/?work='+encodeURIComponent(work.id)}>{work.title}</a></h3><p>{work.summary}</p></article>)}
  </section>
}
function Example({slug}:{slug:Project['slug']}){
  switch(slug){
    case 'operation-agent':return <BoardDemo/>
    case 'orange-agent':return <QueryExample/>
    case 'orange-streaming':return <section className="product-example"><h2>播放八秒样片</h2>
      <video controls playsInline preload="none" aria-label="波形动画样片" src="../../media/wave.mp4"/></section>
    case 'homepage':return <PublishedExample/>
    case 'pet-street':return <section className="product-example"><div className="demo-heading"><h2>栗子的日常</h2><span>示例档案 · 犬</span></div>
      <dl className="pet-sample"><dt>12 月 2 日 · 08:10</dt><dd>喂食 · 吃完了早餐。</dd>
        <dt>12 月 2 日 · 18:30</dt><dd>散步 · 在公园走了半小时。</dd></dl></section>
  }
}
export function ProductPage({project}:{project:Project}){
  const info=introductions[project.slug]
  const next=projects[(projects.findIndex(p=>p.slug===project.slug)+1)%projects.length]
  const [preview,show]=useState(false)
  return <div className="showcase">
    <PublicHeader root="../../"/>
    <main>
      <div className="detail-intro">
        <div className="detail-copy">
          <span className="category-name">{info.category}</span>
          <h1>{project.name}</h1>
          <h2>{info.headline}</h2>
          <p>{info.description}</p>
          <a className="experience" href={'../../apps/'+project.slug+'/'}>{project.action}<Arrow diagonal/></a>
          <small>{info.note}</small>
        </div>
        <Cover project={project} root="../../"/>
      </div>
      <section className="highlights" aria-label="产品特点">
        {info.highlights.map(([title,detail],i)=><article key={title}>
          <span aria-hidden="true">0{i+1}</span><h3>{title}</h3><p>{detail}</p>
        </article>)}
      </section>
      <details className="sample" onToggle={e=>show(e.currentTarget.open)}>
        <summary>{info.example}</summary>
        <noscript>启用 JavaScript 后可查看示例。</noscript>
        {preview && <Example slug={project.slug}/>}
      </details>
      <nav className="browse-products" aria-label="继续浏览">
        <a href="../../#projects">全部产品</a>
        <a href={'../'+next.slug+'/'}><span>下一个产品</span> {next.name} <Arrow/></a>
      </nav>
    </main>
    <FeedbackForm initial={project.slug}/>
    <PublicFooter root="../../"/>
  </div>
}
