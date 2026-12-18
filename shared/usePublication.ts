import {useEffect,useState} from 'react'

type Result<T>={path:string,data?:T,error?:string}

// Periodically revalidate public pages, including tabs restored from the back-forward cache.
export function usePublication<T>(path:string){
  const [result,save]=useState<Result<T>>({path})
  const [revision,update]=useState(0)
  useEffect(()=>{
    let current:AbortController|undefined
    async function load(){
      current?.abort()
      const controller=new AbortController()
      current=controller
      try{
        const response=await fetch('/api/publications/'+path,{
          credentials:'omit',cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])
        })
        if(!response.ok)throw Error(response.status===404?'作品已撤回或不存在。':'暂时无法读取公开内容。')
        if(!response.headers.get('Content-Type')?.includes('application/json'))throw Error('请检查站点的 API 服务。')
        const data:T=await response.json()
        if(!controller.signal.aborted)save({path,data})
      }catch(error){
        if(!controller.signal.aborted)save({path,error:error instanceof Error?error.message:'暂时无法读取公开内容。'})
      }
    }
    void load()
    const refresh=()=>{if(!document.hidden)void load()}
    const timer=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('pageshow',refresh)
    return ()=>{
      current?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('pageshow',refresh)
    }
  },[path,revision])
  function reload(){
    save({path})
    update(previous=>previous+1)
  }
  return {...(result.path===path?result:{path}),reload}
}
