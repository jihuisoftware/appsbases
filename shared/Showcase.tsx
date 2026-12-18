import {productEntry,type Overrides} from './releases'
import {developerName,type Project} from './projects'
import {brand} from './brand'
import './showcase.css'
import './feedback.css'

export const siteOnly=import.meta.env.MODE==='showcase'
const overrides:Overrides=JSON.parse(import.meta.env.VITE_ENTRY_CONFIG||'{}')
export const entryFor=(project:Project)=>productEntry(project,siteOnly,overrides)
// Drop the verified WeCom contact image here and rebuild to replace the placeholder.
const qr=import.meta.env.VITE_HAS_WECOM==='true'

export function Arrow({diagonal=false}:{diagonal?:boolean}){
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={diagonal?'M5 19 19 5M5 5h14v14':'M3 12h17m-7-7 7 7-7 7'}/>
  </svg>
}

export function Cover({project,root}:{project:Project,root:string}){
  return <div className={'cover cover-'+project.slug}>
    <img src={root+'showcase/'+project.slug+(project.slug==='orange-streaming'?'-2.svg':'-1.webp')} alt="" width="1060" height="680" loading="lazy"/>
  </div>
}

export function PublicHeader({root}:{root:string}){
  return <header className="showcase-head">
    <a href={root} className="wordmark" aria-label="APPSBASES.com 首页">
      <img width="36" height="36" alt="" src={root+'brand/mark.svg'}/>{brand.name}<span>.com</span>
    </a>
    <nav aria-label="主导航"><a href={root+'#scenes'}>使用场景</a><a href={root+'#projects'}>产品<span>介绍</span></a><a href={root+'#about'}>关于我们</a></nav>
    <a className="contact-link" href="#contact">联系我们 <Arrow diagonal/></a>
  </header>
}

export function PublicFooter({root}:{root:string}){
  return <footer id="contact" className="public-footer">
    <div className="contact-row">
      <div><h2>联系我们</h2><p>咨询产品、安排直播接入或洽谈合作，欢迎来信。</p>
        <a href={'mailto:'+brand.email}>{brand.email} <Arrow diagonal/></a>
      </div>
      <div className="wecom">
        <div><strong>企业微信</strong><small>{qr?'扫码添加联系人':'二维码待补充'}</small></div>
        {qr?<img alt="台州集汇软件企业微信联系二维码" width="124" height="124" src={root+'brand/wecom.png'}/>:
          <span className="qr-space" aria-hidden="true"><svg viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M5 14V5h9m16 0h9v9m0 16v9h-9m-16 0H5v-9"/><path d="M16 22h12m-6-6v12"/>
          </svg></span>}
      </div>
    </div>
    <div className="showcase-foot">
      <span>© {developerName} · APPSBASES.com</span>
      {!siteOnly && <a href={root+'?view=desk'}>成员入口 <Arrow diagonal/></a>}
    </div>
  </footer>
}
