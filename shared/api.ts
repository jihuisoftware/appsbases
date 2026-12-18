export class ApiError extends Error {
  status = 0
  latest?:unknown
}

function checkedPayload<T>(status:number,contentType:string|null,payload:unknown):T {
  if(status<200 || status>=300){
    const details=payload as {error?:string,latest?:unknown}|null
    const error=new ApiError(details?.error||'服务暂时不可用，请稍后重试')
    error.status=status
    error.latest=details?.latest
    throw error
  }
  if(!contentType?.includes('application/json'))throw Error('当前站点需要连接 API 服务')
  return payload as T
}

export async function apiRequest<T>(path:string, method = 'GET', body?:object): Promise<T> {
  const response = await fetch(path, {
    method, credentials:'same-origin', cache:'no-store',
    headers:body ? {'Content-Type':'application/json'} : undefined,
    body:body ? JSON.stringify(body) : undefined
  })
  return checkedPayload<T>(response.status,response.headers.get('Content-Type'),await response.json().catch(()=>({})))
}

// XMLHttpRequest exposes upload progress separately from the server's acknowledgement.
export function uploadJson<T>(path:string,method:'PATCH'|'PUT',body:object,progress:(percent:number)=>void){
  return new Promise<T>((resolve,reject)=>{
    const request=new XMLHttpRequest()
    request.open(method,path)
    request.timeout=60000
    request.responseType='json'
    request.setRequestHeader('Content-Type','application/json')
    request.upload.onprogress=event=>{
      if(event.lengthComputable && event.total)progress(Math.floor(100*event.loaded/event.total))
    }
    request.onload=()=>{
      try{
        const result=checkedPayload<T>(request.status,request.getResponseHeader('Content-Type'),request.response)
        if(!result)throw Error('未收到上传确认，请重试')
        resolve(result)
      }catch(error){reject(error)}
    }
    request.onerror=request.ontimeout=request.onabort=()=>reject(Error('图片传输中断，请重试'))
    request.send(JSON.stringify(body))
  })
}
