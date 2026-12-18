import {lazy,Suspense} from 'react'
import {createRoot,hydrateRoot} from 'react-dom/client'
import {Directory} from './shared/Directory'
import {ProductPage} from './shared/ProductPage'
import {projects} from './shared/projects'
import {hubs,type HubPage} from './shared/hub'
import {countPage} from './shared/countPage'

const root=document.getElementById('root')!
const product=projects.find(item=>item.slug===root.dataset.product)
const view=new URLSearchParams(location.search).get('view')
const hub=view && Object.hasOwn(hubs,view)?view as HubPage:null

function renderPublic(){
  const page=product?<ProductPage project={product}/>:<Directory/>
  if(root.firstElementChild)hydrateRoot(root,page)
  else createRoot(root).render(page)
}

if(import.meta.env.MODE==='showcase')renderPublic()
else{
  if(view!=='admin')countPage(product?'product/'+product.slug:view==='desk'||hub?'desk':'portal')
  if(!product && (hub||view==='admin'||view==='desk')){
    const Hub=lazy(()=>import('./shared/collaboration/Hub').then(m=>({default:m.Hub})))
    const Admin=lazy(()=>import('./shared/Admin').then(m=>({default:m.Admin})))
    const PersonalDesk=lazy(()=>import('./shared/PersonalDesk').then(m=>({default:m.PersonalDesk})))
    createRoot(root).render(<Suspense fallback={<p>正在打开工作台…</p>}>
      {hub?<Hub view={hub}/>:view==='admin'?<Admin/>:<PersonalDesk/>}
    </Suspense>)
  }else renderPublic()
}
