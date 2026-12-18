import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer as viteDev,preview} from 'vite'
import {chromium} from 'playwright-core'

export async function fixture(t){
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
    assert.match(await (await fetch(url+'/')).text(),/class="catalogue"/)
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
