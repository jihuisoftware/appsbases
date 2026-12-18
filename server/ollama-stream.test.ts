import test from 'node:test'
import assert from 'node:assert/strict'
import {readChatResponse} from '../shared/ollama-stream.ts'
import {contextFor,lastQuestion,type Message} from '../shared/agent-conversation.ts'

function stream(lines:unknown[], trailingNewline=true) {
  const bytes=new TextEncoder().encode(lines.map(line=>JSON.stringify(line)).join('\r\n')+(trailingNewline?'\n':''))
  let offset=0
  return new Response(new ReadableStream({
    pull(controller){
      if(offset>=bytes.length)controller.close()
      else {controller.enqueue(bytes.slice(offset,offset+3));offset+=3}
    }
  }))
}
const piece=(content:string,done=false)=>({message:{content},done})

test('流式回复可跨多字节边界，保留正文顺序和结束状态',async()=>{
  const output:string[]=[]
  const response=stream([{message:{thinking:'中间推理',content:''},done:false},piece('台州'),piece('集汇'),{...piece('软件',true),done_reason:'length'}],false)
  let thinking=0
  assert.equal(await readChatResponse(response,text=>output.push(text),()=>{thinking++}),'limited')
  assert.equal(thinking,1)
  assert.deepEqual(output,['台州','集汇','软件'])
  assert.equal(await readChatResponse(stream([piece('答复',true)]),()=>{}),'complete')
  let billed:unknown
  assert.equal(await readChatResponse(stream([{...piece('',true),done_reason:'length',eval_count:64}]),()=>{},undefined,
    (i,o)=>{billed=[i,o]}),'limited')
  assert.deepEqual(billed,[null,64])
})

test('缺少结束标志、传输失败或模型报错均保留已交付的正文',async()=>{
  for(const events of [[piece('部分')],[piece('部分'),{error:'测试错误'}],[piece('部分'),{message:{content:'缺少状态'}}]]){
    let partial=''
    await assert.rejects(readChatResponse(stream(events),text=>{partial+=text}))
    assert.equal(partial,'部分')
  }
  await assert.rejects(readChatResponse(stream([piece('',true)]),()=>{}),/未返回正文/)
  await assert.rejects(readChatResponse(new Response('',{status:503}),()=>{}),/503/)
})

test('停止消费后关闭上游读取，保留停止前的文字',async()=>{
  let cancelled=false
  const response=new Response(new ReadableStream({
    start(c){c.enqueue(new TextEncoder().encode(JSON.stringify(piece('开头'))+'\n'))},
    cancel(){cancelled=true}
  }))
  let content=''
  await assert.rejects(readChatResponse(response,text=>{content+=text;throw Error('停止')}),/停止/)
  assert.equal(content,'开头');assert.equal(cancelled,true)
})

test('旧会话、同一提问的多次生成和未完成回复可构造正确的后续上下文',()=>{
  const messages:Message[]=[
    {role:'user',content:'旧问题'},{role:'assistant',content:'旧回复'},
    {role:'user',content:'新问题'},{role:'assistant',content:'片段',status:'stopped'},
    {role:'assistant',content:'初次回复',status:'complete'},{role:'assistant',content:'第二次回复',status:'complete'},
    {role:'assistant',content:'断线片段',status:'failed'}
  ]
  const index=lastQuestion(messages)
  assert.equal(index,2)
  assert.deepEqual(contextFor(messages.slice(0,index+1)),messages.slice(0,3))
  assert.deepEqual(contextFor(messages).map(m=>m.content),['旧问题','旧回复','新问题','第二次回复'])
  assert.ok(contextFor(messages).every(m=>Object.keys(m).length===2))
})
