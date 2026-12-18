import {hubs,type HubPage} from './shared/hub'
import {lazy,Suspense} from 'react'
import {countPage} from './shared/countPage'
import {createRoot,hydrateRoot} from 'react-dom/client'
import {Directory} from './shared/Directory'
import {ProductPage} from './shared/ProductPage'
import {projects} from './shared/projects'

const PersonalDesk=lazy(()=>import('./shared/PersonalDesk').then(m=>({default:m.PersonalDesk})))
const Hub=lazy(()=>import('./shared/collaboration/Hub').then(m=>({default:m.Hub})))
const Console=lazy(()=>import('./shared/Admin').then(m=>({default:m.Admin})))
const root=document.getElementById('root')!
const product=projects.find(item=>item.slug===root.dataset.product)
const view=new URLSearchParams(location.search).get('view')
const hub=view && Object.hasOwn(hubs,view)?view as HubPage:null
if(view!=='admin')countPage(product?'product/'+product.slug:view==='desk'||hub?'desk':'portal')
const page=product?<ProductPage project={product}/>:<Directory/>
if(!product && hub)createRoot(root).render(<Suspense fallback={<p>正在打开协作工具…</p>}><Hub view={hub}/></Suspense>)
else if(!product && view==='admin')createRoot(root).render(<Suspense fallback={<p>正在打开后台…</p>}><Console/></Suspense>)
else if(!product && view==='desk')createRoot(root).render(<Suspense fallback={<p>正在打开个人工作台…</p>}><PersonalDesk/></Suspense>)
else if(root.firstElementChild)hydrateRoot(root,page)
else createRoot(root).render(page)
