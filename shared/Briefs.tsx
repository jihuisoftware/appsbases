import {useState,useRef} from 'react'
import {apiRequest} from './api'
import {inDirectory} from './ui'

type Archive={actorId:string,admin:boolean,enabled:boolean,items:{period:string,date:string,generated_at:string}[]}
export function Briefs({actorId,insert}:{actorId:string,insert?:(text:string)=>void}){
  const [period,choose]=useState('')
  const [text,show]=useState('')
  const [error,fail]=useState('')
  const [archive,setArchive]=useState<Archive>()
  const [saving,lock]=useState(false)
  const ticket=useRef(0)
  async function history(enabled?:boolean){
    lock(true);fail('')
    try{
      const data=await apiRequest<Archive>('/api/operations/brief/archive',enabled===undefined?'GET':'POST',
        enabled===undefined?undefined:{actorId,enabled})
      if(data.actorId!==actorId)throw Error('账号已变化，请刷新')
      setArchive(data)
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  async function generate(next:string){
    choose(next);show('');fail('')
    const n=++ticket.current
    try{
      const route=next.includes('/')?'archive?after='+encodeURIComponent(next):next
      const result=await apiRequest<{actorId:string,text?:string,content?:string}>('/api/operations/brief/'+route)
      if(n!==ticket.current)return
      if(result.actorId!==actorId)throw Error('账号已切换，请刷新')
      show(result.text??result.content??'')
    }catch(e){if(n===ticket.current)fail((e as Error).message)}
  }
  return <section className="brief-tools">
    <div className="controls">
      <button onClick={()=>void generate('day')}>生成日报</button>
      <button onClick={()=>void generate('week')}>生成周报</button>
      {!insert && <button disabled={saving} aria-expanded={!!archive} onClick={()=>archive?setArchive(undefined):void history()}>自动报告与归档</button>}
      {period && <button onClick={()=>{choose('');ticket.current++}}>关闭报告</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {archive && <div className="panel">
      <div className="section-row"><h3>团队自动报告 · {archive.enabled?'已开启':'未开启'}</h3>
        {archive.admin && <button disabled={saving} onClick={()=>void history(!archive.enabled)}>{archive.enabled?'暂停自动报告':'开启自动报告'}</button>}
      </div>
      <p>服务运行时，每天上海时间 18 点后生成日报，周五同时生成周报。只汇总团队任务，最近 60 份仅团队成员可读。服务全天离线时不补写。</p>
      <div className="controls">{archive.items.map(item=><button key={item.period+item.date}
        onClick={()=>void generate(item.period+'/'+item.date)}>{item.date} {item.period==='day'?'日报':'周报'}</button>)}</div>
    </div>}
    {period && !error && <div className="panel">
      {!text?<p>正在汇总团队任务…</p>:<>
        <pre>{text}</pre>
        <div className="controls">
          <a className="button" download={'运营'+(period.startsWith('week')?'周报':'日报')+'.md'} href={'data:text/markdown;charset=utf-8,'+encodeURIComponent(text)}>下载 Markdown</a>
          {insert?<button onClick={()=>insert(text)}>引用到本次对话</button>:inDirectory && <a className="button" href={'../orange-agent/?view=hosted&brief='+period}>用 AI 整理 ↗</a>}
        </div>
      </>}
    </div>}
  </section>
}
