export type MemberAccess={
  id:string,name:string,login:string,admin:boolean,can_edit:boolean,disabled:boolean,
  editorial_role:'none'|'editor'|'publisher',sessions:number,access_version:number
}
export type AdminData={
  actorId:string,team:string,editorial:boolean,members:MemberAccess[],
  invites:{id:string,can_edit:boolean,expires_at:string}[],
  events:{actor:string,subject:string|null,action:string,occurred_at:string}[],
  stats:{tasks:number,complete:number,late:number,works:number,sites:number,media:number,plays:number,feedback:number},
  days:{day:string,changes:number,completed:number}[],
  traffic:{day:string,area:string,opens:number}[]
}
export type Match={kind:string,title:string,detail:string,path:string}
export type SearchResponse={results:Match[],signedIn:boolean}
