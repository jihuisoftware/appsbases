export const developerName = '台州集汇软件'

export const projects = [
  { slug: 'orange-agent', access: '项目查询可直接使用 · 托管对话需受邀登录', action: '打开智能体', name: 'ORANGE-AGENT', label: '智能体', shape: 'orbit', summary: '在本机使用模型，或选择几轮历史问答带入托管对话，换设备继续。', source: 'LobeHub', url: 'https://github.com/lobehub/lobehub' },
  { slug: 'orange-streaming', access: '样片可直接播放 · 团队片库需授权', action: '打开播放器', name: 'ORANGE-STREAMING', label: '流媒体', shape: 'wave', summary: '播放样片、收藏本机片源，或登录团队片库接着上次的位置观看。', source: 'hls.js', url: 'https://github.com/video-dev/hls.js' },
  { slug: 'operation-agent', access: '本机可用 · 团队协作需受邀登录', action: '打开运营看板', name: 'OPERATION-AGENT', label: '运营智能体', shape: 'tiles', summary: '把运营任务放上看板，跟踪进度并生成简报。', source: 'Kanboard', url: 'https://kanboard.org/' },
  { slug: 'homepage', access: '作品公开浏览 · 发布需授权', action: '浏览作品', name: 'HOMEPAGE', label: '个人主页', shape: 'steps', summary: '用个人介绍和分类作品集记录正在做的项目。', source: 'al-folio', url: 'https://github.com/alshedivat/al-folio' },
  { slug: 'pet-street', access: '本机可记录 · 受邀账号可跨设备查看', action: '打开宠物街', name: '宠物街', label: '宠物生活', shape: 'paw', summary: '为每只宠物建立档案，记录喂食、玩耍和散步的日常。', source: 'Pawsera', url: 'https://github.com/Nabinji/Pawsera' }
] as const

export type Project = (typeof projects)[number]
