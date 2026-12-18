export type WorkText={
  title:string
  summary:string
  body:string
  category:string
  experience:string
  cover_alt:string
  cover_credit:string
}
export type PublishedWork=WorkText & {id:string,version:number,has_cover:boolean}

export function sharePath(id:string){
  return '/works/'+encodeURIComponent(id)
}

export function coverPath(id:string,version:number){
  return '/api/publications/'+encodeURIComponent(id)+'/cover/'+version
}
