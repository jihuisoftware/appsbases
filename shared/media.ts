import type {AccountBookmark} from './media-bookmarks.ts'
export type MediaAsset={id:string,title:string,source:string,duration:number,captions:boolean}
export type MediaItem=MediaAsset & {asset_id:string,version:number,published:boolean,viewer:string|null,until:string|null,position:number}
export type MediaDesk={user:{id:string,team_id:string,name:string,admin:boolean},items:MediaItem[],assets:MediaAsset[],members:{id:string,name:string}[],bookmarks:AccountBookmark[]}
export type Playback={id:string,position:number,expires_at:string}

export function mediaTime(value:number) {
  const seconds=Math.max(0,Math.floor(value))
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}
