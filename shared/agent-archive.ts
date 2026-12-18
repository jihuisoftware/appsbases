import type {Message,Status,Topic} from './agent-conversation.ts'

export type Snapshot = Pick<Topic,'title'|'messages'>
export type ArchiveEntry = {id:string,title:string,count:number,created_at:string}
export type ArchivePage = {user:{id:string,name:string,login:string},entries:ArchiveEntry[],next:string|null}
export type ArchiveDetail = ArchiveEntry & {source:string,localId:string,messages:Message[]}
const statuses:Status[]=['incomplete','stopped','failed','complete','limited']
const byteLimit=380*1024

function plainText(value:unknown):value is string {
  return typeof value==='string' && !/[\u0000\uD800-\uDFFF]/u.test(value)
}

// Both preview and API reconstruct the payload. Local settings and unknown fields stay on the device.
export function snapshotOf(input:unknown):Snapshot {
  if(!input || typeof input!=='object')throw Error('无效的会话')
  const t=input as Record<string,unknown>
  if(!plainText(t.title)||!t.title.trim()||t.title.length>300)throw Error('主题标题无效')
  if(!Array.isArray(t.messages)||!t.messages.length)throw Error('空主题无需保存')
  const messages:Message[]=t.messages.map((raw:unknown,i:number)=>{
    if(!raw || typeof raw!=='object')throw Error('第 '+(i+1)+' 条消息无效')
    const m=raw as Record<string,unknown>
    if((m.role!=='assistant' && m.role!=='user') || !plainText(m.content))throw Error('第 '+(i+1)+' 条消息格式无效')
    const message:Message={role:m.role,content:m.content}
    if(m.role==='assistant'){
      if(m.model!==undefined){if(!plainText(m.model)||m.model.length>256)throw Error('模型名称无效');message.model=m.model}
      if(m.status!==undefined){
        if(!statuses.includes(m.status as Status))throw Error('回复状态无效')
        message.status=m.status as Status
      }
      if(m.finishedAt!==undefined){
        if(typeof m.finishedAt!=='string'||!Number.isFinite(Date.parse(m.finishedAt)))throw Error('回复时间无效')
        message.finishedAt=new Date(m.finishedAt).toISOString()
      }
      if(m.retry===true)message.retry=true
    }
    return message
  })
  const snapshot={title:t.title,messages}
  if(new TextEncoder().encode(JSON.stringify(snapshot)).length>byteLimit)throw Error('单份会话记录超过 380 KiB')
  return snapshot
}
