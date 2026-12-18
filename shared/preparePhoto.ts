const uploadLimit=256*1024
const fileLimit=12*1024*1024

function dataUrl(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(Error('照片读取失败，请重新选择'))
    reader.readAsDataURL(blob)
  })
}

function encode(canvas:HTMLCanvasElement,quality:number):Promise<Blob>{
  return new Promise((resolve,reject)=>{
    canvas.toBlob(blob=>{
      if(blob && blob.type==='image/jpeg')resolve(blob)
      else reject(Error('无法生成照片副本，请选择更小的图片'))
    },'image/jpeg',quality)
  })
}

export async function preparePhoto(file:File,avatar:boolean,redraw=false){
  if(!file.size || file.size>fileLimit || !['image/png','image/jpeg'].includes(file.type)){
    throw Error('请选择 12 MiB 以内的 PNG 或 JPEG 图片')
  }
  if(!redraw && file.size<=uploadLimit)return {url:await dataUrl(file),compressed:false}
  if(!window.createImageBitmap)throw Error('此浏览器无法压缩照片，请选择 256 KiB 以内的图片')
  const bitmap=await window.createImageBitmap(file).catch(()=>{throw Error('无法读取照片，请检查文件格式')})
  try{
    const canvas=document.createElement('canvas')
    const context=canvas.getContext('2d')
    if(!context)throw Error('无法处理照片，请选择 256 KiB 以内的图片')
    // Redraw from the original at each size to avoid accumulating resampling artifacts.
    for(const limit of avatar?[640,480,320]:[1600,1280,960,640,400]){
      const scale=Math.min(1,limit/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      context.fillStyle='white'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(bitmap,0,0,canvas.width,canvas.height)
      for(const quality of [.86,.7]){
        const blob=await encode(canvas,quality)
        if(blob.size<=uploadLimit)return {url:await dataUrl(blob),compressed:true}
      }
    }
    throw Error('压缩后仍超过 256 KiB，请选择更小的图片')
  }finally{bitmap.close()}
}
