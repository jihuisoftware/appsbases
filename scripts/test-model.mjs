// Preloaded only in the isolated browser-test API. No requests leave this process.
if(process.env.NODE_ENV!=='test')throw Error('仅限隔离测试')
globalThis.fetch=async(url,options)=>{
  if(url!=='http://127.0.0.1:11434/api/chat')throw Error('测试不允许访问外部模型')
  const {messages,model}=JSON.parse(options.body)
  const content=messages.at(-1).content
  const valid=model==='second' && messages[0].role==='system' && content.includes('样例知识') && content.includes('春季上线')
  const answer=valid?'1. 准备发布清单\n2. 核对上线日期\n\n|项|数量|\n|---|---|\n|任务|2|':'缺少测试材料'
  return Response.json({message:{content:answer},done:true,eval_count:15})
}
