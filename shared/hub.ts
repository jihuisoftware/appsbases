export const hubs={files:'文件中心',messages:'站内消息',calendar:'日历日程',gantt:'项目甘特图'}
export type HubPage=keyof typeof hubs
export type Profile={id:string,name:string,canEdit:boolean,team:string,members:{id:string,name:string}[],unread:Record<string,number>}
export type Entry={id:string,owner:string,name:string,title:string,folder:string,shared:boolean,version:number,size:number,created_at:string}
export type ChatMessage={seq:string,id:string,sender:string,name:string,content:string,sent_at:string,recalled:boolean,attachment:string|null,file_name:string|null}
export type Appointment={id:string,owner:string,name:string,title:string,note:string,shared:boolean,starts:string,ends:string,version:number}
export type CalendarData={actorId:string,events:Appointment[],tasks:{id:string,title:string,due:string,stage:string}[],reminders:{id:string,name:string,day:string,note:string}[]}
export const fileLimit=10*1024*1024
export const quota=100*1024*1024
export function shift(day:string,n:number){
  const date=new Date(day+'T00:00:00Z')
  date.setUTCDate(date.getUTCDate()+n)
  return date.toISOString().slice(0,10)
}
export function localTime(iso:string){
  return new Date(Date.parse(iso)+8*3600000).toISOString().slice(0,16)
}
