import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import type {ServerResponse} from 'node:http'
import type {Database,Sql} from './db.ts'
import {currentAccount,requireValue,Failure} from './auth.ts'
import {validatedImage} from './private-image.ts'
import {id,text,type Body} from './fields.ts'
import {blocks,initialLayout,type Layout,themes,type SiteContent,type SiteDraft,type PublicSite} from '../shared/products.ts'

const slug=/^[a-z0-9][a-z0-9-]{2,31}$/
function validatedLayout(data:Layout|undefined){
  if(data===undefined)return
  const valid=(items:unknown)=>Array.isArray(items) && new Set(items).size===items.length &&
    items.every(key=>typeof key==='string' && Object.hasOwn(blocks,key))
  requireValue(data && valid(data.order) && data.order.length===initialLayout.order.length && valid(data.hidden) &&
    typeof data.center==='boolean' && typeof data.serif==='boolean' && [1,2,3,4].includes(data.columns)
    && (data.cover==='wide'||data.cover==='tall'),400,'布局设置无效')
  const {order,hidden,center,serif,columns,cover}=data
  return {order,hidden,center,serif,columns,cover}
}

function content(input:unknown):SiteContent{
  const data=input as SiteContent
  requireValue(data && themes.some(t=>t===data.theme) && Array.isArray(data.links) && data.links.length<=5 &&
    Array.isArray(data.articles) && data.articles.length<=30 && Array.isArray(data.photos) && data.photos.length<=12,400,'主页结构或数量超限')
  const image=(value:unknown)=>value===''?'':validatedImage(value)
  const links=data.links.map(raw=>{
    const value=text(raw,300)
    requireValue(URL.canParse(value),400,'请填写完整的 HTTPS 链接')
    const url=new URL(value)
    requireValue(url.protocol==='https:'&&!url.username&&!url.password,400,'只支持 HTTPS 公开链接')
    return url.href
  })
  const articles=data.articles.map(a=>{
    requireValue(a && typeof a==='object',400,'文章无效')
    return {id:id(a.id),title:text(a.title,120),body:text(a.body,20000),category:text(a.category,40,true),tags:text(a.tags,120,true)}
  })
  requireValue(new Set(articles.map(a=>a.id)).size===articles.length,400,'文章重复')
  const photos=data.photos.map(p=>({caption:text(p?.caption,140),image:validatedImage(p?.image)}))
  return {layout:validatedLayout(data.layout),name:text(data.name,60),bio:text(data.bio,600,true),theme:data.theme,links,articles,photos,avatar:image(data.avatar),banner:image(data.banner)}
}

async function messages(sql:Sql,owner:string,privateView:boolean){
  return (await sql.query(`SELECT m.id,a.display_name AS name,m.subject,m.content,m.approved FROM site_messages m
    JOIN accounts a ON m.author=a.id WHERE m.site=$1 AND ($2 OR m.approved) AND NOT a.disabled
    ORDER BY m.approved,m.created_at DESC LIMIT 100`,[owner,privateView])).rows
}
async function published(sql:Sql,handle:string,count:boolean){
  const {rows:[site]}=await sql.query<{owner:string,live:SiteContent,published:number}>(`SELECT s.owner,s.live,s.published FROM personal_sites s
    JOIN accounts a ON a.id=s.owner WHERE s.handle=$1 AND s.live IS NOT NULL AND NOT a.disabled`,[handle])
  requireValue(site,404,'主页未公开或已撤回')
  if(count)await sql.query('UPDATE personal_sites SET views=views+1 WHERE owner=$1',[site.owner])
  const works=await sql.query(`SELECT w.id,r.title,r.summary FROM works w JOIN work_revisions r ON w.id=r.work_id AND w.published=r.version
    WHERE w.author=$1 AND w.kind='work' ORDER BY w.changed_at DESC`,[site.owner])
  return {handle,live:site.live,published:site.published,works:site.live.layout?.hidden.includes('works')?[]:works.rows,messages:await messages(sql,site.owner,false)}
}
export function sites(db:Database,method:string,path:string,body:Body,cookie:string){
  return db.transaction(async sql=>{
    if(method==='GET' && path==='/sites/directory/'){
      return (await sql.query(`SELECT s.handle,s.live->>'name' AS name,s.live->>'bio' AS bio
        FROM personal_sites s JOIN accounts a ON a.id=s.owner
        WHERE s.live IS NOT NULL AND NOT a.disabled ORDER BY reviewed_at DESC`)).rows
    }
    const handle=path.slice('/sites/'.length)
    if(method==='GET' && slug.test(handle) && !(handle==='review' && body.owner))return published(sql,handle,body.visit==='1')
    const user=await currentAccount(sql,cookie,method!=='GET')
    if(method!=='GET')requireValue(body.actorId===user.id,409,'登录账号已变化')
    const publisher=user.editorial_role==='publisher'
    if(method==='GET' && path==='/sites/'){
      const mine=(await sql.query('SELECT owner,handle,draft,version,published,views FROM personal_sites WHERE owner=$1',[user.id])).rows[0]
      const queue=publisher?(await sql.query(`SELECT s.owner,s.handle,s.version,s.published,s.views FROM personal_sites s JOIN accounts a
        ON a.id=s.owner WHERE a.team_id=$1 AND NOT a.disabled ORDER BY s.handle`,[user.team_id])).rows:[]
      return {user:{id:user.id,display_name:user.display_name,editorial_role:user.editorial_role},mine,queue,messages:await messages(sql,user.id,true)}
    }
    if(method==='POST' && path==='/sites/save'){
      const handle=text(body.handle,32).toLowerCase()
      requireValue(slug.test(handle) && Number.isInteger(body.version),400,'地址需要 3 至 32 位小写字母、数字和连字符')
      const draft=JSON.stringify(content(body.draft))
      requireValue(Buffer.byteLength(draft)<=6*1024*1024,413,'主页内容过大')
      const result=body.version===0?
        await sql.query('INSERT INTO personal_sites(owner,handle,draft) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING version',[user.id,handle,draft]):
        await sql.query('UPDATE personal_sites SET draft=$3::jsonb,version=version+1 WHERE owner=$1 AND handle=$2 AND version=$4 RETURNING version',[user.id,handle,draft,body.version])
      requireValue(result.rows.length,409,'地址已占用或版本已变化，请核对并刷新')
      return result.rows[0]
    }
    if(method==='POST' && path==='/sites/message'){
      requireValue(Number.isInteger(body.version),400,'版本无效')
      const site=await sql.query<{owner:string,live:SiteContent}>('SELECT owner,live FROM personal_sites WHERE handle=$1 AND published=$2 AND EXISTS(SELECT 1 FROM accounts WHERE id=personal_sites.owner AND NOT disabled) FOR SHARE',[text(body.handle,32),body.version])
      const row=site.rows[0]
      requireValue(row?.live,409,'公开版本已变化')
      const subject=body.article?row.live.articles.find(a=>a.id===body.article)?.title:'主页留言'
      requireValue(subject,400,'文章不存在')
      await sql.query('INSERT INTO site_messages(id,site,author,content,subject) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[id(body.id),row.owner,user.id,text(body.content,600),subject])
      return {ok:true}
    }
    if(method==='POST' && path==='/sites/moderate'){
      requireValue(typeof body.approved==='boolean',400,'状态无效')
      const result=await sql.query('UPDATE site_messages SET approved=$3 WHERE id=$1 AND site=$2 RETURNING id',[id(body.id),user.id,body.approved])
      requireValue(result.rows.length,404,'留言不存在')
      return {ok:true}
    }
    requireValue(publisher,403,'需要发布负责人权限')
    const review=await sql.query<SiteDraft>(`SELECT s.owner,s.handle,s.draft,s.version,s.published,s.views FROM personal_sites s
      JOIN accounts a ON a.id=s.owner WHERE s.owner=$1 AND a.team_id=$2 AND NOT a.disabled FOR UPDATE OF s`,[id(body.owner),user.team_id])
    const current=review.rows[0]
    requireValue(current,404,'主页不存在')
    if(path==='/sites/review' && method==='GET')return current
    if(method==='POST' && (path==='/sites/publish'||path==='/sites/withdraw')){
      requireValue(current.version===body.version && current.published===body.published,409,'版本已变化，请重新核对')
      const live={...current.draft}
      for(const key of live.layout?.hidden??[])if(key!=='works')live[key]=[]
      await sql.query(`UPDATE personal_sites SET live=CASE WHEN $2 THEN $4::jsonb END,published=CASE WHEN $2 THEN version END,
        reviewer=$3,reviewed_at=now() WHERE owner=$1`,[current.owner,path.endsWith('publish'),user.id,JSON.stringify(live)])
      return {ok:true}
    }
    throw new Failure(404,'接口不存在')
  })
}

export async function sitePage(db:Database,handle:string,home:string,origin:string,res:ServerResponse,head:boolean,refresh:boolean){
  const url=origin+'/works/@'+handle
  res.setHeader('Content-Type','text/html; charset=utf-8')
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'")
  const site=await db.transaction(sql=>published(sql,handle,!head&&!refresh)).catch(e=>{
    if(e instanceof Failure && e.status===404)return null
    throw e
  }) as PublicSite|null
  if(!site){res.statusCode=404;res.end('<!doctype html><meta charset="utf-8"><title>主页未公开</title><p>主页未公开或已撤回。</p>');return}
  const {live:p}=site
  const link=home+'?site='+handle
  const layout=p.layout??initialLayout
  const sections={
    links:p.links.map(url=>h('p',{key:url},h('a',{href:url,rel:'noreferrer'},url))),
    photos:p.photos.map((photo,i)=>h('img',{key:i,src:photo.image,alt:photo.caption,style:{width:(100/layout.columns)+'%'}})),
    articles:p.articles.map(a=>h('h2',{key:a.id},h('a',{href:link+'&article='+a.id},a.title))),
    works:site.works.map(w=>h('p',{key:w.id},h('a',{href:'/works/'+w.id},w.title)))
  }
  const title=p.name+' · APPSBASES.com'
  const bg=p.theme==='夜空'?'#192638;color:white':p.theme==='薄荷'?'#e1f4ed':'#ffeadf'
  const page=h('html',{lang:'zh-CN'},h('head',null,h('title',null,title),h('meta',{charSet:'utf-8'}),
    h('meta',{name:'viewport',content:'width=device-width,initial-scale=1'}),h('meta',{name:'description',content:p.bio}),
    h('meta',{property:'og:title',content:title}),h('meta',{property:'og:description',content:p.bio}),
    h('link',{rel:'canonical',href:url}),h('meta',{httpEquiv:'refresh',content:'60;url=?refresh=1'}),
    h('style',null,'body{background:'+bg+';max-width:760px;margin:auto;padding:5vw;font:17px/1.7 system-ui;overflow-wrap:anywhere}a{color:inherit}img{max-width:100%;border-radius:16px}')),
    h('body',{style:{textAlign:layout.center?'center':'left',fontFamily:layout.serif?'serif':'system-ui'}},
      p.banner&&h('img',{src:p.banner,alt:'',style:{display:'block',objectFit:'cover',width:'100%',aspectRatio:layout.cover==='wide'?'4':'2'}}),p.avatar&&h('img',{src:p.avatar,width:88,alt:''}),
      h('h1',null,p.name),h('p',null,p.bio),h('a',{href:link},'浏览完整主页和相册 ↗'),
      ...layout.order.flatMap(key=>sections[key])))
  res.end(head?'':'<!doctype html>'+renderToStaticMarkup(page))
}
