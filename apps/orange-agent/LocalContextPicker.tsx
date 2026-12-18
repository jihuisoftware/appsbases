import {useState} from 'react'
import {useSaved} from '../../shared/storage'
import type {Topic} from '../../shared/agent-conversation'
import {localContext,type ContextRound} from '../../shared/hosted-context'

export function LocalContextPicker({change,disabled}:{change:(rows:ContextRound[])=>void,disabled:boolean}) {
  const [topics]=useSaved<Topic[]>('agent.topics',[])
  const [topic,setTopic]=useState('')
  const [rows,setRows]=useState<ContextRound[]>([])
  const [chosen,choose]=useState<Set<number>>(new Set())
  const local=Array.isArray(topics)?topics.filter(t=>t && typeof t.id==='string' && typeof t.title==='string' && Array.isArray(t.messages)):[]

  return <fieldset disabled={disabled}><legend>首条提问的上下文</legend>
    <label>本机主题<select value={topic} onChange={e=>{
      const selected=local.find(t=>t.id===e.target.value)
      const valid=selected?.messages.filter(m=>m && ['assistant','user'].includes(m.role) && typeof m.content==='string')??[]
      setTopic(e.target.value);setRows(localContext(valid));choose(new Set());change([])
    }}><option value="">新对话，不带入历史</option>
      {local.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
    {topic && <p>{rows.length?'勾选要随首条提问发送的完整问答。':'此主题没有可带入的完整问答。'}</p>}
    {rows.map((row,i)=><details key={i} open={chosen.has(i)||undefined}><summary>问答 {i+1} · {row.prompt.slice(0,60)}</summary>
      <p className="context-text">{row.prompt}</p><p className="context-text">{row.answer}</p>
      <label className="inline"><input type="checkbox" checked={chosen.has(i)} onChange={e=>{
        const next=new Set(chosen)
        if(e.target.checked)next.add(i);else next.delete(i)
        choose(next);change(rows.filter((_,index)=>next.has(index)))
      }}/>带入第 {i+1} 轮问答</label></details>)}
    {topic && <p>将发送 {chosen.size} 轮历史问答。</p>}
  </fieldset>
}
