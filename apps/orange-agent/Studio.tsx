import {useEffect,useRef,useState} from 'react'
import {apiRequest} from '../../shared/api'
import {excerpts,type Resource,type Attachment,type Selection} from '../../shared/work'
import {accept,readFile} from './files'
import {TeamTools} from './TeamTools'

const path='/api/agent/hosted/resources'
const ref=({id,version}:Resource)=>({id,version})
const blank=(kind:Resource['kind']):Resource=>({id:crypto.randomUUID(),version:0,name:'',content:'',kind})
type Props={preparing:(flag:boolean)=>void,owner:string,draft:string,selection:Selection,change:(s:Selection)=>void,write:(s:string)=>void,disabled:boolean}
export function Studio({preparing,owner,draft,selection,change,write,disabled}:Props){
  const alive=useRef(true)
  const [items,set]=useState<Resource[]>([])
  const [editor,edit]=useState<Resource|null>(null)
  const [error,fail]=useState('')
  const [busy,lock]=useState(false)
  const [search,filter]=useState('')
  const docs=items.filter(r=>r.kind==='document'),agents=items.filter(r=>r.kind==='agent')
  const chosen=(selection.documents??[]).flatMap(r=>docs.filter(d=>d.id===r.id && d.version===r.version))
  const active=agents.find(a=>a.id===selection.agent?.id)
  async function refresh(){
    const result=await apiRequest<{owner:string,items:Resource[]}>(path)
    if(result.owner!==owner)throw Error('账号已变化，请刷新')
    set(result.items)
  }
  async function run(work:()=>Promise<void>){
    preparing(true);lock(true);fail('')
    try{await work()}catch(e){fail((e as Error).message)}finally{if(alive.current)preparing(false);lock(false)}
  }
  useEffect(()=>{alive.current=true;void run(refresh);return ()=>{alive.current=false}},[])
  function attach(data:Attachment,prompt?:string){
    if(!alive.current)return
    if(data.content.length>24000){fail('材料超过 24000 字，请下载后节选上传');return}
    if(selection.attachment && !window.confirm('替换当前附件？'))return
    change({...selection,attachment:data})
    if(prompt && !draft.trim())write(prompt)
  }
  async function save(r:Resource,remove=false){
    if(remove && !window.confirm('删除「'+r.name+'」？已生成的对话仍会保留。'))return
    await apiRequest(path,remove?'DELETE':'POST',{...r,ownerId:owner})
    if(!alive.current)return
    edit(null)
    change({...selection,agent:selection.agent?.id===r.id?undefined:selection.agent,documents:selection.documents?.filter(d=>d.id!==r.id)})
    await refresh()
  }
  return <fieldset className="studio" disabled={busy||disabled}>
    <legend>本次生成</legend>
    {error && <p role="alert">{error}</p>}
    <div className="form-grid">
      <label>智能体<select value={active?.id??''} onChange={e=>{
        const found=agents.find(a=>a.id===e.target.value)
        change({...selection,agent:found?ref(found):undefined})
      }}><option value="">默认助手</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label>对话附件<input type="file" accept={accept} onChange={e=>{
        const file=e.target.files?.[0];e.target.value=''
        if(file)void run(async()=>attach(await readFile(file,24000)))
      }}/></label>
    </div>
    <small>支持 TXT、Markdown、CSV、JSON、LOG、PDF、DOCX 和 XLSX。浏览器提取文字，发送前可预览。</small>
    {active && <details><summary>查看智能体指令</summary><pre>{active.content}</pre></details>}
    {selection.attachment && <div className="source-preview">
      <details><summary>附件 · {selection.attachment.name}（{selection.attachment.content.length} 字符）</summary>
        <pre>{selection.attachment.content}</pre></details>
      <button onClick={()=>change({...selection,attachment:undefined})}>移除附件</button>
    </div>}
    <details>
      <summary>我的智能体与知识库 · 已选 {chosen.length} 份资料</summary>
      <div className="controls">
        <button onClick={()=>edit(blank('agent'))}>新建智能体</button>
        <button onClick={()=>edit(blank('document'))}>添加资料</button>
        <button onClick={()=>void run(async()=>{await refresh();change({attachment:selection.attachment})})}>刷新并清空选择</button>
      </div>
      {editor && <form onSubmit={e=>{e.preventDefault();void run(()=>save(editor))}}>
        <label>名称<input value={editor.name} required maxLength={80} onChange={e=>edit({...editor,name:e.target.value})}/></label>
        {editor.kind==='document' && <label>导入资料<input type="file" accept={accept} onChange={e=>{
          const file=e.target.files?.[0];e.target.value=''
          if(file)void run(async()=>{
            const data=await readFile(file,32000)
            edit({...editor,name:editor.name||data.name,content:data.content})
          })
        }}/></label>}
        <label>{editor.kind==='agent'?'系统指令':'资料正文'}<textarea required rows={5} maxLength={editor.kind==='agent'?3000:32000} value={editor.content}
          onChange={e=>edit({...editor,content:e.target.value})}/></label>
        <div className="controls"><button className="primary">保存到我的账号</button><button type="button" onClick={()=>edit(null)}>取消编辑</button></div>
      </form>}
      <p>仅对本人可见。每次最多勾选三份资料，每份按本次提问匹配至多两段。</p>
      <label>检索知识库<input type="search" value={search} onChange={e=>filter(e.target.value)}/></label>
      <div className="source-list">{items.filter(r=>(r.name+r.content).toLowerCase().includes(search.toLowerCase())).map(r=><div key={r.id}>
        {r.kind==='document'?<label><input type="checkbox" checked={chosen.includes(r)} disabled={chosen.length>=3&&!chosen.includes(r)}
          onChange={e=>change({...selection,documents:(e.target.checked?[...chosen,r]:chosen.filter(it=>it!==r)).map(ref)})}/>{r.name}</label>:<span>智能体 · {r.name}</span>}
        <button onClick={()=>edit(r)}>编辑</button><button onClick={()=>void run(()=>save(r,true))}>删除</button>
      </div>)}</div>
    </details>
    {chosen.length>0 && <details><summary>预览知识库引用</summary>
      {excerpts(draft.trim(),chosen).map((b,i)=><div key={i}><strong>{b.name}</strong><pre>{b.content}</pre></div>)}
    </details>}
    <TeamTools owner={owner} attach={attach}/>
  </fieldset>
}
