import { DirectoryDemo } from './DirectoryDemo'
import {FeedbackForm} from './FeedbackForm'
import { projects } from './projects'
import { Artwork, Masthead, SiteFooter } from './ui'

export function Directory() {
  return <div className="page portal">
    <Masthead home="./"><nav aria-label="主导航"><a href="#projects">产品</a><a href="#about">开发方</a><a className="desk-entry" href="?view=desk">个人工作台 ↗</a></nav></Masthead>
    <main>
      <DirectoryDemo/>
      <section id="projects"><div className="section-head"><h2>项目目录</h2><span>{projects.length} 个项目</span></div>
        <div className="cards">{projects.map(project =>
          <article className="card" key={project.slug}>
            <div className={'card-image ' + project.shape + '-surface'}><Artwork shape={project.shape}/></div>
            <div className="caption">
              <h3><a href={`./products/${project.slug}/`} aria-label={project.name+' 产品介绍'}>{project.name}</a></h3>
              <p>{project.summary}</p><small>{project.access}</small>
              <a className="card-action" href={`./apps/${project.slug}/`}>{project.action}</a>
            </div>
          </article>)}</div>
      </section>
      <section className="company-section" id="about"><div><h2>台州集汇软件</h2><p>APPSBASES.com 开发方</p></div>
        <div><p>我们在这里开发和维护五个 Web 应用。个人可直接体验项目查询、视频播放和宠物记录，受邀成员可进入团队看板协作。</p>
        <a className="text-link" href="./apps/homepage/">查看已发布作品</a></div></section>
      <section className="roadmap" id="upcoming"><h2>开发计划</h2><p lang="en">ORANGE GAME</p><span>规划中</span></section>
    </main>
    <FeedbackForm/>
    <SiteFooter/>
  </div>
}
