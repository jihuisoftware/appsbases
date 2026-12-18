import {useEffect,type RefObject} from 'react'

export function useVideoSource(video:RefObject<HTMLVideoElement|null>,url:string,hls:boolean,attempt:number,fail:()=>void) {
  useEffect(()=>{
    const el=video.current
    if(!el || !url)return
    let active=true
    let player:import('hls.js').default|undefined
    const onError=()=>{if(active)fail()}
    el.addEventListener('error',onError)
    async function load(el:HTMLVideoElement) {
      if(!hls || el.canPlayType('application/vnd.apple.mpegurl')){el.src=url;return}
      const {default:Hls}=await import('hls.js')
      if(!active)return
      if(!Hls.isSupported()){onError();return}
      player=new Hls()
      player.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)onError()})
      player.loadSource(new URL(url,document.baseURI).href)
      player.attachMedia(el)
    }
    void load(el).catch(onError)
    return ()=>{active=false;el.removeEventListener('error',onError);player?.destroy();el.removeAttribute('src');el.load()}
  },[video,url,hls,attempt,fail])
}
