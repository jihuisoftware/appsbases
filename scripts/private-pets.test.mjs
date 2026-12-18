import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {act,createElement} from 'react'
import {JSDOM} from 'jsdom'
import {createServer} from 'vite'
import {database} from '../server/db.ts'
import {pets} from '../server/pets.ts'
import {session,Failure} from '../server/auth.ts'

test('私人档案更正保留同名宠物归属、原始时刻与其他设备修改，照片可以撤销移除',{timeout:20000},async t=>{
  const db=await database()
  t.after(()=>db.close())
  const team=randomUUID(),ownerId=randomUUID()
  const [first,second]=await db.transaction(async sql=>{
    await sql.query("INSERT INTO teams(id,name) VALUES($1,'家庭')",[team])
    await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash) VALUES($1,$2,'fixture','主人','fixture')",[ownerId,team])
    return ['appsbases_session='+await session(sql,ownerId),'appsbases_session='+await session(sql,ownerId)]
  })
  const pet=randomUUID(),other=randomUUID(),id=randomUUID()
  const entries='/'+pet+'/entries'
  const item=entries+'/'+id
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAioAAAAASUVORK5CYII='
  for(const key of [pet,other])await pets(db,'POST','/',{ownerId,id:key,name:'团子',species:'猫'},first)
  const original={id,ownerId,activity:'喂食',time:'2026-04-01T01:02:31.456Z',zone:'America/New_York',note:'早餐'}
  await pets(db,'POST',entries,original,first)
  await pets(db,'PUT',item+'/photo',{ownerId,photo:png},first)
  await pets(db,'PATCH','/'+pet,{ownerId,name:'团子',species:'猫',version:1,avatar:png},first)
  const dom=new JSDOM('<div id="root"></div>',{url:'https://appsbases.test/apps/pet-street/?view=private',pretendToBeVisual:true})
  for(const key of ['window','document','localStorage','location','FormData','FileReader']){
    Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  window.HTMLDialogElement.prototype.close=function(){this.open=false}
  const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  const {PrivatePets}=await vite.ssrLoadModule('/apps/pet-street/PrivatePets.tsx')
  const {createRoot}=await import('react-dom/client')
  const root=createRoot(document.querySelector('#root'))
  t.after(async()=>{await act(()=>root.unmount());dom.window.close();await vite.close()})
  const pending=[]
  let lost=false,signedOut=false
  t.mock.method(globalThis,'fetch',(path,options)=>{
    const url=new URL(path,location.origin)
    assert.ok(url.pathname.startsWith('/api/pets/'))
    const body=options.method==='GET'?Object.fromEntries(url.searchParams):JSON.parse(options.body)
    const result=pets(db,options.method,url.pathname.slice('/api/pets'.length),body,signedOut?'':first)
      .then(response=>{
        if(lost && options.method==='PATCH'){lost=false;throw Error('回执丢失')}
        return Response.json(response.data)
      },error=>{
        if(!(error instanceof Failure))throw error
        return Response.json({error:error.message,latest:error.latest},{status:error.status})
      })
    pending.push(result)
    return result
  })
  async function interact(action){
    await act(async()=>{action()})
    while(pending.length)await act(async()=>{await Promise.allSettled(pending.splice(0))})
  }
  const get=selector=>document.querySelector(selector)
  const button=text=>[...document.querySelectorAll('button')].find(el=>el.textContent===text)
  const click=text=>interact(()=>{assert.ok(button(text),text);button(text).click()})
  const change=(el,value)=>interact(()=>{
    Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set.call(el,value)
    el.dispatchEvent(new window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))
  })
  await interact(()=>root.render(createElement(PrivatePets)))
  const choice=key=>[...document.querySelectorAll('.pet-choice')].find(el=>el.textContent.includes(key.slice(-8)))
  await interact(()=>choice(pet).click())
  assert.equal(get('.pet-avatar').getAttribute('src'),'/api/pets/'+pet+'/avatar?version=2')
  await click('编辑档案')
  await change(get('dialog input'),'小团子')
  await click('保存档案')
  assert.match(choice(pet).textContent,/小团子/)
  assert.doesNotMatch(choice(other).textContent,/小团子/)
  await change(get('form.editor textarea'),'尚未提交的新记录')
  await click('更正日常')
  await change(get('dialog textarea'),'早餐已补记')
  await click('移除照片')
  assert.equal(get('dialog img'),null)
  await click('撤销照片改动')
  assert.ok(get('dialog img'))
  await pets(db,'PATCH',item,{...original,version:2,activity:'玩耍'},second)
  await click('保存更正')
  assert.match(get('.pet-conflict').textContent,/玩耍/)
  assert.equal(get('dialog textarea').value,'早餐已补记')
  await click('保留我的改动并合并其余字段')
  assert.equal(get('dialog select').value,'玩耍')
  lost=true
  await click('保存更正')
  assert.match(get('dialog [role=alert]').textContent,/回执丢失/)
  await click('保存更正')
  assert.equal(get('dialog'),null)
  assert.equal(get('form.editor textarea').value,'尚未提交的新记录')
  assert.match(get('.pet-log').textContent,/早餐已补记/)
  assert.equal(get('.pet-log time').dateTime,original.time)
  assert.equal(get('.pet-log img').getAttribute('src'),'/api/pets'+item+'/photo?version=4')
  await click('更正日常')
  await click('移除照片')
  await click('保存更正')
  assert.equal(get('.pet-log img'),null)
  const saved=(await pets(db,'GET',entries,{},second)).data.entries[0]
  assert.equal(saved.zone,original.zone)
  assert.equal(saved.version,5)
  assert.equal(saved.has_photo,false)
  let upload
  globalThis.XMLHttpRequest=class {
    upload={}
    open(method,path){this.method=method;this.path=path}
    setRequestHeader(){}
    getResponseHeader(){return 'application/json'}
    send(payload){this.body=JSON.parse(payload);upload=this}
  }
  await click('更正日常')
  const fileInput=get('dialog input[type=file]')
  const picture=new window.File([Buffer.from(png.split(',')[1],'base64')],'日常.png',{type:'image/png'})
  Object.defineProperty(fileInput,'files',{value:[picture]})
  const read=new Promise(resolve=>{
    const reader=window.FileReader.prototype
    const original=reader.readAsDataURL
    t.mock.method(reader,'readAsDataURL',function(file){
      this.addEventListener('loadend',resolve,{once:true})
      original.call(this,file)
    })
  })
  await act(async()=>{fileInput.dispatchEvent(new window.Event('change',{bubbles:true}));await read})
  await click('保存更正')
  assert.equal(upload.body.photo,png)
  await act(()=>upload.upload.onprogress({lengthComputable:true,total:100,loaded:52}))
  assert.equal(get('dialog progress').value,52)
  await act(async()=>upload.ontimeout())
  assert.match(get('dialog [role=alert]').textContent,/图片传输中断/)
  assert.ok(get('dialog img'))
  await click('保存更正')
  const result=await pets(db,upload.method,upload.path.slice('/api/pets'.length),upload.body,first)
  upload.status=200;upload.response=result.data
  await interact(()=>upload.onload())
  assert.ok(get('.pet-log img'))
  signedOut=true
  await interact(()=>document.dispatchEvent(new window.Event('visibilitychange')))
  assert.ok(!get('.pet-log'),'登录失效后应清空私人时间线')
  assert.doesNotMatch(document.body.textContent,/早餐已补记|小团子/)
  assert.equal(localStorage.length,0)
})
