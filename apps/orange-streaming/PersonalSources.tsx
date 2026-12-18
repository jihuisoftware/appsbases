import {useCallback,useRef,useState} from 'react'
import {apiRequest} from '../../shared/api'
import {inspectSource,type AccountBookmark,type SourceBookmark} from '../../shared/media-bookmarks'
import type {MediaDesk} from '../../shared/media'
import {useSaved} from '../../shared/storage'
import {useVideoSource} from './useVideoSource'

export function BookmarkPlayer({source}:{source:AccountBookmark}) {
  const video=useRef<HTMLVideoElement>(null)
  const [failed,setFailed]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const fail=useCallback(()=>setFailed(true),[])
  useVideoSource(video,source.url,source.hls,attempt,fail)
  return <section className="panel screening"><h2>{source.title}</h2>
    <video ref={video} controls playsInline aria-label={source.title}/>
    <p>个人片源 · {new URL(source.url).host}</p>
    {failed && <p role="alert">片源加载失败，请检查来源站点和播放格式。
      <button onClick={()=>{setFailed(false);setAttempt(n=>n+1)}}>重试播放</button></p>}
  </section>
}

type Props={desk:MediaDesk,busy:boolean,run:(action:()=>Promise<void>)=>Promise<void>,reload:()=>Promise<void>,play:(source:AccountBookmark)=>void}
export function PersonalSources({desk,busy,run,reload,play}:Props) {
  const [local]=useSaved<unknown>('streaming.sources',[])
  const [lastSelected]=useSaved('streaming.selected','')
  const [preview,setPreview]=useState<ReturnType<typeof inspectSource>[]|null>(null)
  const [selected,setSelected]=useState<Set<number>>(new Set())
  const [result,setResult]=useState('')
  const ownerId=desk.user.id
  function open() {
    const existing=new Set(desk.bookmarks.map(key))
    const rows=(Array.isArray(local)?local:[local]).map(inspectSource).map(row=>{
      if(!('source' in row))return row
      const id=key(row.source)
      if(existing.has(id))return {title:row.title,domain:row.domain,reason:'此片源已收藏或在本次清单中重复'}
      existing.add(id)
      return row
    })
    if(lastSelected==='local-file')rows.push({title:'上次打开的本机文件',domain:'',reason:'需在本机重新选择'})
    setPreview(rows);setSelected(new Set());setResult('')
  }
  function key(source:SourceBookmark){return JSON.stringify([source.url,source.hls])}
  async function save() {
    if(!preview)return
    let added=0,existing=0
    for(const index of selected) {
      const row=preview[index]
      if(!row || !('source' in row))continue
      const patch=await apiRequest<{added:boolean}>('/api/media/bookmarks','POST',{ownerId,...row.source})
      if(patch.added)added++;else existing++
      setResult('已新增 '+added+' 条，已有 '+existing+' 条。')
    }
    await reload()
    setPreview(null)
  }
  return <section className="panel separated"><div className="section-row"><h3>我的片源收藏</h3>
    <button disabled={busy} onClick={open}>导入本机片源</button></div>
    {preview && <fieldset disabled={busy}><legend>导入到 {desk.user.name} 的个人收藏</legend>
      {preview.length===0 && <p>此浏览器暂无本机片源。可先在“样片与本机播放”中收藏网络片源。</p>}
      {preview.map((row,i)=><div key={i}>{'source' in row?<label>
        <input type="checkbox" checked={selected.has(i)} onChange={e=>{
          const checked=e.target.checked
          setSelected(old=>{const next=new Set(old);if(checked)next.add(i);else next.delete(i);return next})
        }}/> {row.title} · {row.domain} · {row.source.hls?'HLS':'视频'}</label>
        :<p>{row.title} {row.domain} · 跳过，{row.reason}</p>}</div>)}
      <div className="controls"><button disabled={!selected.size} onClick={()=>void run(save)}>确认导入（{selected.size}）</button>
        <button onClick={()=>setPreview(null)}>取消</button></div></fieldset>}
    {result && <p role="status">{result}</p>}
    {!desk.bookmarks.length && !preview && <p>当前账号暂无收藏。</p>}
    {desk.bookmarks.map(source=><div className="source-row" key={source.id}>
      <button disabled={busy} onClick={()=>play(source)}>{source.title} · {new URL(source.url).host}</button>
      <button disabled={busy} aria-label={'移除收藏 '+source.title} onClick={()=>void run(async()=>{
        await apiRequest('/api/media/bookmarks/'+source.id,'DELETE',{ownerId});await reload()
      })}>移除</button></div>)}
  </section>
}
