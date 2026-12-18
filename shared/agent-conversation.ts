import type {ChatMessage} from './ollama-stream.ts'

export type Status='incomplete'|'stopped'|'failed'|'complete'|'limited'
export type Message=ChatMessage & {id?:string, model?:string, status?:Status, finishedAt?:string, retry?:boolean}
export type Topic={id:string,title:string,messages:Message[]}

// Retries are displayed together. Only the latest usable answer to each question goes to the model.
export function contextFor(messages:Message[]):ChatMessage[] {
  const history:ChatMessage[]=[]
  for(const message of messages) {
    const {role,content,status}=message
    if(role==='user'){history.push({role,content});continue}
    if(!content || (status && status!=='complete' && status!=='limited'))continue
    if(history.at(-1)?.role==='assistant')history.pop()
    history.push({role,content})
  }
  return history
}
export function lastQuestion(messages:Message[]) {
  for(let i=messages.length-1;i>=0;i--)if(messages[i].role==='user')return i
  return -1
}
