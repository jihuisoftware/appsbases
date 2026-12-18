import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {act,createElement} from 'react'
import {JSDOM} from 'jsdom'
import {createServer} from 'vite'
import {database} from '../server/db.ts'
import {api} from '../server/api.ts'
import {Failure,session} from '../server/auth.ts'

test('团队看板保留并发修改，确认合并后可交接、筛选、查看历史及复制完整团队范围',async t=>{
  const db=await database()
  t.after(()=>db.close())
  const team=randomUUID(),alice=randomUUID(),bob=randomUUID()
  const [first,second]=await db.transaction(async sql=>{
    await sql.query("INSERT INTO teams(id,name) VALUES($1,'发布组')",[team])
    for(const [id,name] of [[alice,'小林'],[bob,'小周']]){
      await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash,can_edit) VALUES($1,$2,$3,$3,'fixture',true)",[id,team,name])
    }
    return ['appsbases_session='+await session(sql,alice),'appsbases_session='+await session(sql,bob)]
  })
  const call=async(cookie,method,path,body={},after=null)=>(await api(db,method,path,body,cookie,after)).data
  const task=await call(first,'POST','/tasks',{requestId:randomUUID(),title:'核对说明',assignee:alice,due:'2020-01-01'})
  await call(second,'POST','/tasks',{requestId:randomUUID(),title:'编写周报'})
  const dom=new JSDOM('<div id="root"></div>',{url:'https://appsbases.test/apps/operation-agent/?view=team',pretendToBeVisual:true})
  for(const key of ['window','document','location','localStorage','FormData','navigator']){
    Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
  }
  // jsdom has dialog elements but no native top layer.
  const dialog=window.HTMLDialogElement.prototype
  dialog.showModal=function(){this.open=true}
  dialog.close=function(){this.open=false}
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  const {TeamBoard}=await vite.ssrLoadModule('/apps/operation-agent/TeamBoard.tsx')
  const {createRoot}=await import('react-dom/client')
  const root=createRoot(document.querySelector('#root'))
  t.after(async()=>{await act(()=>root.unmount());dom.window.close();await vite.close()})
  const requests=[]
  let loseReply=false
  t.mock.method(globalThis,'fetch',(path,options)=>{
    assert.ok(path.startsWith('/api/operations/'))
    const url=new URL(path,location.origin)
    const request=call(first,options.method,url.pathname.slice('/api/operations'.length),JSON.parse(options.body??'{}'),url.searchParams.get('after'))
      .then(data=>{
        if(loseReply && options.method==='PATCH'){loseReply=false;throw Error('响应丢失')}
        return Response.json(data)
      },error=>{
        if(!(error instanceof Failure))throw error
        return Response.json({error:error.message,latest:error.latest},{status:error.status})
      })
    requests.push(request)
    return request
  })
  async function interact(action){
    await act(async()=>{action()})
    while(requests.length)await act(async()=>{await Promise.allSettled(requests.splice(0))})
  }
  const get=selector=>document.querySelector(selector)
  const button=text=>[...document.querySelectorAll('button')].find(el=>el.textContent===text)
  const click=text=>interact(()=>{assert.ok(button(text),text);button(text).click()})
  const change=(el,value)=>interact(()=>{
    const setter=Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set
    setter.call(el,value)
    el.dispatchEvent(new window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))
  })
  await interact(()=>root.render(createElement(TeamBoard)))
  assert.match(get('.late').textContent,/逾期/)
  await click('核对说明')
  assert.equal(document.activeElement,get('dialog input'))
  await change(get('dialog input'),'我的修改')
  await change(get('dialog select'),bob)
  await call(second,'PATCH','/tasks/'+task.id,{title:'同事修改',due:'2031-04-03',version:1,requestId:randomUUID()})
  await click('保存更改')
  assert.match(get('.task-conflict').textContent,/我的修改/)
  assert.match(get('.task-conflict').textContent,/同事修改/)
  assert.ok(button('合并到编辑框').disabled)
  await change(get('.task-conflict select'),'mine')
  await click('合并到编辑框')
  assert.equal(get('dialog input').value,'我的修改')
  assert.equal(get('dialog input[type=date]').value,'2031-04-03')
  assert.equal(get('dialog select').value,bob)
  loseReply=true
  await click('保存更改')
  assert.match(get('dialog [role=alert]').textContent,/响应丢失/)
  await click('保存更改')
  assert.equal(get('dialog'),null)
  assert.equal(document.activeElement,button('我的修改'))
  assert.equal((await call(first,'GET','/tasks/'+task.id+'/history')).length,3)
  await change(get('input[type=search]'),'小周')
  assert.equal(document.querySelectorAll('.team-board .task').length,1)
  await click('查看历史')
  assert.match(get('.task-history').textContent,/同事修改 → 我的修改/)
  assert.match(get('.task-history').textContent,/小林 .* → 小周/)
  await click('关闭历史')
  await click('生成团队简报')
  assert.match(get('.report pre').textContent,/编写周报/)
  await interact(()=>document.dispatchEvent(new window.Event('visibilitychange')))
  assert.ok(get('.report pre'))
  await click('复制未完成项')
  assert.match(get('.report textarea').value,/未完成任务 2 项/)
  await change(get('.task select'),'已完成')
  assert.match(get('.lane-2').textContent,/我的修改/)
  await click('清除筛选')
  assert.equal(document.querySelectorAll('.team-board .task').length,2)
  await click('我的修改')
  await change(get('dialog input'),'保留未提交的输入')
  await call(second,'PATCH','/tasks/'+task.id,{version:4,title:'后台更新',requestId:randomUUID()})
  await interact(()=>window.dispatchEvent(new window.Event('online')))
  assert.match(get('.task-conflict').textContent,/后台更新/)
  assert.equal(get('dialog input').value,'保留未提交的输入')
  await click('取消')
  assert.equal(document.activeElement,button('后台更新'))
  await db.transaction(sql=>sql.query('UPDATE accounts SET can_edit=false WHERE id=$1',[alice]))
  await interact(()=>document.dispatchEvent(new window.Event('visibilitychange')))
  assert.equal(get('.task select'),null)
  assert.equal(button('新建团队任务'),undefined)
  assert.match(get('.lane-2').textContent,/后台更新/)
})
