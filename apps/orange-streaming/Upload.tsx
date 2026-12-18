import {useState} from 'react'
import {apiRequest} from '../../shared/api'
import type {MediaItem} from '../../shared/media'

export function Upload({owner,complete}:{owner:string,complete:(asset:string)=>Promise<void>}){
  const [busy,lock]=useState(false)
  const [percent,progress]=useState(0)
  const [status,tell]=useState('')
  const [error,fail]=useState('')
  async function submit(form:HTMLFormElement){
    lock(true);fail('');progress(0);tell('正在上传视频，请保持页面打开。')
    try{
      const data=new FormData(form)
      const video=data.get('video') as File
      if(video.size>64*1024*1024)throw Error('视频大于 64 MiB')
      const response=await fetch('/api/media/upload',{method:'POST',headers:{'X-Owner-ID':owner},body:data})
      if(!response.ok||!response.body)throw Error((await response.json().catch(()=>({}))).error||'上传失败')
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
      let pending='',asset=''
      while(true){
        const chunk=await reader.read()
        if(chunk.done)break
        const lines=(pending+chunk.value).split('\n')
        pending=lines.pop()!
        for(const line of lines){
          const event=JSON.parse(line)
          if(event.error)throw Error(event.error)
          if(event.asset)asset=event.asset
          progress(event.percent)
          tell(event.percent<55?'转码中':event.percent<70?'生成分片和封面':'生成流畅清晰度')
        }
      }
      if(!asset)throw Error('未收到完整回执，请刷新素材列表')
      form.reset();tell('转码完成。请核对片名与观看权限后保存片目。')
      await complete(asset)
    }catch(e){tell('');fail((e as Error).message)}finally{lock(false)}
  }
  return <details className="panel media-upload"><summary>上传视频与字幕</summary>
    <form onSubmit={e=>{e.preventDefault();void submit(e.currentTarget)}}>
      <label>授权视频（MP4，64 MiB 以内，最长一小时）<input type="file" accept="video/mp4" name="video" disabled={busy} required/></label>
      <label>字幕（可选 WebVTT，2 MiB 以内）<input type="file" accept=".vtt" name="caption" disabled={busy}/></label>
      <label>素材名称<input name="title" required maxLength={140} disabled={busy}/></label>
      <label>来源及授权说明<input name="source" required maxLength={400} disabled={busy}/></label>
      <button disabled={busy} className="primary">上传并转码</button>
      {busy && <progress value={percent} max={100}/>}
      <p role="status">{status} {busy&&percent>0?percent+'%':''}</p>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>
}

export function Subtitles({item,owner,refresh}:{item:MediaItem,owner:string,refresh:()=>Promise<void>}){
  const [error,fail]=useState('')
  async function save(file:File|null){
    try{
      fail('')
      if(file && file.size>300000)throw Error('请使用 300 KB 以内的 WebVTT 文件')
      await apiRequest('/api/media/items/'+item.id+'/subtitles','POST',{version:item.version,ownerId:owner,content:file?await file.text():null})
      await refresh()
    }catch(e){fail((e as Error).message)}
  }
  return <details><summary>管理字幕</summary>
    <label>上传或替换 WebVTT<input type="file" accept=".vtt" onChange={e=>{const file=e.target.files?.[0];if(file)void save(file);e.target.value=''}}/></label>
    {item.captions && <button onClick={()=>{if(confirm('确认移除片目字幕？'))void save(null)}}>移除字幕</button>}
    {error && <p role="alert">{error}</p>}
  </details>
}
