import {requireValue} from './auth.ts'
export type Body=Record<string,unknown>
export function id(value:unknown):string{
  requireValue(typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value),400,'编号无效')
  return value
}
export function text(value:unknown,max:number,optional=false):string{
  requireValue(typeof value==='string' && (optional||value.trim()) && value.length<=max && !/[\u0000\uD800-\uDFFF]/u.test(value),400,'文字内容或长度无效')
  return value.trim()
}
export function day(value:unknown){
  const date=text(value,10)
  const parsed=new Date(date)
  requireValue(/^[1-9]\d{3}-\d\d-\d\d$/.test(date) && Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(date),400,'日期无效')
  return date
}
