export const developerName = '台州集汇软件'

export const projects = [
  { slug: 'orange-agent', access: '项目查询可直接使用 · 托管对话需受邀登录', action: '打开智能体', name: 'ORANGE-AGENT', label: '智能体', shape: 'orbit', summary: '围绕文档提问，按主题整理资料与对话。', source: 'LobeHub', url: 'https://github.com/lobehub/lobehub' },
  { slug: 'orange-streaming', access: '多平台直播 · 联系团队咨询接入', action: '咨询直播接入', name: 'ORANGE-STREAMING', label: '多平台直播', shape: 'wave', summary: '多平台同步推流，集中管理直播状态。', source: 'hls.js', url: 'https://github.com/video-dev/hls.js' },
  { slug: 'operation-agent', access: '本机可用 · 团队协作需受邀登录', action: '打开运营看板', name: 'OPERATION-AGENT', label: '运营智能体', shape: 'tiles', summary: '用看板分配任务、跟踪进度，自动生成周报。', source: 'Kanboard', url: 'https://kanboard.org/' },
  { slug: 'homepage', access: '作品公开浏览 · 发布需授权', action: '浏览作品', name: 'HOMEPAGE', label: '个人主页', shape: 'steps', summary: '用一个网址分享你的作品、文章和相册。', source: 'al-folio', url: 'https://github.com/alshedivat/al-folio' },
  { slug: 'pet-street', access: '本机可记录 · 受邀账号可跨设备查看', action: '打开宠物街', name: '宠物街', label: '宠物生活', shape: 'paw', summary: '记录宠物成长，和家人一起安排日常照护。', source: 'Pawsera', url: 'https://github.com/Nabinji/Pawsera' }
] as const

export type Project = (typeof projects)[number]
