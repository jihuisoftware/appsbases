import {SiteStudio,Visitor,People} from './Sites'
import {Publications} from './Publications'
import {PublicStory} from './PublishedWorks'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Artwork, Workspace, inDirectory } from '../../shared/ui'
import { projects } from '../../shared/projects'
import { useSaved } from '../../shared/storage'

const portfolio = projects.filter(project => project.slug !== 'homepage')
const defaults = {name:'APPSBASES', bio:''}
const categories = ['全部', '智能体', '流媒体', '宠物生活']

function Portfolio() {
  const [savedProfile, save] = useSaved<typeof defaults | null>('homepage.profile', null)
  const profile=savedProfile ?? defaults
  const [draft, edit] = useState<typeof defaults | null>(null)
  const [category, setCategory] = useState('全部')
  const [expanded, expand] = useState('')
  const visible = portfolio.filter(p => category === '全部' || p.label.includes(category))
  const params=new URLSearchParams(location.search)
  const site=params.get('site')
  if(params.get('view')==='people')return <Workspace slug="homepage"><People/></Workspace>
  if(site || params.get('view')==='studio')return <Workspace slug="homepage"><a className="text-link" href="./">返回作品集</a>{site?<Visitor handle={site}/>:<SiteStudio/>}</Workspace>
  const workId = new URLSearchParams(location.search).get('work')
  if (workId) return <Workspace slug="homepage"><PublicStory id={workId}/></Workspace>
  if (new URLSearchParams(location.search).get('view') === 'local') return <Workspace slug="homepage"><a className="text-link" href="./">返回公开主页</a><section className="profile">
    <div><p className="eyebrow">本机简介 · 仅此浏览器可见</p><h2>{profile.name}</h2><p className="bio">{profile.bio}</p>
      <button onClick={() => edit({...profile})}>编辑本机简介</button></div>
    <div className="portrait steps-surface"><Artwork shape="steps"/></div>
  </section>
  {draft && <form className="editor panel" onSubmit={e => { e.preventDefault(); if (draft.name.trim()) { save(() => ({name:draft.name.trim(), bio:draft.bio.trim()})); edit(null) } }}>
    <h3>编辑简介</h3><label>显示名称<input autoFocus required maxLength={60} value={draft.name} onChange={e => edit({...draft, name:e.target.value})}/></label>
    <label>个人介绍<textarea rows={3} maxLength={500} value={draft.bio} onChange={e => edit({...draft, bio:e.target.value})}/></label>
    <div className="controls"><button className="primary" disabled={!draft.name.trim()}>保存简介</button><button type="button" onClick={() => edit(null)}>取消</button></div><p className="muted">修改保存在当前浏览器。</p></form>}
  </Workspace>
  return <Workspace slug="homepage"><nav className="controls"><a className="button primary" href="?view=studio">我的个人站点</a><a className="button" href="?view=people">浏览公开站点</a></nav><Publications localProfile={savedProfile}/>
  <section><div className="toolbar"><h2>项目作品</h2><div className="controls">{categories.map(c => <button aria-pressed={c === category} key={c} onClick={() => setCategory(c)}>{c}</button>)}</div></div>
    <div className="portfolio-grid">{visible.map(p => <article key={p.slug} className="work"><div className={'card-image ' + p.shape + '-surface'}><Artwork shape={p.shape}/></div>
      <div className="work-body"><p className="eyebrow">{p.label}</p><h3>{p.name}</h3><p>{p.summary}</p>
        <div className="controls">{inDirectory && <a className="button" href={'../' + p.slug + '/'}>打开作品</a>}
        <button aria-expanded={expanded === p.slug} onClick={() => expand(expanded === p.slug ? '' : p.slug)}>实现参考</button></div>
        {expanded === p.slug && <p className="detail">使用 React 和 TypeScript 开发。参考项目 <a className="text-link" href={p.url} target="_blank" rel="noreferrer">{p.source}</a>。</p>}
      </div></article>)}</div></section></Workspace>
}
createRoot(document.getElementById('root')!).render(<Portfolio/>)
