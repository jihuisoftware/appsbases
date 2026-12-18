import {lazy,Suspense} from 'react'
import {countPage} from './shared/SiteTools'
import {PersonalDesk} from './shared/PersonalDesk'
import {createRoot,hydrateRoot} from 'react-dom/client'
import {Directory} from './shared/Directory'
import {ProductPage} from './shared/ProductPage'
import {projects} from './shared/projects'

const Console=lazy(()=>import('./shared/Admin').then(m=>({default:m.Admin})))
const root=document.getElementById('root')!
const product=projects.find(item=>item.slug===root.dataset.product)
const view=new URLSearchParams(location.search).get('view')
if(view!=='admin')countPage(product?'product/'+product.slug:view==='desk'?'desk':'portal')
const page=product?<ProductPage project={product}/>:<Directory/>
if(!product && view==='admin')createRoot(root).render(<Suspense fallback={<p>正在打开后台…</p>}><Console/></Suspense>)
else if(!product && view==='desk')createRoot(root).render(<PersonalDesk/>)
else if(root.firstElementChild)hydrateRoot(root,page)
else createRoot(root).render(page)
