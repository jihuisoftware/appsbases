import {parseEntries} from '../shared/releases.ts'
import {createServer} from 'vite'
import {relative,join,resolve,sep} from 'node:path'
import {existsSync,readdirSync,readFileSync,statSync} from 'node:fs'

// The same origin drives canonical links, share cards and discovery files.
export function publicPages(root,mode){
  const base=new URL(process.env.APPSBASES_PUBLIC_ORIGIN||'https://appsbases.com')
  if(base.protocol!=='https:'||base.pathname!=='/'||base.username||base.password||base.search||base.hash)
    throw Error('APPSBASES_PUBLIC_ORIGIN 应为网站根目录的 HTTPS 地址')
  const origin=base.origin
  const entries=parseEntries(process.env.APPSBASES_PRODUCT_ENTRIES||'{}')
  const define={'import.meta.env.VITE_ENTRY_CONFIG':JSON.stringify(JSON.stringify(entries)),'import.meta.env.VITE_HAS_WECOM':JSON.stringify(String(existsSync(join(root,'public/brand/wecom.png'))))}
  const notFound=readFileSync(join(root,'404.html'),'utf8')
  function show404(directory,server){
    server.middlewares.use((req,res,next)=>{
      if(!['GET','HEAD'].includes(req.method)||!req.headers.accept?.includes('text/html'))return next()
      const pathname=new URL(req.url,'http://localhost').pathname
      if(/^\/(?:api|works|@vite|@fs|@id)\//.test(pathname))return next()
      let path
      try{path=resolve(directory,'.'+decodeURIComponent(pathname))}catch{return next()}
      if(path!==directory&&!path.startsWith(directory+sep))return next()
      if(statSync(path,{throwIfNoEntry:false})?.isFile()||existsSync(join(path,'index.html')))return next()
      res.writeHead(404,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
      res.end(notFound)
    })
  }
  const urls=new Set()
  let dev,renderer
  return {
    name:'appsbases-public-pages',
    config(){return {define}},
    configureServer(server){dev=server;show404(root,server)},
    configurePreviewServer(server){show404(resolve(root,server.config.build.outDir),server)},
    transformIndexHtml:{
      order:'post',
      async handler(html,context){
        const file=relative(root,context.filename).replaceAll('\\','/')
        const match=/^products\/([^/]+)\/index\.html$/.exec(file)
        const app=/^apps\/([^/]+)\/index\.html$/.exec(file)
        if(app)return {html,tags:[
          {tag:'link',attrs:{rel:'icon',href:'../../brand/'+app[1]+'.svg',type:'image/svg+xml'}},
          {tag:'meta',attrs:{name:'robots',content:'noindex'}}
        ]}
        if(file!=='index.html'&&!match)return
        renderer??=dev?Promise.resolve(dev):createServer({root,mode,define,configFile:false,envDir:false,optimizeDeps:{noDiscovery:true,include:[]},
          server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
        const server=await renderer
        const {renderPage}=await server.ssrLoadModule('/scripts/render-directory.tsx')
        const slug=match?.[1]
        const {markup,title,description,url,image,json}=renderPage(slug,origin)
        urls.add(url)
        if(!/<div id="root"[^>]*><\/div>/.test(html))throw Error('缺少公开页面挂载点 '+file)
        const tags=[
          {tag:'link',attrs:{rel:'canonical',href:url}},
          {tag:'link',attrs:{rel:'icon',type:'image/svg+xml',href:(slug?'../../':'./')+'brand/'+(slug||'mark')+'.svg'}},
          {tag:'meta',attrs:{name:'description',content:description}},
          ...Object.entries({'og:title':title,'og:description':description,'og:type':'website','og:url':url,'og:locale':'zh_CN',
            'og:site_name':'APPSBASES.com','og:image':image,'og:image:width':'1200','og:image:height':'630','og:image:alt':title})
            .map(([property,content])=>({tag:'meta',attrs:{property,content}})),
          {tag:'meta',attrs:{name:'twitter:card',content:'summary_large_image'}},
          {tag:'meta',attrs:{name:'twitter:image',content:image}},
          {tag:'script',attrs:{type:'application/ld+json'},children:JSON.stringify(json).replaceAll('<','\\u003c')}
        ]
        const page=html.replace(/<title>.*?<\/title>/,()=>'<title>'+title.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</title>')
        return {html:page.replace(/(<div id="root"[^>]*>)<\/div>/,(_,open)=>open+markup+'</div>'),tags}
      }
    },
    generateBundle:{order:'post',handler(){
      if(urls.size!==6)throw Error('公开页面数量不完整')
      this.emitFile({type:'asset',fileName:'404.html',source:notFound})
      this.emitFile({type:'asset',fileName:'robots.txt',source:'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: '+origin+'/sitemap.xml\n'})
      this.emitFile({type:'asset',fileName:'sitemap.xml',source:'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
        [...urls].sort().map(url=>'  <url><loc>'+url+'</loc></url>').join('\n')+'\n</urlset>\n'})
      if(mode==='showcase')for(const dir of ['brand','products-art','showcase','share']){
        for(const name of readdirSync(join(root,'public',dir))){
          if(!/^[a-z0-9-]+\.(png|webp|svg)$/.test(name))continue
          this.emitFile({type:'asset',fileName:dir+'/'+name,source:readFileSync(join(root,'public',dir,name))})
        }
      }
    }},
    async closeBundle(){if(renderer && !dev)await (await renderer).close()}
  }
}
