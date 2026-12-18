import {FeedbackForm} from './FeedbackForm'
import {projects} from './projects'
import {Arrow,Cover,PublicFooter,PublicHeader} from './Showcase'

export function Directory(){
  return <div className="showcase">
    <PublicHeader root="./"/>
    <main>
      <section id="projects" aria-labelledby="catalogue-title">
        <div className="catalogue-intro">
          <h1 id="catalogue-title">我们的产品</h1>
          <p>台州集汇软件开发的五款应用，涵盖团队协作、内容创作和日常生活。</p>
        </div>
        <div className="catalogue">{projects.map(p=>
          <article key={p.slug}>
            <a className="product-link" href={'./products/'+p.slug+'/'} aria-label={p.name+' 产品介绍'}>
              <Cover project={p} root="./"/>
              <div className="product-name"><h2>{p.name}</h2><Arrow diagonal/></div>
              <p>{p.summary}</p>
            </a>
          </article>)}</div>
      </section>
      <section id="about" className="about-studio">
        <h2>关于我们</h2>
        <div><h3>台州集汇软件</h3>
          <p>我们为个人和小团队开发网页应用。从整理一次项目交接，到分享一组摄影作品，每款产品都围绕一个具体的使用场景设计，打开浏览器就能体验。</p>
        </div>
      </section>
    </main>
    <FeedbackForm/>
    <PublicFooter root="./"/>
  </div>
}
