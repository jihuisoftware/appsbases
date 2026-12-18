import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer as viteDev,preview} from 'vite'
import {chromium} from 'playwright-core'

async function fixture(t){
  const state=await mkdtemp(join(tmpdir(),'appsbases-browser-'))
  let web,api,browser,rollback
  t.after(async()=>{
    try{await browser?.close()}finally{
      try{await rollback?.close();await web?.close()}finally{
        if(api && api.exitCode===null && api.signalCode===null){
          const done=once(api,'close')
          api.kill()
          const timer=setTimeout(()=>api.kill('SIGKILL'),5000)
          try{await done}finally{clearTimeout(timer)}
        }
        await rm(state,{recursive:true,force:true})
      }
    }
  })
  const host='127.0.0.1'
  const socket=createServer().listen(0,host)
  await once(socket,'listening')
  const port=socket.address().port
  const target='http://'+host+':'+port
  try{
    web=await preview({configFile:false,envDir:false,build:{outDir:'dist'},
      preview:{host,port:0,proxy:{'/api':target,'/works/':target}}})
  }finally{socket.close()}
  const origin='http://'+host+':'+web.httpServer.address().port
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('APPSBASES_')))
  api=spawn(process.execPath,['--experimental-strip-types','server/start.ts','--bootstrap'],{
    env:{...env,NODE_ENV:'test',DATABASE_URL:'',APPSBASES_STATE:state,APPSBASES_API_PORT:String(port),APPSBASES_ORIGINS:origin},
    stdio:['ignore','pipe','inherit']
  })
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('API 启动超时')),20000)
    api.once('error',reject)
    api.once('exit',code=>{clearTimeout(timer);reject(Error('API 退出 '+code))})
    api.stdout.on('data',chunk=>{
      if(chunk.toString().includes('APPSBASES API '+target)){clearTimeout(timer);resolve()}
    })
  })
  // Exercise the normal Vite dev configuration, including server/proxy.mjs.
  process.env.APPSBASES_API_PORT=String(port)
  const dev=await viteDev({server:{host,port:0,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
  try{
    await dev.listen()
    const url='http://'+host+':'+dev.httpServer.address().port
    assert.match(await (await fetch(url+'/')).text(),/生成示例简报/)
    assert.deepEqual(await (await fetch(url+'/api/health/ready')).json(),{ok:true})
    assert.deepEqual(await (await fetch(url+'/api/publications/')).json(),[])
  }finally{await dev.close()}
  browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
  const errors=[]
  async function page(mobile=false){
    const page=await browser.newPage({baseURL:origin,...(mobile?{viewport:{width:375,height:812},isMobile:true,hasTouch:true}:{})})
    page.setDefaultTimeout(7000)
    page.on('pageerror',error=>errors.push(error.message))
    return page
  }
  async function switchClient(client){
    rollback=await preview({configFile:false,envDir:false,build:{outDir:process.env.ROLLBACK_DIST},
      preview:{host,port:0}})
    const previous='http://'+host+':'+rollback.httpServer.address().port
    await client.route(origin+'/**',async route=>{
      const {pathname}=new URL(route.request().url())
      if(pathname.startsWith('/api/'))return route.continue()
      const response=await client.request.get(previous+pathname)
      assert.equal(response.status(),200)
      await route.fulfill({response})
    })
    await client.reload()
  }
  return {origin,page,errors,switchClient,invite:(await readFile(join(state,'initial-invite.txt'),'utf8')).trim()}
}
const button=(page,name)=>page.getByRole('button',{name,exact:true})
const team='/apps/operation-agent/?view=team'
const ops='/api/operations/'
async function register(page,login,invite){
  await page.goto(team)
  await button(page,'使用邀请码').click()
  const password=randomUUID()
  for(const [name,value] of Object.entries({name:login,login,invite,password})){
    await page.locator('input[name="'+name+'"]').fill(value)
  }
  await button(page,'加入团队').click()
  await button(page,'刷新看板').waitFor()
  return password
}
async function fits(page){
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,page.url())
}

test('Chrome 官网示例、跨设备交接、账号管理与匿名撤回',{timeout:90000},async t=>{
  const {origin,page,invite,errors,switchClient}=await fixture(t)
  const admin=await page(),member=await page(true),visitor=await page(true)
  const send=async(path,data,method='POST')=>{
    const response=await admin.request.fetch(origin+path,{method,data,headers:{Origin:origin}})
    assert.equal(response.status(),200,path)
    return response.json()
  }
  await visitor.goto('/')
  await button(visitor,'完成核对任务').tap()
  await button(visitor,'生成示例简报').tap()
  assert.match(await visitor.locator('#sample-report').innerText(),/已完成 1/)
  await fits(visitor)
  await button(visitor,'重置').tap()
  assert.equal(await visitor.getByLabel('核对发布说明的状态').inputValue(),'进行中')
  const adminPassword=await register(admin,'管理员',invite)
  await register(member,'小林',(await send(ops+'invitations',{canEdit:true})).invite)
  await admin.reload()
  await button(admin,'新建团队任务').click()
  await admin.getByLabel('任务名称').fill('核对周报')
  await admin.locator('select[name=assignee]').selectOption({label:'小林'})
  // Lose the first acknowledgement after commit. Repeating the form must be safe.
  await admin.route('**/api/operations/tasks',async route=>{
    const response=await route.fetch()
    assert.equal(response.status(),200)
    await route.abort()
  },{times:1})
  await button(admin,'保存团队任务').click()
  await admin.getByRole('alert').waitFor()
  await button(admin,'保存团队任务').click()
  await button(admin,'核对周报').waitFor()
  if(process.env.ROLLBACK_DIST)await switchClient(member)
  await button(member,'刷新看板').tap()
  await member.getByLabel('核对周报状态').selectOption('已完成')
  await member.getByText('已移至已完成').waitFor()
  await fits(member)
  await button(admin,'刷新看板').click()
  await button(admin,'查看历史').click()
  await admin.getByText(/版本 2 · 小林/).waitFor()
  await button(admin,'生成团队简报').press('Enter')
  await admin.locator('.report pre').waitFor()
  assert.match(await admin.locator('.report pre').innerText(),/已完成 1 项/)
  const board=await send(ops+'board',undefined,'GET')
  assert.equal(board.tasks.length,1)
  assert.equal(board.tasks[0].version,2)
  await admin.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}))
  await button(admin,'复制全部').click()
  assert.match(await admin.getByLabel('手动复制简报').inputValue(),/已完成 1 项/)
  await admin.getByText('团队成员与邀请',{exact:true}).click()
  admin.on('dialog',dialog=>dialog.accept())
  await button(admin,'停用成员').click()
  await button(admin,'恢复成员').waitFor()
  await button(member,'刷新看板').tap()
  await button(member,'登录').waitFor()
  await button(admin,'恢复成员').click()
  await button(admin,'停用成员').waitFor()
  await send(ops+'members/'+board.user.id+'/editorial',{role:'publisher'},'PATCH')
  const id=randomUUID(),pub='/api/publications/',share='/works/'+id,title='试点公开作品'
  const cover='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAioAAAAASUVORK5CYII='
  await send(pub+'drafts',{id,title,summary:'摘要',body:'作品正文',cover,cover_alt:'测试封面'})
  assert.equal((await visitor.goto(share)).status(),404)
  await send(pub+id+'/publish',{version:1,expectedPublished:null})
  assert.equal((await visitor.goto(share)).status(),200)
  await visitor.getByRole('heading',{name:title}).waitFor()
  const open=await Promise.all(['/products/homepage/','/apps/homepage/','/apps/homepage/?work='+id].map(async url=>{
    const tab=await page(true)
    await tab.goto(url)
    await tab.getByText(title,{exact:true}).waitFor()
    await fits(tab)
    return tab
  }))
  const image=origin+pub+id+'/cover/1'
  assert.equal((await visitor.request.get(image)).status(),200)
  const start=performance.now()
  await send(pub+id+'/withdraw',{expectedPublished:1})
  await visitor.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await visitor.getByRole('heading',{name:'作品已撤回或不存在'}).waitFor()
  assert.equal((await visitor.request.get(origin+share)).status(),404)
  assert.equal((await visitor.request.get(image)).status(),404)
  for(const tab of open){
    await tab.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
    await tab.getByText(title,{exact:true}).waitFor({state:'detached'})
  }
  console.log('复核撤回耗时（主动触发标签页可见事件）',Math.round(performance.now()-start),'ms')
  await send(pub+id+'/publish',{version:1,expectedPublished:null})
  assert.equal((await visitor.request.get(origin+share)).status(),200)
  await button(admin,'修改密码').click()
  await admin.locator('[name=currentPassword]').fill(adminPassword)
  const updated=randomUUID()
  for(const name of ['newPassword','repeat'])await admin.locator('[name='+name+']').fill(updated)
  await button(admin,'更新密码并退出').click()
  await button(admin,'登录').waitFor()
  await admin.getByLabel('登录名').fill('管理员')
  await admin.locator('[name=password]').fill(updated)
  await button(admin,'登录').click()
  await button(admin,'刷新看板').waitFor()
  assert.deepEqual(errors,[])
})
