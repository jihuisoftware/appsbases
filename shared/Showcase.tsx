import type {Project} from './projects'
import './showcase.css'

export function Arrow({diagonal=false}:{diagonal?:boolean}){
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={diagonal?'M5 19 19 5M5 5h14v14':'M3 12h17m-7-7 7 7-7 7'}/>
  </svg>
}

export function Cover({project,root}:{project:Project,root:string}){
  return <div className={'cover cover-'+project.slug}>
    <img src={root+'products-art/'+project.slug+'.svg'} alt="" width="480" height="270"/>
  </div>
}

export function PublicHeader({root}:{root:string}){
  return <header className="showcase-head">
    <a href={root} className="wordmark" aria-label="APPSBASES.com 首页">
      <svg aria-hidden="true" width="29" height="24" viewBox="0 0 29 24" fill="currentColor">
        <path d="M6 1h6L6 23H0zM14.5 1h6l-6 22h-6zM23 1h6l-6 22h-6z"/>
      </svg>
      APPSBASES<span>.com</span>
    </a>
    <nav aria-label="主导航"><a href={root+'#projects'}>产品介绍</a><a href={root+'#about'}>关于我们</a></nav>
  </header>
}

export function PublicFooter({root}:{root:string}){
  return <footer className="showcase-foot">
    <span>© 台州集汇软件 · APPSBASES.com</span>
    <a href={root+'?view=desk'}>成员入口 <Arrow diagonal/></a>
  </footer>
}
