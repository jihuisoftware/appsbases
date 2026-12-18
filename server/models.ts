import type {ModelChoice} from '../shared/work.ts'

export type Provider=ModelChoice & {key?:string,endpoint?:string}
const vendors=[
  ['OPENAI','OpenAI','https://api.openai.com/v1/chat/completions'],
  ['DEEPSEEK','DeepSeek','https://api.deepseek.com/chat/completions'],
  ['QWEN','通义千问','https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions']
] as const

export function providers(env:NodeJS.ProcessEnv){
  const all:Provider[]=[]
  function list(raw?:string){
    return [...new Set((raw||'').split(',').map(s=>s.trim()).filter(Boolean))]
  }
  for(const model of list([env.APPSBASES_HOSTED_MODEL,env.APPSBASES_OLLAMA_MODELS].join(','))){
    all.push({id:'ollama:'+model,provider:'Ollama',model,external:false})
  }
  for(const [code,provider,endpoint] of vendors){
    const key=env['APPSBASES_'+code+'_KEY']?.trim()
    for(const model of list(env['APPSBASES_'+code+'_MODELS'])){
      if(!key)throw Error(provider+' 缺少服务器密钥')
      all.push({id:code+':'+model,model,provider,endpoint,key,external:true})
    }
  }
  return all
}
export function publicModel({model,provider,id,external}:Provider):ModelChoice{
  return {model,provider,id,external}
}

export async function compatibleChat(provider:Provider,messages:unknown[],max:number,signal:AbortSignal,
  append:(text:string)=>void,usage:(input:number|null,output:number|null)=>void){
  if(!provider.key || !provider.endpoint)throw Error('模型配置缺失')
  const response=await fetch(provider.endpoint,{
    method:'POST',signal,redirect:'error',
    headers:{Authorization:'Bearer '+provider.key,'Content-Type':'application/json'},
    body:JSON.stringify({model:provider.model,messages,stream:true,max_tokens:max,stream_options:{include_usage:true}})
  })
  if(!response.ok || !response.body)throw Error('上游模型服务不可用')
  const reader=response.body.getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let pending='',received=false,finish=''
  const tokens=(n:unknown)=>typeof n==='number' && Number.isInteger(n) && n>=0 && n<=2147483647?n:null
  try{
    while(true){
      const {done,value}=await reader.read()
      pending+=decoder.decode(value,{stream:!done})
      const lines=pending.split('\n')
      pending=done?'':lines.pop()!
      if(pending.length>1048576)throw Error('上游消息过长')
      for(const line of lines){
        if(!line.startsWith('data:'))continue
        const data=line.slice(5).trim()
        if(data==='[DONE]'){
          if(finish==='length')return 'limited' as const
          if(!received || finish!=='stop')throw Error('模型未正常结束')
          return 'complete' as const
        }
        const event=JSON.parse(data)
        if(event.error)throw Error('模型服务返回错误')
        const choice=event.choices?.[0]
        if(choice?.finish_reason)finish=choice.finish_reason
        const text=choice?.delta?.content
        if(typeof text==='string' && text){append(text);if(text.trim())received=true}
        if(event.usage)usage(tokens(event.usage.prompt_tokens),tokens(event.usage.completion_tokens))
      }
      if(done)throw Error('上游模型连接中断')
    }
  }finally{await reader.cancel();reader.releaseLock()}
}
