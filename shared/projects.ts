export const developerName = '台州集汇软件'

export const projects = [
  { slug: 'orange-agent', access: '项目查询可直接使用 · 托管对话需受邀登录', action: '打开智能体', name: 'ORANGE-AGENT', label: '智能体', shape: 'orbit', summary: '围绕文档提问，按主题保存和回顾对话。', source: 'LobeHub', url: 'https://github.com/lobehub/lobehub' },
  { slug: 'orange-streaming', access: '样片可直接播放 · 团队片库需授权', action: '打开播放器', name: 'ORANGE-STREAMING', label: '流媒体', shape: 'wave', summary: '整理视频和片单，换台设备也能接着看。', source: 'hls.js', url: 'https://github.com/video-dev/hls.js' },
  { slug: 'operation-agent', access: '本机可用 · 团队协作需受邀登录', action: '打开运营看板', name: 'OPERATION-AGENT', label: '运营智能体', shape: 'tiles', summary: '用看板分配任务、跟踪进度，自动生成周报。', source: 'Kanboard', url: 'https://kanboard.org/' },
  { slug: 'homepage', access: '作品公开浏览 · 发布需授权', action: '浏览作品', name: 'HOMEPAGE', label: '个人主页', shape: 'steps', summary: '用一个个人网站分享作品、文章和相册。', source: 'al-folio', url: 'https://github.com/alshedivat/al-folio' },
  { slug: 'pet-street', access: '本机可记录 · 受邀账号可跨设备查看', action: '打开宠物街', name: '宠物街', label: '宠物生活', shape: 'paw', summary: '记录宠物成长，和家人一起安排日常照护。', source: 'Pawsera', url: 'https://github.com/Nabinji/Pawsera' }
] as const

export type Project = (typeof projects)[number]
