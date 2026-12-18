// Render 1200 × 630 Open Graph cards from the same artwork and copy as the catalogue.
import {chromium} from 'playwright-core'
import {readFile,mkdir} from 'node:fs/promises'
import {projects,developerName} from '../shared/projects.ts'
import {introductions} from '../shared/introductions.ts'
import {brand} from '../shared/brand.ts'

const svg=async path=>'data:image/svg+xml;base64,'+(await readFile('public/'+path+'.svg')).toString('base64')
const mark=await svg('brand/mark')
const palette={orbit:'#ffd4b8',tiles:'#ccebd8',wave:'#c5dffa',steps:'#e4d9fa',paw:'#ffe4a4'}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;')
await mkdir('public/share',{recursive:true})
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1200,height:630},javaScriptEnabled:false})
  for(const product of [null,...projects]){
    const key=product?.slug??'home', copy=product&&introductions[key]
    const image=await svg(product?'products-art/'+key:'brand/studio')
    const title=product?product.name:brand.headline.replace('，','，<br><span>')+'</span>'
    await page.setContent(`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><style>
      body{margin:0;color:#faf9ff;min-height:100vh;background:radial-gradient(ellipse at 73% 60%,#66357780,transparent 62%),radial-gradient(ellipse at 16% 85%,#ff57341c,transparent 55%),radial-gradient(#ffffff1f 1px,transparent 1px) 50% 50%/26px 26px,#100e1d;font:24px "Helvetica Neue",Arial,"PingFang SC",sans-serif}
      header,footer{position:absolute;left:70px;display:flex;align-items:center}
      header{top:56px;letter-spacing:-2px;font-size:36px;font-weight:800}header img{margin-right:14px}
      header span{font-weight:400}footer{bottom:52px;font-size:22px;color:#beb9d1}
      section{position:absolute;left:70px;top:50%;transform:translateY(-50%);max-width:635px}
      h1{margin:16px 0;letter-spacing:-.052em;font-size:${product?'59px':'76px'};line-height:1.18}
      h1 span{background:linear-gradient(108deg,#ffbb73,#ff8565,#ff84bc,#b29aff);background-clip:text;color:transparent}
      h2{margin:0;color:#ffb293;font-size:32px;font-weight:600}small{color:#ffad8e;font-weight:600;font-size:24px}
      main{position:absolute;right:48px;top:58px;width:${product?'470px':'555px'};height:514px;display:grid;place-items:center;
        background:${product?palette[product.shape]:'transparent'};border-radius:45px;overflow:hidden}
      main img{width:${product?'590px':'550px'};position:absolute}
    </style><header><img width="55" src="${mark}"/>${brand.name}<span>.com</span></header>
    <main><img src="${image}"/></main><section>${copy?'<small>'+copy.category+'</small>':''}
      <h1>${product?escape(title):title}</h1>${copy?'<h2>'+escape(copy.headline)+'</h2>':''}</section>
      <footer>${developerName}　 /　 APPSBASES.com</footer></html>`)
    await page.screenshot({path:'public/share/'+key+'.png'})
  }
}finally{await browser.close()}
