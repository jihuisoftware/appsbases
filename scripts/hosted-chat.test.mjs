import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setImmediate as settle} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {createServer} from 'vite'
import {act,createElement} from 'react'

test('React 托管会话支持登录后打开收藏、翻阅重试记录、刷新及逐轮带入历史',async t=>{
  const id=randomUUID(),owner=randomUUID(),question=randomUUID()
  const dom=new JSDOM('<div id="root"></div>',{url:'https://appsbases.test/apps/orange-agent/?view=hosted&topic='+id})
  for(const key of ['window','document','location','history','localStorage','FormData']){
    Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  const {createRoot}=await import('react-dom/client')
  const {HostedChat}=await vite.ssrLoadModule('/apps/orange-agent/HostedChat.tsx')
  let root
  t.after(async()=>{if(root)await act(()=>root.unmount());await vite.close();dom.window.close()})
  const topic={id,title:'项目历史',updated_at:'2026-01-01T00:00:00Z',seed:[]}
  const runs=Array.from({length:14},(_,i)=>({
    id:i===0?question:randomUUID(),topic:id,ordinal:i+1,question_id:question,prompt:'原问题',
    answer:'回复 '+(i+1),model:'测试模型',status:'complete',revision:1,output_tokens:null
  }))
  const cursor='2026-01-01T00:00:00.123456Z|'+id
  const unavailable=randomUUID()
  let signedIn=false,submission
  const api='/api/agent/hosted/'
  function json(value,status=200){return Response.json(value,{status})}
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    if(path==='/api/operations/login'){signedIn=true;return json({})}
    if(!signedIn)return json({error:'请登录'},401)
    if(path===api || path===api+'?after='+encodeURIComponent(cursor)){
      const first=path===api
      return json({user:{id:owner,login:'试点成员'},model:'测试模型',limit:20,used:1,resetAt:'2026-01-02T00:00:00Z',
        topics:first?[topic]:[{...topic,id:randomUUID(),title:'早期主题'}],next:first?cursor:null})
    }
    if(path===api+'topics/'+id)return json({topic,runs:runs.slice(2),before:3})
    if(path===api+'topics/'+id+'?before=3')return json({topic,runs:runs.slice(0,2),before:null})
    if(path===api+'topics/'+unavailable)return json({error:'主题不存在'},404)
    if(options.method==='POST' && path.endsWith('/runs')){
      submission=JSON.parse(options.body)
      return json({...runs[0],id:submission.requestId,question_id:submission.requestId,topic:path.split('/').at(-2),prompt:submission.prompt})
    }
    throw Error('意外的请求 '+path)
  })
  async function interact(action){await act(async()=>{action();await settle()})}
  async function mount(){
    root=createRoot(document.getElementById('root'))
    await interact(()=>root.render(createElement(HostedChat)))
  }
  const button=text=>{
    const found=Array.from(document.querySelectorAll('button')).find(el=>el.textContent===text)
    assert.ok(found,text)
    return found
  }
  const click=text=>interact(()=>button(text).click())
  await mount()
  assert.match(document.body.textContent,/登录托管对话/)
  document.querySelector('[name=login]').value='试点成员'
  document.querySelector('[name=password]').value='fixture'
  await interact(()=>document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})))
  assert.equal(document.querySelector('.conversation h3').textContent,topic.title)
  assert.equal(document.querySelectorAll('.message.assistant').length,12)
  assert.equal(document.querySelector('.message.user p').textContent,'原问题')
  await click('加载更早的回复')
  assert.deepEqual([...document.querySelectorAll('.reply-body p')].map(el=>el.textContent),runs.map(r=>r.answer))
  assert.equal(document.querySelectorAll('.message.user').length,1)
  await click('切换主题')
  assert.equal(button('收起主题列表').getAttribute('aria-expanded'),'true')
  await click('下一页')
  assert.match(document.querySelector('#hosted-topics').textContent,/早期主题/)
  assert.equal(document.querySelector('.conversation h3').textContent,topic.title)
  await click('上一页')
  assert.equal(document.querySelector('#hosted-topics a').href,location.href)
  await interact(()=>document.querySelector('#hosted-topics a').click())
  assert.equal(document.activeElement,document.querySelector('.conversation h3'))
  assert.equal(button('切换主题').getAttribute('aria-expanded'),'false')
  await act(()=>root.unmount())
  await mount()
  assert.equal(document.querySelector('.conversation h3').textContent,topic.title)
  assert.equal(document.querySelectorAll('.message.assistant').length,12)
  localStorage.setItem('appsbases.v1.agent.topics',JSON.stringify([{id:'example',title:'本机样例',messages:[
    {role:'user',content:'问题一'},{role:'assistant',content:'答案一'},
    {role:'user',content:'问题二'},{role:'assistant',content:'答案二'}
  ]}]))
  await click('新主题')
  assert.equal(new URL(location.href).searchParams.get('topic'),null)
  const select=document.querySelector('select')
  await interact(()=>{select.value='example';select.dispatchEvent(new window.Event('change',{bubbles:true}))})
  const checks=document.querySelectorAll('input[type=checkbox]')
  assert.deepEqual([...checks].map(el=>el.checked),[false,false])
  const preview=checks[1].closest('details')
  await interact(()=>preview.querySelector('summary').click())
  assert.ok(preview.open)
  assert.match(preview.textContent,/答案二/)
  await interact(()=>checks[1].click())
  const draft=document.querySelector('textarea')
  await interact(()=>{
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(draft,'继续')
    draft.dispatchEvent(new window.Event('input',{bubbles:true}))
  })
  await click('发送至服务器模型')
  assert.deepEqual(submission.seed,[{prompt:'问题二',answer:'答案二'}])
  assert.equal(submission.prompt,'继续')
  assert.match(document.querySelector('.conversation details').textContent,/带入的本机问答（1 轮）/)
  await act(()=>root.unmount())
  history.replaceState(null,'','?view=hosted&topic='+unavailable)
  await mount()
  assert.equal(document.querySelector('[role=alert]').textContent,'主题不存在')
  assert.equal(document.querySelectorAll('.message').length,0)
  assert.equal(new URL(location.href).searchParams.get('topic'),null)
})
