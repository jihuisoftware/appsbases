import {brand} from './brand'
import {FeedbackForm} from './FeedbackForm'
import {projects,developerName} from './projects'
import {introductions} from './introductions'
import {Arrow,Cover,PublicFooter,PublicHeader,siteOnly} from './Showcase'

export function Directory(){
  const [first,second]=brand.headline.slice(0,-1).split('，')
  return <div className="showcase">
    <PublicHeader root="./"/>
    <main>
      <section className="studio-intro">
        <div><div className="studio-sign">{developerName}</div>
          <h1>{first}，<br/>{second}<span>。</span></h1>
          <p>从直播、协作到创作与生活，<br className="wide-only"/>探索我们为个人和团队设计的五款产品。</p>
        </div>
        <img src="./brand/studio.svg" alt="" width="620" height="290"/>
      </section>
      <section id="projects" aria-labelledby="catalogue-title">
        <div className="catalogue-intro"><h2 id="catalogue-title">我们的产品</h2></div>
        <div className="catalogue">{projects.map(p=>{
          const info=introductions[p.slug]
          return <article key={p.slug}>
            <a className="product-link" href={'./products/'+p.slug+'/'} aria-label={p.name+' 产品介绍'}>
              <Cover project={p} root="./"/>
              <div className="product-kind">{info.category}<span>{info.status}</span></div>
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
          <p>我们为个人和小团队开发软件。每款产品都从一个具体问题开始。比如，一场发布会如何同时推向多个直播平台？作品集不断更新，怎样才能始终用一个网址分享？</p>
          <p>在 APPSBASES，你可以通过实际界面和使用场景，了解我们在智能对话、直播、运营协作、个人网站和宠物照护上的探索。</p>
        </div>
      </section>
    </main>
    {!siteOnly && <FeedbackForm/>}
    <PublicFooter root="./"/>
  </div>
}
