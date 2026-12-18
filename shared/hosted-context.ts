import {contextFor,type Message} from './agent-conversation.ts'
export type ContextRound={prompt:string,answer:string}

// Preserve whole pairs and their original order when truncating context.
export function recentRounds(rounds:ContextRound[],budget:number) {
  let start=rounds.length
  while(start>0 && rounds.length-start<12){
    const row=rounds[start-1]
    budget-=row.prompt.length+row.answer.length
    if(budget<0)break
    start--
  }
  return rounds.slice(start)
}
export function localContext(messages:Message[]) {
  const history=contextFor(messages)
  const pairs:ContextRound[]=[]
  for(let i=1;i<history.length;i++){
    if(history[i].role==='assistant' && history[i].content.trim() && history[i-1].role==='user' && history[i-1].content.trim())
      pairs.push({prompt:history[i-1].content,answer:history[i].content})
  }
  return recentRounds(pairs,20000)
}
export function parseContext(value:unknown):ContextRound[] {
  if(value===undefined)return []
  if(!Array.isArray(value) || value.length>12)throw Error('最多可带入十二轮历史问答')
  let size=0
  return value.map(row=>{
    if(!row || typeof row.prompt!=='string' || !row.prompt.trim() || typeof row.answer!=='string' || !row.answer.trim()
      || /[\u0000\uD800-\uDFFF]/u.test(row.prompt) || /[\u0000\uD800-\uDFFF]/u.test(row.answer))throw Error('历史问答格式无效')
    size+=row.prompt.length+row.answer.length
    if(size>20000)throw Error('带入的历史超过长度限制')
    return {prompt:row.prompt,answer:row.answer}
  })
}
