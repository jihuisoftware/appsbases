import {readdirSync} from 'node:fs'
import {defineConfig} from 'vite'
import {operationsProxy} from './server/proxy.mjs'
import {publicPages} from './scripts/public-pages.mjs'

const inputs=dir=>readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>dir+'/'+e.name+'/index.html')
export default defineConfig(({mode})=>{
  const siteOnly=mode==='showcase'
  return {
    base:'./',
    plugins:[publicPages(process.cwd(),mode)],
    publicDir:siteOnly?false:'public',
    server:{proxy:operationsProxy,watch:{ignored:['**/dist/**','**/dist-showcase/**']}},
    preview:{proxy:siteOnly?{}:operationsProxy},
    define:{'import.meta.env.VITE_DIRECTORY':JSON.stringify('true')},
    build:{
      outDir:siteOnly?'dist-showcase':'dist',
      rolldownOptions:{input:['index.html',...inputs('products'),...(siteOnly?[]:inputs('apps'))]}
    }
  }
})
