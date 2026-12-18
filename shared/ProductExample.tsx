import {useState} from 'react'
import {usePublication} from './usePublication'
import {BoardDemo} from './DirectoryDemo'
import {lookup} from './project-lookup'
import type {Project} from './projects'

function QueryExample(){
  const questions=['这些项目由谁开发？','有哪些直播项目？']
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
export default function Example({slug}:{slug:Project['slug']}){
  switch(slug){
    case 'operation-agent':return <BoardDemo/>
    case 'orange-agent':return <QueryExample/>
    case 'homepage':return <PublishedExample/>
    case 'pet-street':return <section className="product-example"><div className="demo-heading"><h2>栗子的日常</h2><span>示例档案 · 橘猫</span></div>
      <dl className="pet-sample"><dt>12 月 2 日 · 08:10</dt><dd>喂食 · 吃完了早餐。</dd>
        <dt>12 月 2 日 · 18:30</dt><dd>玩耍 · 和家人玩了一会儿小球。</dd></dl></section>
  }
}
