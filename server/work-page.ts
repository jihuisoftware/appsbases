import {randomBytes} from 'node:crypto'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {createElement as h} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {coverPath,sharePath,type PublishedWork} from '../shared/publication.ts'
import {developerName} from '../shared/projects.ts'
import type {Database} from './db.ts'
import {publishedWork} from './publications.ts'

const styles=`
  *{box-sizing:border-box}
  body{margin:0 auto;max-width:54rem;padding:0 clamp(1rem,5vw,3rem);background:#faf9f6;color:#232126;
    font:1rem/1.75 Inter,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
  header,footer{display:flex;justify-content:space-between;flex-wrap:wrap;gap:.8rem;padding:1.4rem 0}
  header{border-bottom:1px solid #d5d1d9}footer{border-top:1px solid #d5d1d9;color:#625d68;font-size:.9rem}
  a{color:#553779;text-underline-offset:.26em}a:focus-visible{outline:3px solid #225ac8;outline-offset:4px}
  article{padding:clamp(1.8rem,6vw,4rem) 0}h1{font-size:clamp(2rem,6vw,3.6rem);line-height:1.18;margin:.4em 0}
  .label{font-weight:600;color:#664384}.summary{font-size:1.18rem;color:#514b59;margin:1.4rem 0}
  figure{margin:2rem 0}img{display:block;width:100%;height:auto;max-height:70vh;object-fit:contain;background:#ede6f3}
  figcaption{font-size:.9rem;color:#625d68;margin-top:.6rem}.copy{white-space:pre-wrap;line-height:1.95}
  .visit{display:inline-block;padding:.6rem 1rem;border-radius:.4rem;background:#e3d5f0;margin-top:1.5rem}
`

// Re-check the public pointer without reloading the article or losing the reading position.
const revalidate=`
  let checking=false
  async function check(){
    if(checking || document.hidden)return
    checking=true
    try{
      const response=await fetch(location.pathname,{method:'HEAD',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)})
      if(response.status===404 || (response.ok && response.headers.get('X-Work-Version')!==document.body.dataset.version))location.reload()
    }finally{checking=false}
  }
  setInterval(check,60000)
  document.addEventListener('visibilitychange',check)
  window.addEventListener('pageshow',event=>{if(event.persisted)check()})
`

function html(work:PublishedWork|undefined,origin:string,home:string,nonce:string){
  const title=work?.title??'作品已撤回或不存在'
  const cover=work?.has_cover?coverPath(work.id,work.version):null
  const url=work?origin+sharePath(work.id):null
  const meta=(name:string,content:string)=>h('meta',{property:'og:'+name,content})
  return '<!doctype html>'+renderToStaticMarkup(h('html',{lang:'zh-CN'},
    h('head',null,h('meta',{charSet:'utf-8'}),h('meta',{name:'viewport',content:'width=device-width, initial-scale=1'}),
      h('title',null,title+' · HOMEPAGE · APPSBASES.com'),
      work && h('meta',{name:'description',content:work.summary}),
      url && h('link',{rel:'canonical',href:url}),
      work && meta('title',title),work && meta('description',work.summary),work && meta('type','article'),
      url && meta('url',url),cover && meta('image',origin+cover),cover && meta('image:alt',work?.cover_alt||title),
      !work && h('meta',{name:'robots',content:'noindex'}),
      h('style',{nonce},styles)),
    h('body',{'data-version':work?.version},
      h('header',null,h('strong',null,'APPSBASES.com'),h('a',{href:home},'返回作品列表')),
      h('main',null,h('article',null,
        h('div',{className:'label'},work?.category||'个人作品'),
        h('h1',null,title),
        work && h('p',{className:'summary'},work.summary),
        cover && h('figure',null,h('a',{href:cover,target:'_blank',rel:'noreferrer'},
          h('img',{src:cover,alt:work?.cover_alt||title})),work?.cover_credit && h('figcaption',null,work.cover_credit)),
        work && h('div',{className:'copy'},work.body),
        work?.experience && h('a',{className:'visit',href:work.experience,rel:'noreferrer'},'体验作品'))),
      h('footer',null,'由'+developerName+'开发'),
      work && h('script',{nonce},revalidate))))
}

export async function workPage(db:Database,id:string,req:IncomingMessage,res:ServerResponse,origins:string[],home:string){
  const work=await db.transaction(sql=>publishedWork(sql,id))
  const origin=origins.find(value=>new URL(value).host===req.headers.host)??origins[0]
  const nonce=randomBytes(18).toString('base64')
  res.statusCode=work?200:404
  res.setHeader('Content-Type','text/html; charset=utf-8')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',`default-src 'none'; base-uri 'none'; frame-ancestors 'none'; img-src 'self'; connect-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'`)
  if(work)res.setHeader('X-Work-Version',work.version)
  res.end(req.method==='HEAD'?undefined:html(work,origin,home,nonce))
}
