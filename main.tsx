import {PersonalDesk} from './shared/PersonalDesk'
import {createRoot,hydrateRoot} from 'react-dom/client'
import {Directory} from './shared/Directory'
import {ProductPage} from './shared/ProductPage'
import {projects} from './shared/projects'

const root=document.getElementById('root')!
const product=projects.find(item=>item.slug===root.dataset.product)
const page=product?<ProductPage project={product}/>:<Directory/>
if(!product && new URLSearchParams(location.search).get('view')==='desk')createRoot(root).render(<PersonalDesk/>)
else if(root.firstElementChild)hydrateRoot(root,page)
else createRoot(root).render(page)
