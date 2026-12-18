export type ProjectGroup={id:string,name:string,archived:boolean}
export type Note={id:string,content:string,name:string,created_at:string}
export const priorities=['低','普通','高','紧急'] as const
export type PersonalDesk={
  user:{id:string,admin:boolean,display_name:string,login:string,bio:string,symbol:string,team:string}
  apps:{slug:string,favorite:boolean,opened_at:string|null}[]
  notices:{id:string,task_id:string,message:string,seen:boolean,created_at:string,title:string}[]
  unread:number,chatUnread:number
  reminders:{id:string,name:string,due:number}[]
  pending:{id:string,title:string,priority:string,due:string}[]
}
export type Resource={id:string,kind:'agent'|'document',name:string,content:string,version:number}
export type ModelChoice={id:string,provider:string,model:string,external:boolean}
export type Attachment={name:string,content:string}
export type Selection={
  agent?:Pick<Resource,'id'|'version'>,documents?:Pick<Resource,'id'|'version'>[],attachment?:Attachment
}
export function excerpts(prompt:string,documents:Resource[]){
  const words=new Set(prompt.toLowerCase().match(/[a-z0-9_]{2,}|[\u3400-\u9fff]/gu)??[])
  for(const run of prompt.match(/[\u3400-\u9fff]{2,}/gu)??[]){
    for(let i=1;i<run.length;i++)words.add(run.slice(i-1,i+1))
  }
  return documents.flatMap(doc=>{
    const chars=Array.from(doc.content)
    const blocks=[]
    for(let i=0;i<chars.length;i+=700){
      const text=chars.slice(i,i+800).join('')
      const lower=text.toLowerCase()
      let score=0
      for(const word of words)if(lower.includes(word))score+=word.length===1?1:5
      blocks.push({score,name:doc.name,content:text,offset:i})
    }
    return blocks.sort((a,b)=>b.score-a.score).slice(0,2)
  })
}
