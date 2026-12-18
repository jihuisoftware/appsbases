import {renderToString} from 'react-dom/server'
import {Directory} from '../shared/Directory'
import {ProductPage} from '../shared/ProductPage'
import {projects} from '../shared/projects'

export function renderPage(slug?:string){
  const project=projects.find(item=>item.slug===slug)
  if(slug && !project)throw Error('未知产品 '+slug)
  const title=project?project.name+' · 产品介绍 · APPSBASES.com':'APPSBASES.com · 项目目录'
  const description=project?.summary??'台州集汇软件的产品入口。体验运营看板示例，访问智能体、流媒体、团队协作、个人主页和宠物街。'
  return {title,description,markup:renderToString(project?<ProductPage project={project}/>:<Directory/>)}
}
