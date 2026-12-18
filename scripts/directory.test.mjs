import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {act,createElement} from 'react'
import {JSDOM} from 'jsdom'
import {createServer} from 'vite'

test('首页通过本地示例展示五个项目，产品页先介绍用途，展开后可体验示例和读取公开作品',async t=>{
  const vite=await createServer({server:{middlewareMode:true,hmr:false,watch:null,ws:false},optimizeDeps:{noDiscovery:true}})
  t.after(()=>vite.close())
  const {projects}=await vite.ssrLoadModule('/shared/projects.ts')
  const {Directory}=await vite.ssrLoadModule('/shared/Directory.tsx')
  const {ProductPage}=await vite.ssrLoadModule('/shared/ProductPage.tsx')
  const routes=['',...projects.map(p=>p.slug)]
  const publicWork={id:'one',title:'公开作品一',summary:'作品摘要'}
  let published=[publicWork],unavailable=false
  let reads=0
  const submissions=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    if(path==='/api/feedback/'){
      if(options.method==='POST'){
        submissions.push(JSON.parse(options.body))
        if(submissions.length===1)throw Error('模拟回执丢失')
        return Response.json({id:'receipt-1'})
      }
      return Response.json({channel:location.pathname.includes('pet-street')?'demo-channel':null})
    }
    assert.equal(path,'/api/publications/?limit=3')
    assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');reads++
    return Response.json(published,{status:unavailable?503:200})
  })
  for(const slug of routes){
    const prefix=slug?'products/'+slug+'/':''
    const file=prefix+'index.html'
    const html=await vite.transformIndexHtml('/'+file,await readFile(file,'utf8'))
    const dom=new JSDOM(html,{url:'https://example.test/deploy/'+prefix,pretendToBeVisual:true})
    for(const key of ['window','document','location','history','localStorage']){
      Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
    }
    globalThis.IS_REACT_ACT_ENVIRONMENT=true
    const project=projects.find(p=>p.slug===slug)
    const container=document.querySelector('#root'),heading=container.querySelector('h1')
    assert.equal(heading.textContent,project?.name??'为工作与生活，创造好用的软件。')
    assert.equal(document.querySelector('meta[property="og:title"]').content,document.title)
    assert.equal(document.querySelectorAll('meta[name=description]').length,1)
    assert.equal(container.querySelector('.site-tools,.workspace,.directory-demo,video'),null)
    assert.equal(container.querySelectorAll('header nav a').length,3)
    assert.equal(container.querySelector('.showcase-foot a').href,'https://example.test/deploy/?view=desk')
    assert.equal(container.querySelector('#contact a').href,'mailto:jihuisoftware@icloud.com')
    assert.ok(container.querySelector('.wecom'))
    const meta=JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)
    assert.equal(meta['@type'],project?'SoftwareApplication':'WebSite')
    assert.equal(meta.url,document.querySelector('link[rel=canonical]').href)
    assert.equal(meta.image,document.querySelector('meta[property="og:image"]').content)
    assert.match(meta.image,new RegExp('/share/'+(slug||'home')+'[.]png$'))
    if(project){
      assert.equal(container.querySelectorAll('.highlights article').length,3)
      if(slug==='orange-streaming'){
        assert.match(container.querySelector('.experience').href,/^mailto:jihuisoftware@icloud.com/)
        assert.match(container.textContent,/多平台推流/)
        assert.doesNotMatch(container.textContent,/片库|点播|播放器|播放视频/)
      }else{
        assert.equal(container.querySelector('.experience').href,'https://example.test/deploy/apps/'+slug+'/')
        assert.equal(container.querySelector('.sample').open,false)
      }
      assert.equal(container.querySelectorAll('.media-stage .shot img, .scenario img').length,2)
      assert.ok(container.querySelector('.shot img').src.includes('/deploy/showcase/'+slug+'-1.'))
      assert.ok(container.querySelector('footer').textContent.includes('台州集汇软件'))
    }else{
      assert.deepEqual([...container.querySelectorAll('#projects .product-link')].map(a=>a.pathname),projects.map(p=>'/deploy/products/'+p.slug+'/'))
      assert.equal(container.querySelectorAll('main button:not(#scenes button),main input,main select,main a[href*="/apps/"]').length,0)
      assert.equal(container.querySelectorAll('.cover img').length,5)
    }
    const {hydrateRoot}=await import('react-dom/client')
    const errors=[]
    let root
    try{
      await act(()=>{root=hydrateRoot(container,project?createElement(ProductPage,{project}):createElement(Directory),
        {onRecoverableError:error=>errors.push(error.message)})})
      assert.deepEqual(errors,[])
      assert.equal(document.querySelector('h1'),heading)
      const button=text=>[...container.querySelectorAll('button')].find(el=>el.textContent===text)
      if(!slug){
        assert.equal(container.querySelector('.sample'),null)
        assert.equal(reads,0)
        continue
      }
      if(slug==='orange-streaming'){
        assert.equal(container.querySelector('.sample,video'),null)
        continue
      }
      const preview=container.querySelector('.sample')
      assert.equal(preview.querySelector('button,video,.product-example'),null)
      await act(async()=>{preview.open=true;preview.dispatchEvent(new window.Event('toggle'))})
      await act(async()=>{await vite.ssrLoadModule('/shared/ProductExample.tsx')})
      if(slug==='operation-agent'){
        await act(()=>button('完成核对任务').click())
        assert.match(document.querySelector('[role=status]').textContent,/已完成 1 · 逾期 0/)
        assert.equal(document.activeElement,document.querySelector('select'))
        await act(()=>button('生成示例简报').click())
        const report=document.querySelector('#sample-report')
        assert.equal(report.hidden,false);assert.match(report.textContent,/逾期跟进\n暂无/)
        const select=document.querySelectorAll('select')[1]
        await act(()=>{select.value='已完成';select.dispatchEvent(new window.Event('change',{bubbles:true}))})
        assert.match(report.textContent,/已完成 2 项/)
        await act(()=>button('重置').click())
        assert.equal(report.hidden,true);assert.match(report.textContent,/逾期跟进\n• 核对发布说明/)
      }else if(slug==='orange-agent'){
        await act(()=>button('有哪些直播项目？').click())
        assert.match(document.querySelector('[role=status]').textContent,/ORANGE-STREAMING/)
      }else if(slug==='homepage'){
        assert.equal(document.querySelector('.product-example a').textContent,publicWork.title)
        published=[]
        await act(async()=>{window.dispatchEvent(new window.Event('pageshow'))})
        assert.equal(document.querySelector('.product-example a'),null)
        assert.match(document.querySelector('[role=status]').textContent,/暂无已发布作品/)
        unavailable=true
        await act(async()=>{document.dispatchEvent(new window.Event('visibilitychange'))})
        assert.ok(button('重新读取'))
        unavailable=false;published=[publicWork]
        await act(async()=>{button('重新读取').click()})
        assert.equal(document.querySelector('.product-example a').pathname,'/deploy/apps/homepage/')
      }else{
        assert.equal(container.querySelectorAll('.pet-sample dd').length,2)
        const form=container.querySelector('.feedback-form')
        assert.equal(form.querySelector('select').value,'pet-street')
        const area=form.querySelector('textarea')
        await act(()=>{
          Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(area,'测试反馈')
          area.dispatchEvent(new window.Event('input',{bubbles:true}))
        })
        await act(async()=>button('提交反馈').click())
        assert.match(form.querySelector('[role=alert]').textContent,/回执丢失/)
        assert.equal(area.value,'测试反馈')
        await act(async()=>button('提交反馈').click())
        assert.deepEqual(submissions[0],submissions[1])
        assert.equal(submissions[0].product,'pet-street')
        assert.equal(submissions[0].message,'测试反馈')
        assert.match(form.querySelector('[role=status]').textContent,/receipt-1/)
      }
      if(slug!=='pet-street')assert.equal(container.querySelector('.feedback-form'),null)
      assert.equal(localStorage.length,0)
    }finally{if(root)await act(()=>root.unmount());dom.window.close()}
  }
  assert.ok(reads>=4)
})

test('已打开的作品、封面、列表和简介在撤回后同步清除，旧请求迟到时不会重新显示',async t=>{
  const dom=new JSDOM('<title>个人主页</title><div id="root"></div>',{url:'https://example.test/apps/homepage/',pretendToBeVisual:true})
  for(const key of ['window','document','location','history','localStorage']){
    Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  const {Publications}=await vite.ssrLoadModule('/apps/homepage/Publications.tsx')
  const {PublicStory}=await vite.ssrLoadModule('/apps/homepage/PublishedWorks.tsx')
  const {createRoot}=await import('react-dom/client')
  const root=createRoot(document.querySelector('#root'))
  t.after(async()=>{await act(()=>root.unmount());dom.window.close();await vite.close()})
  const work={id:'sample',title:'公开标题',summary:'公开摘要',body:'公开内容',version:1,has_cover:true}
  let available=true,delay=false
  const pending=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    assert.equal(options.credentials,'omit')
    const response=path.endsWith('/profile')?Response.json(available?{name:'公开署名',bio:'个人介绍'}:null):
      path.endsWith('/')?Response.json(available?[work]:[]):Response.json(work,{status:available?200:404})
    if(delay)await new Promise(resolve=>pending.push(resolve))
    return response
  })
  await act(async()=>root.render(createElement('main',null,createElement(Publications,{localProfile:null}),createElement(PublicStory,{id:work.id}))))
  assert.match(document.title,/公开标题/)
  assert.match(document.body.textContent,/公开署名/)
  assert.equal(document.querySelectorAll('img').length,2)
  delay=true
  await act(async()=>window.dispatchEvent(new window.Event('pageshow')))
  assert.equal(pending.length,3)
  available=false;delay=false
  await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')))
  await act(async()=>pending.forEach(resolve=>resolve()))
  assert.equal(document.title,'个人主页')
  assert.equal(document.querySelectorAll('img').length,0)
  assert.match(document.body.textContent,/作品已撤回或不存在/)
  assert.doesNotMatch(document.body.textContent,/公开署名|公开标题|公开摘要|公开内容/)
})

test('维护团队管理员在反馈面板开启入口、处理问题并重新打开',async t=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/apps/operation-agent/'})
  for(const key of ['window','document','location'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  const {FeedbackInbox}=await vite.ssrLoadModule('/apps/operation-agent/FeedbackInbox.tsx')
  const {createRoot}=await import('react-dom/client')
  const root=createRoot(document.querySelector('#root'))
  t.after(async()=>{await act(()=>root.unmount());dom.window.close();await vite.close()})
  const actorId='admin'
  const item={id:'receipt',product:'pet-street',message:'宠物档案问题',created_at:'2026-01-02T00:00:00Z',resolved_at:null}
  let channel=null
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    if(options.method==='PATCH'){
      const data=JSON.parse(options.body)
      assert.equal(data.actorId,actorId)
      if(path==='/api/feedback/channel')channel=data.enabled?'active':null
      else{
        assert.equal(path,'/api/feedback/inbox/receipt')
        item.resolved_at=data.resolved?item.created_at:null
      }
      return Response.json({})
    }
    const showResolved=path.endsWith('?state=resolved')
    return Response.json({channel,actorId,items:showResolved===!!item.resolved_at?[item]:[],next:null})
  })
  await act(async()=>root.render(createElement(FeedbackInbox,{actor:actorId})))
  await act(async()=>{
    const details=document.querySelector('details')
    const opened=new Promise(resolve=>details.addEventListener('toggle',resolve,{once:true}))
    details.querySelector('summary').click()
    await opened
  })
  const click=label=>act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent===label).click())
  await click('开启官网反馈')
  assert.equal(channel,'active')
  await click('标记为已处理')
  assert.doesNotMatch(document.body.textContent,/宠物档案问题/)
  await click('已处理')
  assert.match(document.body.textContent,/宠物档案问题/)
  await click('重新打开')
  await click('待处理')
  assert.match(document.body.textContent,/宠物档案问题/)
  await click('暂停接收反馈')
  assert.equal(channel,null)
})

test('作品集筛选与私有预览分开，切换版本后再次确认，撤回时显示当前公开标题',async t=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/apps/homepage/'})
  for(const key of ['window','document','location','history'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true,writable:true})
  globalThis.IS_REACT_ACT_ENVIRONMENT=true
  const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  const {Publications}=await vite.ssrLoadModule('/apps/homepage/Publications.tsx')
  const {createRoot}=await import('react-dom/client')
  const root=createRoot(document.querySelector('#root'))
  t.after(async()=>{await act(()=>root.unmount());dom.window.close();await vite.close()})
  const base='/api/publications/'
  const original={title:'旧作品',version:1,id:'one',category:'生活',summary:'摘要',body:'旧正文',cover:null,experience:''}
  const next={...original,version:2,title:'新版作品',category:'设计',body:'新正文',experience:'https://example.test/try'}
  const other={...original,id:'two',title:'另一件作品',category:'视频'}
  let published=original
  const writes=[]
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    if(path===base+'desk')return Response.json({user:{id:'author',role:'publisher'},works:[
      {...next,draft:2,published:published?.version??null,kind:'work',author:'author'}
    ],profile:null})
    if(path===base+'one/revisions')return Response.json([next,original])
    if(path===base+'one/events')return Response.json([{id:'7',actor:'试点发布员',occurred_at:'2026-12-01T06:00:00Z',version:1,action:'publish'}])
    if(path===base+'profile')return Response.json(null)
    if(path===base)return Response.json(published?[published,other]:[other])
    assert.equal(options.method,'POST')
    const body=JSON.parse(options.body)
    assert.equal(body.expectedPublished,published.version)
    writes.push(path)
    published=path.endsWith('/publish')?next:null
    return Response.json({})
  })
  const button=text=>[...document.querySelectorAll('button')].find(el=>el.textContent===text)
  const click=text=>act(async()=>button(text).click())
  const select=(el,value)=>act(()=>{el.value=value;el.dispatchEvent(new window.Event('change',{bubbles:true}))})
  await act(async()=>root.render(createElement(Publications,{localProfile:null})))
  await select(document.querySelector('.publication-filter select'),'生活')
  assert.equal(new URL(location.href).searchParams.get('category'),'生活')
  assert.equal(document.querySelectorAll('.published-card').length,1)
  assert.match(document.querySelector('.published-card').textContent,/旧作品/)
  await click('作品发布工作台')
  await click('预览版本')
  await click('预览手机宽度')
  assert.match(document.querySelector('.preview-mobile').textContent,/新正文/)
  assert.match(document.querySelector('.publication-events').textContent,/试点发布员/)
  await click('发布版本 2')
  assert.equal(writes.length,0)
  assert.match(document.querySelector('.confirmation').textContent,/https:\/\/example.test\/works\/one/)
  const versions=document.querySelector('.preview-mobile select')
  await select(versions,'1')
  assert.equal(button('确认发布'),undefined)
  assert.equal(button('发布版本 1').disabled,true)
  await select(versions,'2')
  await click('撤回公开版本 1')
  assert.match(document.querySelector('.confirmation').textContent,/旧作品/)
  await click('取消')
  await click('发布版本 2')
  await click('确认发布')
  assert.deepEqual(writes,[base+'one/publish'])
  assert.match(document.querySelector('.portfolio-grid').textContent,/新版作品/)
  await click('预览版本')
  await click('撤回公开版本 2')
  await click('确认撤回')
  assert.deepEqual(writes,[base+'one/publish',base+'one/withdraw'])
  assert.doesNotMatch(document.querySelector('.portfolio-grid').textContent,/新版作品/)
})
