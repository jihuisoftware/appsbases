import {useState} from 'react'
import {projects,type Project} from './projects'
import {introductions} from './introductions'
import {Arrow} from './Showcase'
import './scene-preview.css'

const paths={
  wave:'M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  orbit:'m10 3 2.4 6.6L19 12l-6.6 2.4L10 21l-2.4-6.6L1 12l6.6-2.4ZM19 2v6m-3-3h6m-2 11v5m-2.5-2.5h5',
  tiles:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM8 8v6m4-6v9m4-9v3',
  steps:'M3 4h18v16H3zM3 9h18M9 9v11',
  paw:'M9 12q3-4 6 0l4 5q1 5-4 4a10 10 0 0 0-6 0q-5 1-4-4ZM7 6a2 2.6 0 1 0 4 0 2 2.6 0 1 0-4 0M14 6a2 2.6 0 1 0 4 0 2 2.6 0 1 0-4 0M2 11a1.6 2 0 1 0 3.2 0 1.6 2 0 0 0-3.2 0M19 11a1.6 2 0 1 0 3.2 0 1.6 2 0 0 0-3.2 0',
  camera:'M2 6h13v12H2zM15 10l7-4v12l-7-4',
  file:'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6m-6 4h4',
  check:'m4 12 5 5L20 6',
  signal:'M4 14v5m5-9v9m5-13v13m5-17v17'
}
function Icon({name}:{name:keyof typeof paths}){
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}

function Broadcast(){
  const [routes,setRoutes]=useState([true,true,true])
  const count=routes.filter(Boolean).length
  return <div className="broadcast">
    <div className="feed"><Icon name="camera"/><b>现场信号</b><small>1080p · 30 fps</small></div>
    <svg className="routes" viewBox="0 0 400 200" preserveAspectRatio="none" fill="none" aria-hidden="true">
      {['M200 100C330 100 270 28 400 28','M200 100H400','M200 100C330 100 270 172 400 172','M0 100H200'].map((d,i)=>
        <g key={d} data-on={i===3?!!count:routes[i]}><path d={d}/><path d={d}/></g>)}
    </svg>
    <div className="relay"><Icon name="wave"/><b aria-live="polite">{count} 路推流</b></div>
    <div className="destinations">{routes.map((on,i)=>
      <button key={i} aria-pressed={on} onClick={()=>setRoutes(routes.map((state,j)=>i===j?!state:state))}>
        <Icon name="signal"/>平台 {'ABC'[i]}<i/>
      </button>)}</div>
    <small>推流示意 · 点击平台切换线路</small>
  </div>
}

function DocumentQA(){
  const [index,select]=useState(0)
  const qa=[
    ['几点开播？','周五 19:00 正式开播。请在 18:30 前完成各平台的推流测试。'],
    ['谁负责现场？','小林负责导播和切换机位，小周负责检查各平台的画面与声音。']
  ]
  return <div className="mini qa">
    <b><Icon name="file"/>新品发布会执行方案.pdf</b>
    <div>{qa.map(([q],i)=><button key={q} aria-pressed={i===index} onClick={()=>select(i)}>{q}</button>)}</div>
    <p aria-live="polite"><Icon name="orbit"/>{qa[index][1]}</p>
    <small>模拟回答 · 未接入真实 AI</small>
  </div>
}

function Checklist(){
  const [done,change]=useState([true,false,false])
  const count=done.filter(Boolean).length
  return <div className="mini checklist">
    <b>发布会准备 <span aria-live="polite">已完成 {count} / 3</span></b>
    <progress value={count} max="3" aria-label="筹备进度"/>
    {['确认直播脚本','调试摄像机与麦克风','完成各平台试播'].map((task,i)=>
      <button key={task} aria-pressed={done[i]} onClick={()=>change(done.map((state,j)=>i===j?!state:state))}>
        <Icon name="check"/>{task}<small>{['策划','导播','运营'][i]}</small>
      </button>)}
  </div>
}

function Portfolio(){
  const [warm,set]=useState(false)
  return <div className="mini portfolio">
    <div data-warm={warm}>
      <small>LIN / 插画与设计</small><strong>沿海散步手记</strong><span>作品集　/　城市插画系列</span>
    </div>
    <div>{['薄荷','杏桃'].map((label,i)=><button key={label} aria-pressed={warm===!!i} onClick={()=>set(!!i)}>{label}主题</button>)}</div>
  </div>
}

function PetDiary(){
  const [next,set]=useState(false)
  return <div className="mini diary">
    <b><Icon name="paw"/>栗子的照护日记</b>
    <div>{['今天','明天'].map((label,i)=><button key={label} aria-pressed={next===!!i} onClick={()=>set(!!i)}>{label}</button>)}</div>
    <div aria-live="polite">{(next?['09:00　补充猫粮','14:30　预约体检']:['08:30　小林喂了早餐','17:00　和家人一起梳毛']).map(s=><p key={s}>{s}</p>)}</div>
  </div>
}

const scenes: {slug:Project['slug'],label:string,Preview:()=>React.JSX.Element}[]=[
  {slug:'orange-streaming',label:'多平台直播',Preview:Broadcast},
  {slug:'orange-agent',label:'文档问答',Preview:DocumentQA},
  {slug:'operation-agent',label:'团队协作',Preview:Checklist},
  {slug:'homepage',label:'个人网站',Preview:Portfolio},
  {slug:'pet-street',label:'宠物照护',Preview:PetDiary}
]
const demos=scenes.map(s=>({...s,product:projects.find(p=>p.slug===s.slug)!}))

export function ScenePreview(){
  const [current,choose]=useState(0)
  const {slug,Preview,product}=demos[current]
  return <section id="scenes" aria-label="互动场景示例">
    <div className="scene-tabs" role="group" aria-label="切换场景">
      {demos.map(({label,product},i)=><button key={label} aria-pressed={i===current} onClick={()=>choose(i)}>
        <Icon name={product.shape}/>{label}</button>)}
    </div>
    <div className="scene-view" key={slug}><Preview/></div>
    <div className="scene-info">
      <div aria-live="polite"><strong>{product.name}</strong><span>{introductions[slug].headline}</span></div>
      <a href={'./products/'+slug+'/'}>了解产品 <Arrow/></a>
    </div>
  </section>
}
