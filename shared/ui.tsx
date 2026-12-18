import type { Project } from './projects'
import { developerName, projects } from './projects'
import { useTemporaryStorage } from './storage'
import './style.css'
import './workspaces.css'

export function Artwork({ shape }: { shape: Project['shape'] }) {
  if (shape === 'paw') return <div className="art paw" aria-hidden="true"><i/><i/><i/><i/></div>
  return <div className={`art ${shape}`} aria-hidden="true">
    {Array.from({ length: shape === 'wave' ? 19 : shape === 'tiles' ? 9 : 8 }, (_, i) =>
      <i key={i} style={{ '--i': i } as React.CSSProperties} />)}
  </div>
}

export function Masthead({ home, children }: { home?: string, children?: React.ReactNode }) {
  const brand = <><span className="mark" aria-hidden="true"><i/><i/><i/></span>APPSBASES<span className="domain">.com</span></>
  return <header>{home ? <a className="brand" href={home}>{brand}</a> : <span className="brand">{brand}</span>}{children}</header>
}

export function SiteFooter({ project }: { project?: Project }) {
  return <footer className="credits">
    <span>APPSBASES.com · 由{developerName}开发</span>
    {project && <a href={project.url} target="_blank" rel="noreferrer">项目参考 · {project.source}</a>}
  </footer>
}

export const inDirectory = import.meta.env.VITE_DIRECTORY === 'true'

export function Workspace({ slug, children }: { slug: Project['slug'], children: React.ReactNode }) {
  const project = projects.find(item => item.slug === slug)!
  const temporary = useTemporaryStorage()
  return <div className={'page workspace ' + project.shape + '-app'}>
    <Masthead home={inDirectory ? '../../' : undefined}>{inDirectory && <a href="../../#projects">项目目录</a>}</Masthead>
    <main><div className="app-title"><div><span className="eyebrow">{project.label}</span><h1>{project.name}</h1></div><div className="title-art"><Artwork shape={project.shape}/></div></div>
    {temporary && <p role="alert">浏览器存储不可用，本次修改仅在当前页面保留。</p>}
    {children}</main>
    <SiteFooter project={project}/>
  </div>
}
