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
  api=spawn(process.execPath,['--experimental-strip-types','--import','./scripts/test-model.mjs','server/start.ts','--bootstrap'],{
    env:{...env,APPSBASES_OLLAMA_MODELS:'demo,second',NODE_ENV:'test',DATABASE_URL:'',APPSBASES_STATE:state,APPSBASES_API_PORT:String(port),APPSBASES_ORIGINS:origin},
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

test('工作台、项目评论通知、资料和附件、AI 拆解与任务回写',{timeout:90000},async t=>{
  const {page,invite,origin,errors}=await fixture(t)
  const a=await page(),b=await page(true)
  if(process.env.CHECK_LAYOUT){
    await a.goto('/')
    await a.screenshot({path:join(process.env.CHECK_LAYOUT,'portal.png')})
  }
  await register(a,'负责人',invite)
  const issued=await a.request.post(origin+ops+'invitations',{headers:{Origin:origin},data:{canEdit:true}})
  await register(b,'小王',(await issued.json()).invite)
  await a.reload()
  await a.locator('.project-manager summary').click()
  await a.getByLabel('项目名称').fill('春季上线')
  await button(a,'新建项目').click()
  await button(a,'归档项目').waitFor()
  await button(a,'新建团队任务').click()
  await a.getByLabel('任务名称').fill('筹备新品')
  await a.locator('[name=assignee]').selectOption({label:'小王'})
  await a.locator('[name=project]').selectOption({label:'春季上线'})
  await a.locator('[name=priority]').selectOption('紧急')
  await button(a,'保存团队任务').click()
  await button(a,'评论 0').click()
  await a.getByLabel('评论内容').fill('需要复核')
  await button(a,'发表评论').click()
  await a.getByText('需要复核').waitFor()
  await button(a,'生成周报').click()
  await a.locator('.brief-tools pre').waitFor()
  assert.match(await a.locator('.brief-tools pre').innerText(),/筹备新品/)
  await button(a,'自动报告与归档').click()
  await button(a,'开启自动报告').click()
  await button(a,'暂停自动报告').click()
  await button(a,'开启自动报告').waitFor()
  if(process.env.CHECK_LAYOUT)await a.screenshot({path:join(process.env.CHECK_LAYOUT,'board.png')})
  await b.goto('/?view=desk')
  await b.getByText('消息中心 · 2 未读').waitFor()
  await button(b,'本页已读').tap()
  await b.getByText('消息中心 · 0 未读').waitFor()
  await button(b,'收藏智能体').tap()
  await b.getByText(/1 个收藏/).waitFor()
  await button(b,'个人资料').tap()
  await b.locator('[name=bio]').fill('春季活动')
  await button(b,'保存资料').tap()
  await b.getByText('春季活动',{exact:true}).waitFor()
  await fits(b)
  if(process.env.CHECK_LAYOUT)await b.screenshot({path:join(process.env.CHECK_LAYOUT,'desk.png'),fullPage:true})
  await b.locator('a.desk-line').first().tap()
  await b.getByText('紧急',{exact:true}).filter({visible:true}).first().waitFor()
  await b.getByRole('link',{name:/AI 拆解/}).tap()
  await b.getByText(/附件 · 任务/).waitFor()
  await b.getByLabel('生成模型').selectOption('ollama:second')
  await button(b,'设为默认模型').click()
  await button(b,'设为默认模型').waitFor({state:'detached'})
  await b.locator('summary').filter({hasText:'我的智能体与知识库'}).click()
  await button(b,'新建智能体').click()
  await b.locator('.studio form input').fill('运营助理')
  await b.getByLabel('系统指令').fill('按步骤整理')
  await button(b,'保存到我的账号').click()
  await b.locator('.studio select').first().selectOption({label:'运营助理'})
  await button(b,'添加资料').click()
  await b.getByLabel('导入资料').setInputFiles({name:'计划.md',mimeType:'text/markdown',buffer:Buffer.from('样例知识')})
  await button(b,'保存到我的账号').click()
  await b.getByLabel('计划.md').check()
  await fits(b)
  if(process.env.CHECK_LAYOUT)await b.screenshot({path:join(process.env.CHECK_LAYOUT,'agent.png'),fullPage:true})
  await button(b,'发送至服务器模型').click()
  await b.locator('.reply-body table').waitFor()
  await b.getByText('从回复创建团队任务').click()
  await button(b,'提取列表并预览').click()
  await b.getByLabel('选择 准备发布清单').check()
  await b.getByLabel('目标项目').selectOption({label:'春季上线'})
  await button(b,'确认创建选中任务').click()
  await b.getByText('已创建',{exact:true}).waitFor()
  await button(a,'刷新看板').click()
  await button(a,'准备发布清单').waitFor()
  assert.equal(await button(a,'核对上线日期').count(),0)
  const upload=b.getByLabel('对话附件')
  const {zipSync,strToU8}=await import('fflate')
  for(const [name,xml] of [['memo.docx',{'word/document.xml':'<doc><p><t>简报</t></p></doc>'}],
    ['table.xlsx',{'xl/worksheets/sheet1.xml':'<sheet><row><c r="A1"><v>15</v></c></row></sheet>'}]]){
    const buffer=Buffer.from(zipSync(Object.fromEntries(Object.entries(xml).map(([k,v])=>[k,strToU8(v)]))))
    await upload.setInputFiles({name,mimeType:'application/octet-stream',buffer})
    await b.locator('.source-preview summary').filter({hasText:name}).waitFor()
    await button(b,'移除附件').click()
  }
  await a.setContent('<p>PDF sample text</p>')
  const pdf=await a.pdf()
  await upload.setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:pdf})
  await b.locator('.source-preview summary').filter({hasText:'test.pdf'}).click()
  assert.match(await b.locator('.source-preview pre').innerText(),/PDF sample text/)
  assert.deepEqual(errors,[])
})

test('个人站点审核、照护共管及网页视频转码',{timeout:120000},async t=>{
  const {origin,page,invite,errors}=await fixture(t)
  const a=await page(),b=await page(true)
  a.on('dialog',dialog=>dialog.accept())
  const send=async(path,data,method='POST')=>{
    const response=await a.request.fetch(origin+path,{method,data,headers:{Origin:origin}})
    assert.equal(response.status(),200,path)
    return response.json()
  }
  await register(a,'站点作者',invite)
  await register(b,'照护成员',(await send(ops+'invitations',{canEdit:false})).invite)
  const {user}=await send(ops+'board',undefined,'GET')
  await send(ops+'members/'+user.id+'/editorial',{role:'publisher'},'PATCH')
  await a.goto('/apps/homepage/?view=studio')
  await a.getByLabel(/个人地址/).fill('tester')
  await button(a,'添加文章').click()
  await a.getByLabel('文章标题').fill('第一篇笔记')
  await a.getByLabel('Markdown 正文').fill('正文包含**重点**')
  await button(a,'保存站点草稿').click()
  await button(a,'审核 @tester').waitFor()
  assert.equal((await b.goto('/works/@tester')).status(),404)
  await button(a,'审核 @tester').click()
  await button(a,'发布站点').click()
  await a.getByText('打开公开地址 ↗').waitFor()
  assert.equal((await b.goto('/works/@tester')).status(),200)
  await b.getByText('浏览完整主页和相册 ↗').click()
  await b.locator('.site-content strong').filter({hasText:'重点'}).waitFor()
  if(process.env.CHECK_LAYOUT)await b.screenshot({path:join(process.env.CHECK_LAYOUT,'personal.png'),fullPage:true})
  await b.getByLabel('给主页留言').fill('你好，作者')
  await button(b,'提交留言').tap()
  await b.getByText(/已提交，主页主人审核/).waitFor()
  await fits(b)
  await a.reload()
  await button(a,'通过留言').click()
  await button(a,'隐藏留言').waitFor()
  await b.reload()
  await b.getByText(/你好，作者/).waitFor()
  const pet=await send('/api/pets/',{ownerId:user.id,id:randomUUID(),name:'阿团',species:'猫'})
  await a.goto('/apps/pet-street/?view=care&pet='+pet.id)
  await a.getByLabel('体重（千克）').fill('4.21')
  await button(a,'保存照护记录').click()
  await a.getByText('4.21 kg',{exact:true}).waitFor()
  await a.getByText('最低 4.21 kg · 最高 4.21 kg').waitFor()
  await a.getByLabel('记录类型').selectOption('消费')
  await a.getByLabel('金额（元）').fill('19.90')
  await button(a,'保存照护记录').click()
  await a.getByText('¥ 19.90',{exact:true}).waitFor()
  await a.getByText('基本资料与家庭共管').click()
  await button(a,'加入共同照护').click()
  await button(a,'撤销授权').waitFor()
  await b.goto('/apps/pet-street/?view=care')
  await b.getByLabel('记录类型').selectOption('提醒')
  await b.getByLabel('照护说明').fill('准备猫粮')
  await button(b,'保存照护记录').tap()
  await button(b,'完成提醒').waitFor()
  if(process.env.CHECK_LAYOUT)await b.screenshot({path:join(process.env.CHECK_LAYOUT,'care.png'),fullPage:true})
  await fits(b)
  await b.goto('/?view=desk')
  await b.getByText('阿团 · 照护提醒').waitFor()
  await a.locator('summary').filter({hasText:'公开宠物主页'}).click()
  await button(a,'确认公开主页').click()
  await a.getByText('进入主页并发动态').click()
  await a.getByLabel('新动态').fill('阳光很好')
  await button(a,'发表公开动态').click()
  await a.getByText('阳光很好').waitFor()
  await b.goto('/apps/pet-street/?view=square')
  await button(b,'关注').tap()
  await button(b,'取消关注').waitFor()
  await button(b,'喜欢 0').tap()
  await button(b,'喜欢 1').waitFor()
  assert.doesNotMatch(await b.locator('body').innerText(),/准备猫粮|4\.21/)
  await a.goto('/apps/orange-streaming/?view=library')
  await a.getByText('上传视频与字幕').click()
  await a.locator('input[name=video]').setInputFiles('public/media/wave.mp4')
  await a.locator('input[name=caption]').setInputFiles({name:'test.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n测试字幕\n')})
  await a.getByLabel('素材名称').fill('波形演示')
  await a.getByLabel('来源及授权说明').fill('自制样片')
  await button(a,'上传并转码').click()
  await button(a,'保存待上架片目').or(a.getByRole('alert')).first().waitFor({timeout:45000})
  assert.deepEqual(await a.getByRole('alert').allTextContents(),[])
  await a.locator('[name=category]').fill('内部演示')
  await button(a,'保存待上架片目').click()
  await a.getByText('管理字幕').click()
  const updated=a.waitForResponse(r=>r.url().endsWith('/subtitles'))
  await a.getByLabel('上传或替换 WebVTT').setInputFiles({name:'update.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n更正字幕\n')})
  assert.equal((await updated).status(),200)
  await a.getByText(/待上架 · v2/).waitFor()
  await button(a,'上架').click()
  await button(a,'下架').waitFor()
  await b.goto('/apps/orange-streaming/?view=library')
  await b.getByLabel('新列表名称').fill('我的样片')
  await button(b,'创建列表').tap()
  await button(b,'加入「我的样片」').tap()
  await button(b,'移出「我的样片」').waitFor()
  await button(b,'收藏片目').tap()
  await button(b,'取消收藏').waitFor()
  await button(b,'开始播放').tap()
  await b.getByLabel('清晰度').selectOption('low.m3u8')
  await b.waitForFunction(()=>document.querySelector('video')?.duration>0)
  if(process.env.CHECK_LAYOUT)await b.screenshot({path:join(process.env.CHECK_LAYOUT,'screen.png'),fullPage:true})
  await fits(b)
  const saved=b.waitForResponse(r=>r.url().endsWith('/progress') && r.status()===200)
  await b.locator('video').evaluate(v=>{v.pause();v.currentTime=3})
  await saved
  await button(b,'刷新片库').tap()
  await b.getByRole('button',{name:/从 .* 继续/}).waitFor()
  await button(a,'下架').click()
  await button(a,'上架').waitFor()
  await button(b,'刷新片库').tap()
  await b.getByText('暂无匹配的片目。').waitFor()
  assert.deepEqual(errors,[])
})
