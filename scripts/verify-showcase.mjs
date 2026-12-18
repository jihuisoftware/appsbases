import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir} from 'node:fs/promises'
import {preview} from 'vite'
import {chromium} from 'playwright-core'
import {projects} from '../shared/projects.ts'

test('官网独立包无需 API 即可浏览，六个公开页面有对应的分享封面',{timeout:60000},async t=>{
  const root='dist-showcase'
  const origin=process.env.APPSBASES_PUBLIC_ORIGIN?.replace(/\/$/,'')||'https://appsbases.com'
  const paths=['/',...projects.map(p=>'/products/'+p.slug+'/')]
  assert.ok(!(await readdir(root)).includes('apps'))
  const xml=await readFile(root+'/sitemap.xml','utf8')
  assert.equal((xml.match(/<loc>/g)??[]).length,6)
  assert.ok((await readFile(root+'/robots.txt','utf8')).includes(origin+'/sitemap.xml'))
  const web=await preview({configFile:false,build:{outDir:root},preview:{host:'127.0.0.1',port:0}})
  t.after(()=>web.close())
  const local='http://127.0.0.1:'+web.httpServer.address().port
  const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
  t.after(()=>browser.close())
  const page=await browser.newPage({baseURL:local,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  page.on('request',r=>{if(r.url().startsWith(local+'/api/'))errors.push(r.url())})
  for(const path of paths){
    await page.goto(path)
    assert.ok(xml.includes('<loc>'+origin+path+'</loc>'))
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),origin+path)
    assert.equal(await page.locator('a[href*="view=desk"],a[href*="/apps/"],.feedback-form').count(),0)
    const cover=await page.locator('meta[property="og:image"]').getAttribute('content')
    const bytes=await readFile(root+new URL(cover).pathname)
    assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[1200,630])
    if(path!=='/'){
      await page.locator('.media-stage .shot').click()
      await page.getByRole('dialog').waitFor()
      await page.keyboard.press('Escape')
    }
    for(const width of [320,375,768,1024,1440]){
      await page.setViewportSize({width,height:880})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' at '+width)
    }
  }
  assert.deepEqual(errors,[])
})
