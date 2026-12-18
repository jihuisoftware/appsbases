import {requireValue} from './auth.ts'

export function validatedImage(value:unknown) {
  requireValue(typeof value==='string' && value.length<360000 && /^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(value),400,'请选择 256 KiB 以内的 PNG 或 JPEG 图片')
  const [header,content]=value.split(',')
  const bytes=Buffer.from(content,'base64')
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  const jpeg=bytes[0]===255 && bytes[1]===216 && bytes[2]===255
  requireValue(bytes.length<=262144 && (header==='data:image/png;base64' ? png : jpeg),400,'图片类型或大小无效')
  return value
}
