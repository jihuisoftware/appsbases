// Rebuild these screenshots only when application screens have changed.
// Uses a fresh PGlite database, isolated Chrome profile and fictional sample data.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {fixture} from './browser-fixture.mjs'

test('生成产品官网的真实界面截图', {timeout:120000},async t=>{
  const {origin,invite,page,errors}=await fixture(t)
  const tab=await page()
  await tab.setViewportSize({width:1160,height:1100})
  await tab.clock.setFixedTime(new Date('2026-05-13T02:20:00Z'))
  const call=async(path,body,method=body?'POST':'GET')=>{
    const response=await tab.request.fetch(origin+'/api/'+path,{method,data:body,headers:{Origin:origin}})
    assert.equal(response.status(),200,path)
    return response.json()
  }
  const output='public/showcase'
  await mkdir(output,{recursive:true})
  const cdp=await tab.context().newCDPSession(tab)
  async function capture(name,selector,bottomSelector=null){
    if(process.env.MOBILE_ONLY && !name.endsWith('-mobile'))return
    const target=tab.locator(selector).first()
    await target.waitFor()
    await tab.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(im=>im.decode().catch(()=>{})))})
    await tab.evaluate(()=>window.scrollTo(0,0))
    const rect=await target.boundingBox()
    const bottom=bottomSelector?await tab.locator(bottomSelector).first().boundingBox():rect
    const clip={x:Math.floor(rect.x),y:Math.floor(rect.y),width:Math.ceil(rect.width),height:Math.ceil(bottom.y+bottom.height-rect.y),scale:name.endsWith('-mobile')?1:1.4}
    const {data}=await cdp.send('Page.captureScreenshot',{format:'webp',quality:92,clip,captureBeyondViewport:true,fromSurface:true})
    await writeFile(output+'/'+name+'.webp',Buffer.from(data,'base64'))
    console.log(name,clip.width,clip.height)
  }
  async function mobile(slug,selector,bottom=null){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:1800,deviceScaleFactor:2,mobile:true})
    try{await capture(slug+'-mobile',selector,bottom)}
    finally{await cdp.send('Emulation.setDeviceMetricsOverride',{width:1160,height:1100,deviceScaleFactor:1,mobile:false})}
  }
  await call('operations/register',{name:'林夏',login:'summer',password:uuid(),invite})
  const {id:actorId}=await call('operations/identity')
  await call('operations/members/'+actorId+'/editorial',{actorId,role:'publisher'},'PATCH')
  // These messages are deliberately illustrative. No model request is made.
  await tab.addInitScript(()=>{
    const sample=[{role:'user',content:'请根据活动方案，整理出本周需要确认的事项。'},
      {role:'assistant',model:'演示助手 · 模拟回答',status:'complete',content:'**春日市集 · 本周清单**\n\n- 周三前核对摊位名单，确定现场动线。\n- 周四完成主视觉海报与社交媒体文案。\n- 周五确认物料到场时间，安排志愿者。'}]
    localStorage.setItem('appsbases.v1.agent.topics',JSON.stringify(['春日市集策划','工作周报整理','门店采访提纲','设计资料摘要'].map((title,i)=>({id:i?String(i):'first',title,messages:i?[]:sample}))))
    localStorage.setItem('appsbases.v1.agent.model','演示助手')
  })
  await tab.goto('/apps/orange-agent/')
  await tab.getByText('春日市集 · 本周清单').waitFor()
  await capture('orange-agent-1','.agent-layout')
  await mobile('orange-agent','.conversation')
  for(const name of ['春日市集 · 活动方案','现场执行手册','品牌视觉规范']){
    await call('agent/hosted/resources',{id:uuid(),kind:'document',name,version:0,content:'项目资料示例',ownerId:actorId})
  }
  await tab.goto('/apps/orange-agent/?view=hosted')
  await tab.locator('summary').filter({hasText:'我的智能体与知识库'}).click()
  await tab.getByLabel('春日市集 · 活动方案').check()
  await capture('orange-agent-2','.studio')
  const project=uuid()
  await call('operations/projects',{actorId,id:project,name:'春日市集'})
  const tasks=['确认摊位名单','印制现场导览图','完成主视觉海报','安排志愿者轮班','实地勘察场地','确定活动主题']
  for(const [i,title] of tasks.entries()){
    const {id}=await call('operations/tasks',{actorId,title,project,priority:i%2?'普通':'高',assignee:actorId,
      starts:'2026-05-'+(11+i),due:'2026-05-'+(14+i),requestId:uuid()})
    if(i>=2)await call('operations/tasks/'+id,{actorId,version:1,stage:i<4?'进行中':'已完成',requestId:uuid()},'PATCH')
  }
  await tab.goto('/apps/operation-agent/?view=team')
  await tab.getByText('确认摊位名单',{exact:true}).waitFor()
  await capture('operation-agent-1','.team-board .board')
  await mobile('operation-agent','.team-board .lane')
  await tab.goto('/?view=gantt')
  await tab.locator('.range-bar').first().waitFor()
  await capture('operation-agent-2','.timeline-scroll')
  const pet='81fdca53-3409-43c5-b0c2-000000000001'
  await call('pets/',{ownerId:actorId,id:pet,name:'栗子',species:'猫'})
  const care='pets/care/'+pet
  await call(care,{actorId,action:'profile',breed:'橘猫',birthday:'2024-04-20',version:1})
  for(const [i,amount] of [3100,3250,3600,3500,3820,4020,4140,4210].entries()){
    await call(care,{actorId,id:uuid(),action:'add',kind:'体重',amount,day:'2026-04-'+(10+i*2),note:''})
  }
  await call(care,{actorId,id:uuid(),action:'add',kind:'消费',amount:18600,day:'2026-05-01',note:'猫粮和玩具'})
  await call(care,{actorId,id:uuid(),action:'add',kind:'提醒',day:'2026-05-22',note:'给栗子补充猫粮'})
  await tab.goto('/apps/pet-street/?view=care')
  await tab.getByText('4.21 kg',{exact:true}).waitFor()
  await capture('pet-street-1','.care-banner','.care-grid')
  await mobile('pet-street','.pet-life .toolbar','.pet-life section.panel')
  for(const [i,activity] of ['喂食','玩耍','其他'].entries()){
    await call('pets/'+pet+'/entries',{ownerId:actorId,id:uuid(),activity,note:['吃完早餐，在窗边晒太阳。','追了一会儿小球。','今天梳毛很配合。'][i],time:'2026-05-1'+i+'T01:00:00.000Z',zone:'Asia/Shanghai'})
  }
  await tab.goto('/apps/pet-street/?view=private')
  await tab.getByText('今天梳毛很配合。',{exact:false}).first().waitFor()
  await capture('pet-street-2','.pet-log')
  const draft={name:'林夏的设计手记',bio:'独立插画师，记录城市漫步、日常观察与设计实践。',theme:'薄荷',avatar:'',banner:'',photos:[],links:[],
    articles:[{id:uuid(),title:'给春日市集画一张地图',category:'设计手记',tags:'插画 · 城市',body:'## 从一次散步开始\n\n我沿着街区走了一圈，把老树、花店和拐角的小书店标在纸上。\n\n**画地图的第一步，是找到人们愿意停下来的地方。**'}]}
  await call('publications/sites/save',{actorId,handle:'summer',draft,version:0})
  await call('publications/sites/publish',{actorId,owner:actorId,version:1,published:null})
  await tab.goto('/apps/homepage/?site=summer')
  await tab.getByText('从一次散步开始').waitFor()
  await capture('homepage-1','.personal-site')
  await mobile('homepage','.personal-site')
  await tab.goto('/apps/homepage/?view=studio')
  await tab.getByText('可视化装修').click()
  await tab.getByLabel('字体').selectOption('serif')
  await tab.getByLabel('标题对齐').selectOption('center')
  await tab.locator('.site-grid form select').first().selectOption('杏桃')
  await tab.evaluate(()=>window.scrollTo(0,0))
  await capture('homepage-2','.site-grid','.layout-editor')
  assert.deepEqual(errors,[])
})
