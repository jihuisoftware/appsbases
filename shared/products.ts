export const themes=['薄荷','杏桃','夜空'] as const
export type Article={id:string,title:string,body:string,category:string,tags:string}
export type SiteContent={
  layout?:Layout,name:string,bio:string,theme:string,links:string[],avatar:string,banner:string,
  articles:Article[],photos:{caption:string,image:string}[]
}
export type GuestNote={id:string,name:string,subject:string,content:string,approved:boolean}
export type PublicSite={handle:string,live:SiteContent,published:number,messages:GuestNote[],works:{id:string,title:string,summary:string}[]}
export type SiteDraft={owner:string,handle:string,version:number,published:number|null,views:string,draft:SiteContent}
export type SiteDesk={user:{id:string,display_name:string,editorial_role:string},mine?:SiteDraft,queue:Omit<SiteDraft,'draft'>[],messages:GuestNote[]}
export const careKinds=['体重','疫苗','驱虫','健康','消费','提醒'] as const
export type CareItem={id:string,kind:string,day:string,amount:number|null,note:string,done:boolean,author:string,name:string}
export type CareDesk={
  actorId:string,owner:boolean,pet:{name:string,birthday:string,breed:string,care_version:number},items:CareItem[],
  members:{id:string,name:string,granted:boolean}[],album:{id:string,day:string,version:number}[],
  page?:{id:string,nickname:string,intro:string,visible:boolean}
}
export type PetPost={id:string,content:string,created_at:string,photo:string|null,liked:boolean,likes:number,
  replies:{id:string,name:string,content:string,mine:boolean}[]}
export type PetPage={id:string,nickname:string,intro:string,following:boolean,mine:boolean,posts:PetPost[]}

export const blocks={links:'社交链接',photos:'相册',works:'公开作品',articles:'文章'}
export type Block=keyof typeof blocks
export type Layout={
  order:Block[],hidden:Block[],center:boolean,serif:boolean,columns:number,cover:'wide'|'tall'
}
export const initialLayout:Layout={order:['links','photos','works','articles'],hidden:[],center:false,serif:false,columns:3,cover:'wide'}
