import {brand} from './brand'
import {FeedbackForm} from './FeedbackForm'
import {projects,developerName} from './projects'
import {introductions} from './introductions'
import {Arrow,Cover,PublicFooter,PublicHeader,siteOnly,entryFor} from './Showcase'

export function Directory(){
  const [first,second]=brand.headline.slice(0,-1).split('，')
  return <div className="showcase">
    <PublicHeader root="./"/>
    <main>
      <section className="studio-intro">
        <div><div className="studio-sign">{developerName}</div>
          <h1>{first}，<br/>{second}<span>。</span></h1>
          <p>从一场直播、一份周报，到一本宠物日记。<br className="wide-only"/>这里有五款为个人和团队设计的产品。</p>
        </div>
        <img src="./brand/studio.svg" alt="" width="620" height="290"/>
      </section>
      <section id="projects" aria-labelledby="catalogue-title">
        <div className="catalogue-intro"><h2 id="catalogue-title">我们的产品</h2></div>
        <div className="catalogue">{projects.map(p=>{
          const info=introductions[p.slug]
          const entry=entryFor(p)
          return <article key={p.slug}>
            <a className="product-link" href={'./products/'+p.slug+'/'} aria-label={p.name+' 产品介绍'}>
              <Cover project={p} root="./"/>
              <div className="product-kind">{info.category}<span data-status={entry.type}>{entry.status}</span></div>
              <div className="product-name"><h3>{p.name}</h3></div>
              <p>{p.summary}</p>
              <span className="more-link">了解产品 <Arrow/></span>
            </a>
          </article>
        })}</div>
      </section>
      <section id="about" className="about-studio">
        <h2>关于我们</h2>
        <div><h3>{developerName}</h3>
          <p>我们为个人和小团队开发网页应用。我们关心的是，怎样让一场发布会少几次切换平台，让一份周报少几次重复整理，也让家人能一起照顾好宠物。</p>
          <p>在 APPSBASES，你可以先看产品界面和使用场景，再选择适合自己的工具。</p>
        </div>
      </section>
    </main>
    {!siteOnly && <FeedbackForm/>}
    <PublicFooter root="./"/>
  </div>
}
