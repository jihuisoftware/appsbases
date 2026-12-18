import {useState} from 'react'
import {usePublication} from './usePublication'
import {Artwork,Masthead,SiteFooter} from './ui'
import {BoardDemo} from './DirectoryDemo'
import {FeedbackForm} from './FeedbackForm'
import {lookup} from './project-lookup'
import type {Project} from './projects'

type Entry={label:string,view:string,detail:string}
type Guide={headline:string,entries:Entry[]}
const guides:Record<Project['slug'],Guide>={
  'orange-agent':{headline:'选择在哪里进行对话',entries:[
    {label:'本机项目查询与模型',view:'',detail:'直接查询项目。连接这台设备上的 Ollama 后可自由对话，主题保存在浏览器中。'},
    {label:'个人账号记录',view:'account',detail:'登录后保存选定的会话版本，也可以在另一台设备取回。'},
    {label:'托管对话',view:'hosted',detail:'受邀成员使用管理员启用的服务器模型。发送前可选择带入的本机问答。'}]},
  'orange-streaming':{headline:'播放本机片源或团队片目',entries:[
    {label:'样片与本机播放',view:'',detail:'播放 MP4 或 HLS，收藏的片源地址保存在当前浏览器。'},
    {label:'团队媒体库',view:'library',detail:'登录后收藏授权片目、建立播放列表并跨设备续播。管理员可上传视频和字幕。'}]},
  'operation-agent':{headline:'从任务状态生成运营简报',entries:[
    {label:'本机看板',view:'',detail:'直接创建任务、更新状态并生成简报，数据留在当前浏览器。'},
    {label:'团队工作区',view:'team',detail:'受邀成员按权限指派任务、查看变更历史，共享团队简报。'}]},
  'homepage':{headline:'浏览作品与作者介绍',entries:[
    {label:'公开作品',view:'',detail:'访问已发布版本。获授权的编辑者和发布负责人可从主页打开作品发布工作台。'},
    {label:'我的本机简介',view:'local',detail:'在当前浏览器编辑个人介绍，发布前可在本机保存和查看。'},
    {label:'浏览公开站点',view:'people',detail:'按姓名、地址或介绍查找个人站点，阅读文章和浏览相册。'},
    {label:'我的个人站点',view:'studio',detail:'受邀成员可设置个人地址和主题，保存草稿后由本团队的发布负责人审核。'}]},
  'pet-street':{headline:'按宠物查看每天的照护记录',entries:[
    {label:'本机记录',view:'',detail:'为宠物建档，记录喂食、散步和玩耍。本机记录保存在当前浏览器。'},
    {label:'私人账号档案',view:'private',detail:'受邀成员可选择导入本机档案，保存照片并跨设备查看自己的宠物时间线。'},
    {label:'照护中心',view:'care',detail:'登记体重、消费和提醒，授权家人共同维护照护账本。'},
    {label:'动态广场',view:'square',detail:'浏览主人主动公开的宠物主页，登录后可关注和评论。'}]}
}

function QueryExample(){
  const questions=['这些项目由谁开发？','有哪些流媒体项目？']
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
function Example({slug}:{slug:Project['slug']}){
  switch(slug){
    case 'operation-agent':return <BoardDemo/>
    case 'orange-agent':return <QueryExample/>
    case 'orange-streaming':return <section className="product-example"><h2>播放八秒样片</h2>
      <video controls playsInline preload="none" aria-label="波形动画样片" src="../../media/wave.mp4"/></section>
    case 'homepage':return <PublishedExample/>
    case 'pet-street':return <section className="product-example"><div className="demo-heading"><h2>栗子的日常</h2><span>示例档案 · 犬</span></div>
      <dl className="pet-sample"><dt>12 月 2 日 · 08:10</dt><dd>喂食 · 吃完了早餐。</dd>
        <dt>12 月 2 日 · 18:30</dt><dd>散步 · 在公园走了半小时。</dd></dl></section>
  }
}
export function ProductPage({project}:{project:Project}){
  const guide=guides[project.slug]
  const app='../../apps/'+project.slug+'/'
  return <div className="page product-page"><Masthead home="../../"><nav><a href="../../#projects">返回项目目录</a><a href="../../?view=desk">个人工作台</a></nav></Masthead>
    <main><section className={'product-banner '+project.shape+'-surface'}><div><p>{project.label}</p><h1>{project.name}</h1><p>{project.summary}</p></div>
      <div className="product-emblem"><Artwork shape={project.shape}/></div></section>
    <div className="product-body"><section className="product-access"><h2>{guide.headline}</h2>
      {guide.entries.map(entry=><div key={entry.label}><h3><a href={app+(entry.view?'?view='+entry.view:'')}>{entry.label}</a></h3><p>{entry.detail}</p></div>)}
    </section><Example slug={project.slug}/></div></main>
    <FeedbackForm initial={project.slug}/><SiteFooter project={project}/></div>
}
