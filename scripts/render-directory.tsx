import {renderToString} from 'react-dom/server'
import {introductions} from '../shared/introductions'
import {Directory} from '../shared/Directory'
import {ProductPage} from '../shared/ProductPage'
import {projects} from '../shared/projects'

export function renderPage(slug?:string){
  const project=projects.find(item=>item.slug===slug)
  if(slug && !project)throw Error('未知产品 '+slug)
  const title=project?project.name+' · 产品介绍 · APPSBASES.com':'台州集汇软件 · 产品介绍 · APPSBASES.com'
  const description=project?introductions[project.slug].description:'了解台州集汇软件的五款产品，探索智能对话、影音播放、团队协作、个人网站和宠物照护。'
  return {title,description,markup:renderToString(project?<ProductPage project={project}/>:<Directory/>)}
}
