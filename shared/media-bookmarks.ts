export type SourceBookmark = {title:string,url:string,hls:boolean}
export type AccountBookmark = SourceBookmark & {id:string}
type Candidate = {title:string,domain:string} & ({source:SourceBookmark}|{reason:string})

export function inspectSource(input:unknown):Candidate {
  const raw = input && typeof input==='object' ? input as Record<string,unknown> : {}
  const title = typeof raw.title==='string' ? raw.title.trim() : ''
  const label = title || '未命名片源'
  let url:URL
  try {
    if(typeof raw.url!=='string')throw Error()
    url=new URL(raw.url)
  } catch {return {title:label,domain:'',reason:'没有可迁移的网络地址'}}
  const domain = url.host
  const skip = (reason:string)=>({title:label,domain,reason})
  if(!['http:','https:'].includes(url.protocol))return skip('本机文件或临时地址')
  if(url.username || url.password || url.search || url.hash || /\/api\/media\/play\//i.test(url.pathname))
    return skip('含凭证、查询参数、片段或临时播放路径')
  if(!title || title.length>140 || title.includes('\0') || url.href.length>1800 || typeof raw.hls!=='boolean')
    return skip('名称、格式或地址长度无效')
  return {title,domain,source:{title,url:url.href,hls:raw.hls}}
}
