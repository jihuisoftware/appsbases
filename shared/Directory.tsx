import {brand} from './brand'
import {FeedbackForm} from './FeedbackForm'
import {projects,developerName} from './projects'
import {introductions} from './introductions'
import {Arrow,Cover,PublicFooter,PublicHeader,siteOnly,entryFor} from './Showcase'
import {ScenePreview} from './ScenePreview'
import './landing.css'

function Waves(){
  return <svg className="waves" aria-hidden="true" viewBox="0 0 1440 650" preserveAspectRatio="none" fill="none">
    <defs>
      <linearGradient id="ribbon">
        <stop stopColor="#ff6d39"/><stop offset=".22" stopColor="#ff7ba2"/>
        <stop offset=".74" stopColor="#e17cff"/><stop offset="1" stopColor="#8766ff"/>
      </linearGradient>
    </defs>
    <g stroke="url(#ribbon)">
      {Array.from({length:36},(_,i)=>
        <path key={i} opacity={.15+i*.009} d={`M-40 ${95+i*9} C250 ${530-i*12} 340 ${120+i*17} 720 360 S1170 ${445-i*16} 1480 ${80+i*10}`}/>)}
    </g>
  </svg>
}

export function Directory(){
  const [first,second]=brand.headline.split('，')
  return <div className="showcase">
    <PublicHeader root="./"/>
    <main>
      <div className="landing">
        <Waves/>
        <section className="studio-intro">
          <div className="studio-sign">{developerName} <span/> 产品集</div>
          <h1>{first}，<wbr/><span>{second}</span></h1>
          <p>从筹备一场直播，到记录宠物的成长。<br/>五款为个人和团队设计的工具，选个场景试一试。</p>
          <div className="hero-links">
            <a className="primary" href="#projects">探索全部产品 <Arrow/></a>
            <a href="#contact">联系团队 <Arrow diagonal/></a>
          </div>
        </section>
        <ScenePreview/>
      </div>
      <section id="projects" aria-labelledby="catalogue-title">
        <div className="catalogue-intro"><span className="eyebrow">PRODUCTS</span><h2 id="catalogue-title">我们的产品</h2></div>
        <div className="catalogue">{projects.map(p=>{
          const info=introductions[p.slug]
          const entry=entryFor(p)
          return <article key={p.slug}>
            <a className="product-link" href={'./products/'+p.slug+'/'} aria-label={p.name+' 产品介绍'}>
              <div className="product-kind"><img src={'./brand/'+p.slug+'.svg'} width="28" height="28" alt=""/>{info.category}<span data-status={entry.type}>{entry.status}</span></div>
              <h3>{p.name}</h3>
              <p>{p.summary}</p>
              <span className="more-link">了解产品 <Arrow/></span>
              <Cover project={p} root="./"/>
            </a>
          </article>
        })}</div>
      </section>
      <section id="about" className="about-studio">
        <div><span className="eyebrow">关于我们</span><h2>{developerName}</h2>
          <p>我们在台州，为个人和小团队开发软件。每款产品都从工作和生活里的一个小麻烦开始。</p>
          <p>导播想在一处看清三路直播信号，运营同事想把这周做完的任务直接整理成周报。回到家，我们也想知道，家里的猫是不是又讨了第二顿晚饭。</p>
        </div>
        <div className="constellation" aria-hidden="true">
          <img src="./brand/mark.svg" width="72" height="72" alt=""/>
          {projects.map(p=><img key={p.slug} src={'./brand/'+p.slug+'.svg'} width="44" height="44" alt=""/>)}
        </div>
      </section>
    </main>
    {!siteOnly && <FeedbackForm/>}
    <PublicFooter root="./"/>
  </div>
}
