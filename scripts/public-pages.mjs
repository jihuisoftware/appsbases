import {createServer} from 'vite'
import {relative} from 'node:path'

// Render public routes with the same JSX that the client hydrates.
export function publicPages(root){
  let dev,renderer
  return {
    name:'appsbases-public-pages',
    configureServer(server){dev=server},
    transformIndexHtml:{
      order:'post',
      async handler(html,context){
        const file=relative(root,context.filename).replaceAll('\\','/')
        const match=/^products\/([^/]+)\/index\.html$/.exec(file)
        if(file!=='index.html' && !match)return
        renderer??=dev?Promise.resolve(dev):createServer({root,configFile:false,envDir:false,optimizeDeps:{noDiscovery:true,include:[]},
          server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
        const server=await renderer
        const {renderPage}=await server.ssrLoadModule('/scripts/render-directory.tsx')
        const {markup,title,description}=renderPage(match?.[1])
        if(!/<div id="root"[^>]*><\/div>/.test(html))throw Error('缺少公开页面挂载点 '+file)
        return {html:html.replace(/(<div id="root"[^>]*>)<\/div>/,(_,open)=>open+markup+'</div>'),tags:[
          {tag:'meta',attrs:{name:'description',content:description}},
          {tag:'meta',attrs:{property:'og:title',content:title}},
          {tag:'meta',attrs:{property:'og:description',content:description}},
          {tag:'meta',attrs:{property:'og:type',content:'website'}},
          {tag:'meta',attrs:{property:'og:site_name',content:'APPSBASES.com'}}
        ]}
      }
    },
    async closeBundle(){if(renderer && !dev)await (await renderer).close()}
  }
}
