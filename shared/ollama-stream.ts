export type ChatMessage = {role:'user'|'assistant', content:string}

/** Ollama sends one JSON object per line. Network chunks can split a UTF-8 character or a line. */
export async function readChatResponse(response:Response, append:(text:string)=>void, onThinking?:()=>void,
  usage?:(input:number|null,output:number|null)=>void) {
  if(!response.ok)throw Error('本机模型服务返回 HTTP '+response.status)
  if(!response.body)throw Error('模型没有返回数据流')
  const reader=response.body.getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let pending=''
  let receivedText=false
  let thinking=false
  function consume(line:string) {
    if(!line.trim())return
    let event
    try {event=JSON.parse(line)} catch {throw Error('模型返回的片段不完整')}
    if(!event || typeof event!=='object')throw Error('模型返回了无法识别的片段')
    if(event.error)throw Error('本机模型报告生成失败')
    if(typeof event.done!=='boolean')throw Error('模型返回了无法识别的片段')
    const text=event.message?.content
    if(!thinking && !receivedText && event.message?.thinking){
      thinking=true
      onThinking?.()
    }
    if(typeof text==='string' && text.length){
      append(text)
      if(text.trim())receivedText=true
    }
    if(event.done){
      const count=(n:unknown)=>typeof n==='number' && Number.isSafeInteger(n) && n>=0 && n<=2147483647?n:null
      usage?.(count(event.prompt_eval_count),count(event.eval_count))
      if(!receivedText && event.done_reason!=='length')throw Error('模型未返回正文')
      return event.done_reason==='length'?'limited' as const:'complete' as const
    }
  }
  try {
    while(true){
      const {value,done}=await reader.read()
      pending+=decoder.decode(value,{stream:!done})
      const lines=pending.split('\n')
      pending=done?'':lines.pop()!
      for(const line of lines){
        const status=consume(line)
        if(status)return status
      }
      if(done)throw Error('模型连接在回复完成前中断')
    }
  } finally {
    try {await reader.cancel()} finally {reader.releaseLock()}
  }
}

export async function streamChat(endpoint:string,model:string,messages:ChatMessage[],signal:AbortSignal,append:(text:string)=>void,onThinking?:()=>void) {
  const response=await fetch(endpoint+'/api/chat',{
    method:'POST',headers:{'Content-Type':'application/json'},signal,
    body:JSON.stringify({model,messages,stream:true})
  })
  return readChatResponse(response,append,onThinking)
}
