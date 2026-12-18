import {brand} from '../../shared/brand'
import {MediaLibrary} from './MediaLibrary'
import {useVideoSource} from './useVideoSource'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Workspace, inDirectory } from '../../shared/ui'
import { useSaved } from '../../shared/storage'

type Source = { id:string, title:string, url:string, hls:boolean }
const media = (inDirectory ? '../../' : './') + 'media/'
const samples: Source[] = [
  {id:'wave-hls', title:'波形习作 · HLS', url:media + 'wave.m3u8', hls:true},
  {id:'wave-mp4', title:'波形习作 · MP4', url:media + 'wave.mp4', hls:false}
]

function Player() {
  const [saved, save] = useSaved<Source[]>('streaming.sources', [])
  const [selected, choose] = useSaved('streaming.selected', samples[0].id)
  const [file, setFile] = useState<Source | null>(null)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [format, setFormat] = useState('auto')
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [attempt, retry] = useState(0)
  const [speed, setSpeed] = useState(1)
  const sources = [...samples, ...saved]
  const source = file ?? sources.find(s => s.id === selected) ?? samples[0]
  const video = useRef<HTMLVideoElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const needsFile = selected === 'local-file' && !file
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])
  const fail=useCallback(()=>setError('播放失败，请检查视频地址、格式和跨域设置。'),[])
  useEffect(()=>setError(''),[source.url,source.hls,attempt])
  useVideoSource(video,source.url,source.hls,attempt,fail)

  function add(e: React.FormEvent) {
    e.preventDefault()
    let value: URL
    try { value = new URL(url.trim()); if (!['http:', 'https:'].includes(value.protocol)) throw Error() }
    catch { setFormError('请输入完整的 HTTP 或 HTTPS 视频地址。'); return }
    const hls = format === 'hls' || (format === 'auto' && /\.m3u8$/i.test(value.pathname))
    if(saved.some(s=>s.url===value.href && s.hls===hls)){setFormError('这条片源已在播放列表中');return}
    const item = {id:crypto.randomUUID(), title:title.trim() || value.pathname.split('/').pop() || value.hostname, url:value.href, hls}
    save(all => [...all, item]); choose(() => item.id); setFile(null); setUrl(''); setTitle(''); setFormError('')
  }
  return <div className="split video-layout">
    <section className="panel screening"><div className="section-row"><h2>放映室</h2><span>{source.hls ? 'HLS' : 'VIDEO'}</span></div>
      {needsFile && <p role="status">上次打开的是本机文件。请重新选择文件，或播放下方样片。</p>}
      <video ref={video} controls playsInline preload="auto" aria-label={source.title} onLoadedMetadata={() => { if (video.current) video.current.playbackRate = speed }}/>
      <div className="section-row"><h3>{source.title}</h3><label className="inline">倍速<select value={speed} onChange={e => { const n = Number(e.target.value); setSpeed(n); if (video.current) video.current.playbackRate = n }}>{[0.5,1,1.25,1.5,2].map(n => <option key={n} value={n}>{n}×</option>)}</select></label></div>
      {error && <div role="alert">{error} <button onClick={() => retry(n => n + 1)}>重试</button></div>}
    </section>
    <aside className="panel"><h2>播放列表</h2><div className="items">{[...sources, ...(file ? [file] : [])].map(s =>
      <div className="source-row" key={s.id}><button className={'item ' + (s.id === source.id ? 'active' : '')} onClick={() => { if (s.id !== file?.id) {setFile(null); choose(() => s.id)} }}>{s.title}</button>
      {saved.some(v => v.id === s.id) && <button aria-label={'移除 ' + s.title} onClick={() => save(all => all.filter(v => v.id !== s.id))}>移除</button>}</div>)}</div>
      <button onClick={() => fileInput.current?.click()}>打开本地视频</button><input hidden ref={fileInput} type="file" accept="video/*" onChange={e => {
        const chosen = e.target.files?.[0]; if (chosen) {setFile({id:'local-file', title:chosen.name, url:URL.createObjectURL(chosen), hls:false});choose(()=>'local-file')} e.target.value=''
      }}/>
      <form className="separated" onSubmit={add}><h3>收藏网络片源</h3>
        <label>视频地址<input type="url" required value={url} placeholder="https://…" onChange={e => setUrl(e.target.value)}/></label>
        <label>名称（可选）<input value={title} onChange={e => setTitle(e.target.value)}/></label>
        <label>片源格式<select value={format} onChange={e => setFormat(e.target.value)}><option value="auto">按扩展名识别</option><option value="hls">HLS</option><option value="video">普通视频</option></select></label>
        <button className="primary">加入播放列表</button>{formError && <p role="alert">{formError}</p>}
      </form></aside></div>
}
function Streaming() {
  const library=new URLSearchParams(location.search).get('view')==='library'
  return <Workspace slug="orange-streaming"><nav className="controls" aria-label="播放范围">
    <a className="button" aria-current={library?undefined:'page'} href="?view=local">样片与本机播放</a>
    <a className="button" aria-current={library?'page':undefined} href="?view=library">团队媒体库</a>
  </nav>{library?<MediaLibrary/>:<Player/>}</Workspace>
}
// Keep explicit legacy media URLs available to existing teams.
const view=new URLSearchParams(location.search).get('view')
if(view==='local'||view==='library')createRoot(document.getElementById('root')!).render(<Streaming/>)
else if(inDirectory)location.replace('../../products/orange-streaming/')
else createRoot(document.getElementById('root')!).render(<Workspace slug="orange-streaming">
  <section className="panel"><h2>多平台推流与直播管理</h2>
    <p>面向主播与直播运营团队，围绕同一场直播安排各平台的推流与现场协作。</p>
    <a className="text-link" href={'mailto:'+brand.email}>咨询直播接入</a>
  </section>
</Workspace>)
