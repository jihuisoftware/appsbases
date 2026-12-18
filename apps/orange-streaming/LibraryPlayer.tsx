import {useCallback,useEffect,useRef,useState} from 'react'
import {ApiError,apiRequest} from '../../shared/api'
import {mediaTime,type MediaItem,type Playback} from '../../shared/media'
import {useVideoSource} from './useVideoSource'

export function LibraryPlayer({item,lease,preview,ownerId,next}:{next?:()=>void,item:MediaItem,lease:Playback,preview:boolean,ownerId:string}) {
  const video=useRef<HTMLVideoElement>(null)
  const position=useRef(lease.position>=item.duration-Math.min(1,item.duration*.02)?0:lease.position)
  const resume=useRef(true)
  const sequence=useRef(0)
  const ready=useRef(false)
  const lastReport=useRef(0)
  const alive=useRef(true)
  const [format,setFormat]=useState<'hls'|'mp4'>('hls')
  const [quality,choose]=useState('master.m3u8')
  const [attempt,retry]=useState(0)
  const [message,setMessage]=useState('')
  const [blocked,setBlocked]=useState(false)
  const [expires,setExpires]=useState(Date.parse(lease.expires_at))
  const [speed,setSpeed]=useState(1)
  const path='/api/media/leases/'+lease.id
  const files='/api/media/play/'+lease.id+'/'
  const fail=useCallback(()=>setMessage('未能播放该格式。可重试或切换 MP4。'),[])
  useVideoSource(video,blocked?'':files+(format==='hls'?quality:'video.mp4'),format==='hls',attempt,fail)
  const report=useCallback((keepalive=false,seconds=video.current?.currentTime)=>{
    if(!ready.current || seconds===undefined || !Number.isFinite(seconds))return
    position.current=seconds
    if(preview)return
    const sent=++sequence.current
    void fetch(path+'/progress',{method:'PUT',credentials:'same-origin',keepalive,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({ownerId,sequence:sent,position:position.current})
    }).then(async r=>{
      if(!alive.current || r.ok || sent!==sequence.current)return
      if([401,403,404,409,410].includes(r.status)){
        const data=await r.json().catch(()=>({}))
        if(alive.current){ready.current=false;setBlocked(true);setMessage(data.error || '请重新验证观看权限')}
      } else setMessage('播放进度暂未同步')
    }).catch(()=>{if(alive.current)setMessage('网络暂不可用，播放进度将在下次上报时重试')})
  },[path,ownerId,preview])
  useEffect(()=>{
    alive.current=true
    const leave=()=>report(true)
    const hide=()=>{if(document.hidden)leave()}
    window.addEventListener('pagehide',leave)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('pagehide',leave)
      alive.current=false
      report(true,position.current)
    }
  },[report])
  useEffect(()=>{
    if(blocked)return
    let active=true
    const expiry=setTimeout(()=>{ready.current=false;setBlocked(true);setMessage('观看授权已到期，请重新验证')},Math.max(0,expires-Date.now()))
    let timer:ReturnType<typeof setTimeout>
    async function renew() {
      try {
        const result=await apiRequest<{expires_at:string}>(path+'/renew','POST',{ownerId})
        if(active)setExpires(Date.parse(result.expires_at))
      } catch(e) {
        if(!active)return
        if(e instanceof ApiError && [401,403,404,409,410].includes(e.status)){
          ready.current=false;setBlocked(true);setMessage(e.message)
        } else timer=setTimeout(()=>void renew(),5000)
      }
    }
    // For a rights window shorter than a lease, let the server-enforced expiry arrive.
    if(expires-Date.now()>30000)timer=setTimeout(()=>void renew(),expires-Date.now()-25000)
    return ()=>{active=false;clearTimeout(expiry);clearTimeout(timer)}
  },[expires,blocked,path,ownerId])
  return <section className="panel screening"><div className="section-row"><h2>{item.title}</h2><span>{preview?'管理预览':'授权点播'}</span></div>
    <video poster={item.variants&&!blocked?files+'poster.jpg':undefined} ref={video} controls playsInline preload="metadata" aria-label={item.title} onLoadedMetadata={()=>{
      const el=video.current!
      if(blocked)return
      el.currentTime=Math.min(position.current,Number.isFinite(el.duration)?el.duration:item.duration)
      el.playbackRate=speed;ready.current=true
      if(resume.current)void el.play().catch(()=>{})
      resume.current=false
    }} onTimeUpdate={event=>{
      if(!ready.current)return
      position.current=event.currentTarget.currentTime
      if(Date.now()-lastReport.current>5000){lastReport.current=Date.now();report()}
    }}
      onPause={()=>report()} onSeeked={()=>report()} onEnded={()=>{report();next?.()}}>
      {item.captions && !blocked && <track kind="captions" label="字幕" src={files+'captions.vtt'}/>}
    </video>
    <div className="controls"><label className="inline">格式<select value={format} disabled={blocked} onChange={e=>{
      resume.current=!video.current?.paused;report();ready.current=false;setFormat(e.target.value as 'hls'|'mp4');setMessage('')
    }}><option value="hls">HLS</option><option value="mp4">MP4</option></select></label>
    {format==='hls' && item.variants && <label className="inline">清晰度<select disabled={blocked} value={quality} onChange={e=>{
      resume.current=!video.current?.paused;report();ready.current=false;choose(e.target.value);setMessage('')
    }}><option value="master.m3u8">自动</option><option value="stream.m3u8">高清</option><option value="low.m3u8">流畅</option></select></label>}
    {next && <button disabled={blocked} onClick={next}>下一部</button>}
    <label className="inline">倍速<select value={speed} onChange={e=>{const s=Number(e.target.value);setSpeed(s);if(video.current)video.current.playbackRate=s}}>
      {[.5,1,1.25,1.5,2].map(s=><option key={s} value={s}>{s}×</option>)}</select></label></div>
    <p>{mediaTime(item.duration)} · {item.source}</p>
    {message && <p role="status">{message} {!blocked && <button onClick={()=>{report();ready.current=false;setMessage('');retry(n=>n+1)}}>重试播放</button>}</p>}
    {blocked && <p>可在片目列表重新打开仍获授权的视频。</p>}
  </section>
}
