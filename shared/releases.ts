import {brand} from './brand.ts'
import {projects,type Project} from './projects.ts'

type Slug=Project['slug']
type Policy='preview'|'contact'|'soon'|{url:string}
export type Overrides=Partial<Record<Slug,Policy>>
export type Entry={type:'app'|'sample'|'gallery'|'mail'|'soon',status:string,action:string,href:string,note:string}

const previews:Record<Exclude<Slug,'orange-streaming'>,[string,string]>={
  'orange-agent':['试试项目查询','可在本页查询产品信息。截图中的模型回答为模拟内容。'],
  'operation-agent':['体验示例看板','用三项示例任务体验进度更新和简报生成，无需登录。'],
  homepage:['查看站点示例','通过站点实拍了解作品展示与版面设计。'],
  'pet-street':['查看日记示例','看看一只宠物的日常记录，示例不会保存个人数据。']
}

// Build-time, public configuration. Never embed tokens or arbitrary link schemes.
export function parseEntries(raw:string):Overrides{
  let values
  try{values=JSON.parse(raw)}catch{throw Error('APPSBASES_PRODUCT_ENTRIES 需要合法的 JSON 对象')}
  if(!values||typeof values!=='object'||Array.isArray(values))throw Error('产品入口配置必须是对象')
  const entries:Overrides={}
  for(const [slug,value] of Object.entries(values)){
    const project=projects.find(p=>p.slug===slug)
    if(!project)throw Error('产品入口配置包含未知项目 '+slug)
    if(value==='preview'||value==='contact'||value==='soon'){
      entries[project.slug]=value
      continue
    }
    if(typeof value!=='string'||!/^https:\/\//.test(value)||!URL.canParse(value))throw Error(slug+' 需要 HTTPS 地址或 preview、contact、soon')
    const url=new URL(value)
    if(url.username||url.password||url.search||url.hash)throw Error(slug+' 入口不接受凭据、查询参数或片段')
    entries[project.slug]={url:url.href}
  }
  return entries
}

export function productEntry(p:Project,standalone:boolean,overrides:Overrides={}):Entry{
  const option=overrides[p.slug]
  const live=p.slug==='orange-streaming'
  const mail='mailto:'+brand.email+'?subject='+encodeURIComponent('产品咨询 · '+p.name)
  if(option==='soon')return {type:'soon',status:'敬请期待',action:'了解发布计划',href:mail,note:'暂未开放体验，可通过邮件咨询发布计划。'}
  if(option==='contact'||(live&&!option)){
    return {type:'mail',status:'咨询接入',action:live?'咨询直播接入':'联系团队',href:mail,
      note:live?'请告诉我们直播场景、目标平台及计划开播时间，方便确认接入方式。':'请通过邮件咨询开通条件和使用方式。'}
  }
  if(option==='preview'||(standalone&&!option)){
    const [action,note]=live?['查看推流示意','示意图用于说明直播流程，具体支持的平台需另行确认。']:previews[p.slug]
    const gallery=live||p.slug==='homepage'
    return {type:gallery?'gallery':'sample',action,status:'示例预览',href:gallery?'#screens':'#sample',note}
  }
  const external=typeof option==='object'
  return {type:'app',status:p.slug==='orange-agent'?'预览体验':p.slug==='homepage'?'公开浏览':'在线体验',
    action:live?'进入直播平台':p.action,href:external?option.url:'../../apps/'+p.slug+'/',note:p.access}
}
