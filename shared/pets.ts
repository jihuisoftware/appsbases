export const activities = ['喂食','散步','玩耍','其他'] as const
export const species = ['猫','狗','兔','鸟','其他'] as const
export type LegacyEntry = {id:string,activity:string,note:string,time:string}
export type LegacyPet = {id:string,name:string,species:string,entries:LegacyEntry[]}
export type PetProfile = {id:string,name:string,species:string,created_at:string,version:number,has_avatar:boolean}
export type PetEntry = {id:string,activity:string,note:string,occurred_at:string,created_at:string,zone:string,has_photo:boolean,version:number}
export type PetFilters = {activity:string,from:string,until:string}

export function validInstant(value:unknown):value is string {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || value.startsWith('0000')) return false
  const time=new Date(value)
  return Number.isFinite(time.valueOf()) && time.toISOString()===value
}

export function localInput(time=new Date()) {
  return new Date(time.getTime()-time.getTimezoneOffset()*60000).toISOString().slice(0,16)
}

export function entryFilters(activity:string, start:string, end:string):PetFilters {
  const from=start ? new Date(start+'T00:00:00') : null
  const until=end ? new Date(end+'T00:00:00') : null
  if (until) until.setDate(until.getDate()+1)
  if (from && until && from>=until) throw Error('结束日期须等于或晚于开始日期')
  return {activity,from:from?.toISOString() ?? '',until:until?.toISOString() ?? ''}
}
