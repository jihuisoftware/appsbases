import {renderToString} from 'react-dom/server'
import {introductions} from '../shared/introductions'
import {Directory} from '../shared/Directory'
import {ProductPage} from '../shared/ProductPage'
import {developerName,projects} from '../shared/projects'
import {brand} from '../shared/brand'

export function renderPage(slug:string|undefined,origin:string){
  const project=projects.find(item=>item.slug===slug)
  if(slug && !project)throw Error('未知产品 '+slug)
  const title=project?project.name+' · '+introductions[project.slug].category+' · APPSBASES.com':developerName+' · 产品介绍 · APPSBASES.com'
  const description=project?introductions[project.slug].description:brand.description
  const url=origin+(slug?'/products/'+slug+'/':'/')
  const image=origin+'/share/'+(slug||'home')+'.png'
  const organization={'@type':'Organization',name:developerName,url:origin+'/',logo:origin+'/brand/mark.svg',email:brand.email}
  const schema=project?
    {'@type':'SoftwareApplication',name:project.name,url,description,image,publisher:organization,
      applicationCategory:introductions[project.slug].category,operatingSystem:'Web'}:
    {'@type':'WebSite',name:brand.name,url,description,image,publisher:organization,
      mainEntity:{'@type':'ItemList',itemListElement:projects.map((p,i)=>({'@type':'ListItem',position:i+1,name:p.name,url:origin+'/products/'+p.slug+'/'}))}}
  return {title,description,url,image,json:{'@context':'https://schema.org',...schema},
    markup:renderToString(project?<ProductPage project={project}/>:<Directory/>)}
}
