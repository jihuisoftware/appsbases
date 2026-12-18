import gfm from 'remark-gfm'
import highlight from 'rehype-highlight'
import {useState} from 'react'
import {memo} from 'react'
import Markdown from 'react-markdown'
import type {Message,Status} from '../../shared/agent-conversation'

export const statusText:Record<Status,string>={
  incomplete:'未收到结束标记',stopped:'已停止',failed:'生成中断',complete:'已完成',limited:'已达到模型输出上限'
}
const ReplyBody=memo(function ReplyBody({text}:{text:string}) {
  const [copied,set]=useState('')
  return <div className="reply-body"><Markdown remarkPlugins={[gfm]} rehypePlugins={[highlight]} skipHtml components={{
    img:({alt})=><span>{alt||'图片'}</span>,
    a:({href,children})=>href?.startsWith('https://')||href?.startsWith('http://')
      ?<a href={href} target="_blank" rel="noreferrer">{children}</a>:<span>{children}</span>
  }}>{text}</Markdown>
    <button className="copy-answer" onClick={async()=>{
      try{await navigator.clipboard.writeText(text);set('已复制')}catch{set('请手动复制')}
    }}>{copied||'复制 Markdown'}</button>
    {copied==='请手动复制' && <textarea readOnly value={text} aria-label="Markdown 原文" onFocus={e=>e.target.select()}/>}
  </div>
})

export function MessageView({message:m,active=false}:{message:Message,active?:boolean}) {
  return <article className={'message '+m.role}>
    <strong>{m.role==='user'?'你':m.model??'ORANGE'}{m.retry?' · 重新生成':''}</strong>
    {m.content && (m.role==='assistant' && m.model!=='项目查询' && m.status!=='incomplete'
      ?<ReplyBody text={m.content}/>:<p>{m.content}</p>)}
    {m.status && <small>{active && m.status==='incomplete'?(m.content?'正在生成':'等待正文'):statusText[m.status]}</small>}
    {m.finishedAt && <time dateTime={m.finishedAt}>{new Date(m.finishedAt).toLocaleString('zh-CN')}</time>}
  </article>
}
