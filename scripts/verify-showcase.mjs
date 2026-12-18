import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir,stat} from 'node:fs/promises'
import {preview} from 'vite'
import {chromium,webkit} from 'playwright-core'
import {projects} from '../shared/projects.ts'
import {parseEntries,productEntry} from '../shared/releases.ts'
import {brand} from '../shared/brand.ts'

test('静态官网在无 API 环境下的入口、页面资源、404 和触摸交互',{timeout:90000},async t=>{
  const root='dist-showcase'
  const origin=new URL(process.env.APPSBASES_PUBLIC_ORIGIN||'https://appsbases.com').origin
  const overrides=parseEntries(process.env.APPSBASES_PRODUCT_ENTRIES||'{}')
  const paths=['/',...projects.map(p=>'/products/'+p.slug+'/')]
  for(const dir of ['apps','server','media'])assert.ok(!(await readdir(root)).includes(dir))
  const xml=await readFile(root+'/sitemap.xml','utf8')
  assert.equal((xml.match(/<loc>/g)??[]).length,6)
  assert.ok((await readFile(root+'/robots.txt','utf8')).includes(origin+'/sitemap.xml'))
  const web=await preview({mode:'showcase',preview:{host:'127.0.0.1',port:0}})
  t.after(()=>web.close())
  const local='http://127.0.0.1:'+web.httpServer.address().port
  const browser=process.env.SITE_BROWSER==='webkit'?await webkit.launch():await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage({baseURL:local,reducedMotion:'reduce',hasTouch:true,viewport:{width:390,height:844}})
  const capture=async name=>{
    if(process.env.CHECK_LAYOUT)await page.screenshot({path:process.env.CHECK_LAYOUT+'/'+name+'.png',fullPage:true,animations:'disabled'})
  }
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  page.on('request',r=>{if(r.url().startsWith(local+'/api/')||!r.url().startsWith(local+'/'))errors.push(r.url())})
  for(const path of paths){
    assert.equal((await page.goto(path)).status(),200)
    assert.ok(xml.includes('<loc>'+origin+path+'</loc>'))
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),origin+path)
    assert.equal(await page.locator('a[href*="view=desk"],a[href^="../../apps/"],.feedback-form').count(),0)
    assert.equal(await page.locator('#contact a').getAttribute('href'),'mailto:'+brand.email)
    const cover=await page.locator('meta[property="og:image"]').getAttribute('content')
    const bytes=await readFile(root+new URL(cover).pathname)
    assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[1200,630])
    const schema=JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())
    assert.equal(schema.url,origin+path)
    assert.equal(schema.image,cover)
    const allowedLinks=new Set(Object.values(overrides).filter(o=>typeof o==='object').map(o=>o.url))
    for(const ref of await page.locator('a[href],img[src],link[rel="stylesheet"],link[rel="icon"],script[src]').evaluateAll(
      nodes=>nodes.map(el=>el.href||el.src))){
      const url=new URL(ref)
      if(url.origin!==local){
        assert.ok(url.protocol==='mailto:'&&url.pathname===brand.email||allowedLinks.has(ref),'未登记外链 '+ref)
        continue
      }
      assert.ok((await stat(root+url.pathname+(url.pathname.endsWith('/')?'index.html':''))).isFile(),ref)
      if(url.hash&&url.pathname===path)assert.equal(await page.locator(url.hash).count(),1,ref)
    }
    if(path==='/'){
      for(const card of await page.locator('.product-link').all()){
        await card.scrollIntoViewIfNeeded()
        await card.locator('.cover img').evaluate(el=>el.decode())
      }
      await page.locator('#contact').scrollIntoViewIfNeeded()
      assert.ok(await page.locator('#contact a').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
      await page.evaluate(()=>window.scrollTo(0,0))
      if(process.env.CHECK_LAYOUT){
        const save=async name=>page.screenshot({path:process.env.CHECK_LAYOUT+'/'+name+'.png',animations:'disabled'})
        await save('mobile-hero')
        await capture('public-mobile')
        await page.setViewportSize({width:1366,height:768})
        await save('laptop')
        await page.setViewportSize({width:1440,height:920})
        await capture('public-desktop')
        await page.setViewportSize({width:390,height:844})
      }
      const tabs=page.locator('.scene-tabs button')
      const cases=[
        ['orange-streaming','平台 A','2 路推流'],
        ['orange-agent','谁负责现场？','小林负责导播'],
        ['operation-agent','完成各平台试播','已完成 2 / 3'],
        ['homepage','杏桃主题',null],
        ['pet-street','明天','预约体检']
      ]
      assert.equal(await tabs.count(),cases.length)
      for(const [i,[slug,control,expected]] of cases.entries()){
        await tabs.nth(i).tap()
        assert.equal(await tabs.nth(i).getAttribute('aria-pressed'),'true')
        assert.equal(await page.locator('.scene-info a').getAttribute('href'),'./products/'+slug+'/')
        const panel=page.locator('.scene-view')
        await panel.getByRole('button',{name:control}).tap()
        if(expected)assert.ok((await panel.innerText()).includes(expected),slug)
        else assert.equal(await panel.locator('.portfolio>div').first().getAttribute('data-warm'),'true')
        await page.setViewportSize({width:320,height:720})
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),slug)
        await page.setViewportSize({width:390,height:844})
      }
      await tabs.first().focus()
      await page.keyboard.press('Enter')
      assert.equal(await tabs.first().getAttribute('aria-pressed'),'true')
      const cards=page.locator('.product-link')
      assert.equal(await cards.count(),projects.length)
      for(const [i,p] of projects.entries()){
        assert.equal(await cards.nth(i).locator('.product-kind span').textContent(),productEntry(p,true,overrides).status)
      }
    }else{
      const product=projects.find(p=>path==='/products/'+p.slug+'/')
      const entry=productEntry(product,true,overrides)
      const cta=page.locator('.experience')
      assert.equal(await cta.getAttribute('href'),entry.href)
      assert.equal(await cta.textContent(),entry.action)
      if(entry.type==='sample'){
        await cta.click()
        await page.locator('#sample .directory-demo,#sample .product-example').waitFor()
      }
      if(entry.type==='gallery')await cta.click()
      else await page.locator('.media-stage .shot').click()
      await page.getByRole('dialog').waitFor()
      await page.keyboard.press('Escape')
      const shot=page.locator('.media-stage .shot')
      const first=await shot.locator('img').getAttribute('src')
      await shot.dispatchEvent('touchstart',{touches:[{identifier:1,clientX:290,clientY:150}]})
      await shot.dispatchEvent('touchend',{changedTouches:[{identifier:1,clientX:55,clientY:156}],touches:[]})
      await page.waitForFunction(src=>document.querySelector('.media-stage .shot img').getAttribute('src')!==src,first)
      for(const tab of await page.locator('.view-tabs button').all()){
        await tab.click()
        await shot.locator('img').evaluate(img=>img.decode())
        assert.notEqual(await shot.locator('img').getAttribute('src'),await page.locator('.scenario img').getAttribute('src'))
      }
      if(product.slug==='pet-street')await capture('phone-preview')
      if(product.slug==='orange-streaming'){
        await capture('live-mobile')
        assert.equal(await page.locator('video').count(),0)
        assert.match(await page.locator('main').innerText(),/多平台推流/)
      }
    }
    for(const width of [320,375,768,1024,1440]){
      await page.setViewportSize({width,height:880})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' at '+width)
    }
    await page.setViewportSize({width:390,height:844})
  }
  assert.deepEqual(errors,[])
  const missing=await browser.newPage({baseURL:local,javaScriptEnabled:false})
  assert.equal((await missing.goto('/unknown/path/')).status(),404)
  assert.match(await missing.locator('h1').innerText(),/页面未找到/)
  if(process.env.CHECK_LAYOUT)await missing.screenshot({path:process.env.CHECK_LAYOUT+'/404.png'})
  await missing.locator('a').click()
  assert.equal(await missing.locator('.product-link').count(),5)
})
