import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {database} from './db.ts'
import {session} from './auth.ts'
import {media,byteRange} from './media.ts'
import type {MediaDesk,Playback} from '../shared/media.ts'
import {inspectSource} from '../shared/media-bookmarks.ts'

test('点播访问范围、上下架、授权续期、设备接力和倒退进度',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  const root=await mkdtemp(join(tmpdir(),'appsbases-library-'))
  t.after(async()=>{await db.close();await rm(root,{recursive:true,force:true})})
  const team=randomUUID(),outside=randomUUID(),asset=randomUUID()
  await mkdir(join(root,team,asset),{recursive:true})
  await writeFile(join(root,team,asset,'asset.json'),JSON.stringify({title:'样片',source:'自制测试',duration:90,captions:true}))
  async function actor(group:string,admin:boolean) {
    const id=randomUUID()
    const cookie=await db.transaction(async sql=>{
      await sql.query("INSERT INTO teams(id,name) VALUES($1,'测试') ON CONFLICT DO NOTHING",[group])
      await sql.query("INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin) VALUES($1,$2,$3,'测试','fixture',$4)",[id,group,id,admin])
      return 'appsbases_session='+await session(sql,id)
    })
    return {id,cookie}
  }
  const admin=await actor(team,true),member=await actor(team,false),other=await actor(team,false),foreign=await actor(outside,true)
  const call=(a:typeof admin,method:string,path:string,body:Record<string,unknown>={})=>media(db,root,method,path,{...body,ownerId:a.id},a.cookie)
  const reject=(p:Promise<unknown>,status:number)=>assert.rejects(p,{status})
  const bookmark={title:'自制片源',url:'HTTPS://MEDIA.EXAMPLE:443/demo.m3u8',hls:true}
  const imported=await Promise.all([call(member,'POST','/bookmarks',bookmark),call(member,'POST','/bookmarks',bookmark)])
  assert.deepEqual(imported.map(r=>(r as {added:boolean}).added).sort(),[false,true])
  const list=async(a:typeof admin)=>((await call(a,'GET','/')) as MediaDesk).bookmarks
  const [saved]=await list(member)
  assert.equal(saved.url,'https://media.example/demo.m3u8')
  assert.equal((await list(admin)).length,0)
  await call(admin,'DELETE','/bookmarks/'+saved.id)
  assert.equal((await list(member)).length,1)
  await reject(call(member,'POST','/bookmarks',{...bookmark,url:bookmark.url+'?signature=temporary'}),400)
  await call(member,'DELETE','/bookmarks/'+saved.id)
  assert.equal((await list(member)).length,0)
  const id=randomUUID(),item='/items/'+id
  const input={id,assetId:asset,title:'测试视频',viewer:member.id,until:null}
  await reject(call(member,'POST','/items',input),403)
  await reject(call(foreign,'POST','/items',input),404)
  await call(admin,'POST','/items',input)
  assert.deepEqual(await call(admin,'POST','/items',input),{id})
  await reject(call(admin,'POST','/items',{...input,title:'另一部影片'}),409)
  assert.equal(((await call(member,'GET','/')) as MediaDesk).items.length,0)
  await reject(call(member,'POST',item+'/play'),403)
  await call(admin,'POST',item+'/play',{preview:true})
  await call(admin,'POST',item+'/publish',{version:1})
  await reject(call(other,'POST',item+'/play'),403)
  await reject(call(foreign,'POST',item+'/play'),404)
  const listId=(await call(member,'POST','/lists',{title:'个人片单'}) as {id:string}).id
  await reject(call(other,'POST','/organize',{item:id,active:true,list:listId}),404)
  await call(member,'POST','/organize',{item:id,active:true,list:listId})
  await call(member,'POST','/organize',{item:id,active:true})
  const personal=await call(member,'GET','/') as MediaDesk
  assert.deepEqual(personal.items[0].lists,[listId])
  assert.equal(personal.items[0].favorite,true)
  assert.equal((await call(admin,'GET','/') as MediaDesk).items[0].favorite,false)
  const first=await call(member,'POST',item+'/play') as Playback
  const save=(lease:string,sequence:number,position:number)=>call(member,'PUT','/leases/'+lease+'/progress',{sequence,position})
  await save(first.id,1,38)
  const second=await call(member,'POST',item+'/play') as Playback
  assert.equal(second.position,38)
  await reject(save(first.id,2,80),409)
  await reject(call(other,'POST','/leases/'+second.id+'/renew'),404)
  await save(second.id,2,57)
  await save(second.id,3,11)
  assert.deepEqual(await save(second.id,2,57),{saved:false})
  assert.equal(((await call(member,'GET','/')) as MediaDesk).items[0].position,11)
  await db.transaction(sql=>sql.query("UPDATE media_leases SET expires_at=now()-interval '1 second' WHERE id=$1",[second.id]))
  await reject(save(second.id,4,20),410)
  await call(member,'POST','/leases/'+second.id+'/renew')
  await save(second.id,4,21)
  await reject(call(admin,'POST',item+'/withdraw',{version:1}),409)
  await call(admin,'POST',item+'/withdraw',{version:2})
  await reject(call(member,'POST','/leases/'+second.id+'/renew'),403)
  await reject(save(second.id,5,22),403)
  await call(admin,'PATCH',item+'/edit',{...input,version:3,until:'2020-01-01T00:00:00.000Z'})
  await reject(call(admin,'POST',item+'/publish',{version:4}),400)
})

test('MP4 请求范围支持开区间和尾部字节',()=>{
  assert.deepEqual(byteRange('bytes=2-7',10),{start:2,end:7})
  assert.deepEqual(byteRange('bytes=2-',10),{start:2,end:9})
  assert.deepEqual(byteRange('bytes=-3',10),{start:7,end:9})
  assert.deepEqual(byteRange('bytes=-30',10),{start:0,end:9})
  assert.deepEqual(byteRange('bytes=9-100',10),{start:9,end:9})
  for(const bad of ['bytes=10-','bytes=-0','bytes=4-2','bytes=0-3,6-9','units=0-3'])assert.equal(byteRange(bad,10),null)
})

test('迁移预览剔除本机文件、临时地址和损坏的老记录',()=>{
  for(const url of ['blob:https://media.example/id','file:///recording.mp4','https://me:pass@media.example/test',
    'https://media.example/video?token=temp','https://media.example/video#fragment','https://app.example/api/media/play/id/video.mp4']){
    assert.ok('reason' in inspectSource({url,title:'本机片源',hls:false}))
  }
  for(const row of [null,1,{}, {url:'https://media.example/video',title:'视频'}])assert.ok('reason' in inspectSource(row))
})
