import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {database} from './db.ts'
import {session} from './auth.ts'
import {pets,PetConflict} from './pets.ts'
import type {PetEntry,PetProfile} from '../shared/pets.ts'

test('私人宠物日常、补录、跨会话隔离、照片与有时限的筛选快照',async t=>{
  const db=await database(undefined,process.env.APPSBASES_TEST_DATABASE_URL)
  t.after(()=>db.close())
  const owner=randomUUID(),admin=randomUUID(),team=randomUUID()
  const [a,b,other]=await db.transaction(async sql=>{
    await sql.query('INSERT INTO teams(id,name) VALUES($1,$2)',[team,'同团队'])
    for (const id of [owner,admin]) await sql.query(`INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin)
      VALUES($1,$2,$3,$3,'fixture',$4)`,[id,team,id,id===admin])
    return Promise.all([owner,owner,admin].map(async id=>'appsbases_session='+await session(sql,id)))
  })
  const call=(method:string,path:string,body:Record<string,unknown>={},cookie=a)=>pets(db,method,path,method==='GET'?body:{ownerId:cookie===other?admin:owner,...body},cookie)
  const reject=(p:Promise<unknown>,status:number)=>assert.rejects(p,{status})
  const pet=randomUUID(),second=randomUUID(),path='/'+pet+'/entries'
  await reject(call('GET','/',{},''),401)
  for (const id of [pet,second]) await call('POST','/',{id,name:'团子',species:'猫'})
  assert.equal(((await call('GET','/',{},other)).data as {pets:unknown[]}).pets.length,0)
  const entry={id:randomUUID(),time:'2026-11-01T12:04:00.000Z',zone:'Asia/Shanghai',activity:'喂食',note:'测试备注'}
  await reject(call('POST',path,entry,other),404)
  await reject(call('POST',path,{...entry,ownerId:admin}),409)
  const writes=await Promise.all([call('POST',path,entry,a),call('POST',path,entry,b)])
  assert.deepEqual(writes.map(r=>(r.data as {created:boolean}).created).sort(),[false,true])
  await reject(call('POST',path,{...entry,note:'改写'}),409)
  await reject(call('POST',path,{...entry,time:'2026-02-30T12:04:00.000Z'}),400)
  await call('POST',path,{...entry,id:randomUUID(),activity:'玩耍',time:'2026-10-01T00:00:00.000Z'})
  const rows=async(p:string,body:Record<string,unknown>={})=>(await call('GET',p,body,b)).data as {entries:{id:string,occurred_at:Date,has_photo:boolean}[],more:boolean}
  assert.equal((await rows('/'+second+'/entries')).entries.length,0)
  assert.equal((await rows(path)).entries[0].id,entry.id)
  const selection={activity:'喂食',from:'2026-11-01T00:00:00.000Z',until:'2026-11-02T00:00:00.000Z'}
  const photo=path+'/'+entry.id+'/photo'
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAioAAAAASUVORK5CYII='
  await reject(call('PUT',photo,{photo:'data:image/png;base64,AAAA'}),400)
  assert.equal((await rows(path,selection)).entries[0].has_photo,false)
  await call('PUT',photo,{photo:png})
  await call('PUT',photo,{photo:png},b)
  assert.equal((await call('GET',photo,{},b)).binary?.type,'image/png')
  for (const route of [path,photo]) await reject(call('GET',route,{},other),404)
  const exports='/'+pet+'/exports'
  await reject(call('POST',exports,{photos:true},other),404)
  const report=(await call('POST',exports,{...selection,photos:true})).data as {id:string,count:number}
  assert.equal(report.count,1)
  await call('POST',path,{...entry,id:randomUUID()})
  const download='/exports/'+report.id
  await reject(call('GET',download,{},other),404)
  const snapshot=(await call('GET',download,{},b)).data as {entries:{photo:string}[]}
  assert.deepEqual(snapshot.entries.map(e=>e.photo),[png])
  await db.transaction(sql=>sql.query("UPDATE pet_exports SET expires_at=now()-interval '1 second' WHERE id=$1",[report.id]))
  await reject(call('GET',download),404)
  const old={id:'old-pet',origin:'https://source.example',name:'迁移',species:'狗'}
  const imported=(await call('POST','/',old)).data as {id:string}
  assert.deepEqual((await call('POST','/',old,b)).data,{id:imported.id,created:false})
  const oldEntry={...entry,id:'old-entry',origin:old.origin}
  const importedPath='/'+imported.id+'/entries'
  await call('POST',importedPath,oldEntry)
  await call('POST',importedPath,oldEntry)
  assert.equal((await rows(importedPath)).entries.length,1)
  const changeProfile={version:1,name:'小团子',species:'兔',avatar:png}
  const profilePath='/'+imported.id
  await reject(call('PATCH',profilePath,changeProfile,other),404)
  const profile=(await call('PATCH',profilePath,changeProfile,b)).data as PetProfile
  assert.equal(profile.version,2)
  assert.equal(profile.has_avatar,true)
  assert.ok(!('avatar' in profile))
  const avatarPath=profilePath+'/avatar'
  await reject(call('GET',avatarPath,{},other),404)
  await reject(call('GET',avatarPath,{version:'1'}),404)
  assert.equal((await call('GET',avatarPath,{version:'2'})).binary?.type,'image/png')
  assert.deepEqual((await call('PATCH',profilePath,changeProfile)).data,profile)
  await assert.rejects(call('PATCH',profilePath,{...changeProfile,name:'过期版本'}),
    e=>e instanceof PetConflict && 'name' in e.latest && e.latest.name===changeProfile.name)
  assert.deepEqual((await call('POST','/',old)).data,{id:imported.id,created:false})
  const original=(await rows(importedPath)).entries[0]
  const editPath=importedPath+'/'+original.id
  const change={version:1,time:'2026-10-20T01:23:45.678Z',zone:'Asia/Shanghai',activity:'其他',note:'更正日常',photo:png}
  await reject(call('PATCH',editPath,change,other),404)
  await reject(call('PATCH',editPath,{...change,photo:'无效图片'}),400)
  assert.equal((await rows(importedPath)).entries[0].has_photo,false)
  const [updated,retry]=await Promise.all([call('PATCH',editPath,change),call('PATCH',editPath,change,b)])
  assert.deepEqual(updated.data,retry.data)
  const saved=updated.data as PetEntry
  assert.equal(saved.version,2)
  assert.equal(new Date(saved.occurred_at).toISOString(),change.time)
  assert.equal(saved.has_photo,true)
  assert.equal((await rows(importedPath,selection)).entries.length,0)
  assert.deepEqual((await call('POST',importedPath,oldEntry)).data,{id:original.id,created:false})
  assert.equal((await rows(importedPath)).entries.length,1)
  await assert.rejects(call('PATCH',editPath,{...change,note:'冲突',photo:null},b),
    e=>e instanceof PetConflict && 'note' in e.latest && e.latest.note===change.note && !('photo' in e.latest))
  await reject(call('GET',editPath+'/photo',{version:'1'}),404)
  assert.equal((await call('GET',editPath+'/photo',{version:'2'})).binary?.type,'image/png')
  const copy=(await call('POST',profilePath+'/exports',{photos:true})).data as {id:string}
  const noImage={...change,version:2,photo:null}
  await call('PATCH',editPath,noImage)
  await reject(call('GET',editPath+'/photo'),404)
  await reject(call('PUT',editPath+'/photo',{photo:png}),409)
  const frozen=(await call('GET','/exports/'+copy.id)).data as {pet:PetProfile&{avatar:string},entries:(PetEntry&{photo:string})[]}
  assert.equal(frozen.pet.name,changeProfile.name)
  assert.equal(frozen.pet.avatar,png)
  assert.equal(frozen.entries[0].note,change.note)
  assert.equal(frozen.entries[0].photo,png)
  const textCopy=(await call('POST',profilePath+'/exports',{photos:false})).data as {id:string}
  const withoutImages=(await call('GET','/exports/'+textCopy.id)).data as {pet:{avatar:string|null}}
  assert.equal(withoutImages.pet.avatar,null)
  await call('PATCH',profilePath,{...changeProfile,version:2,avatar:null})
  await reject(call('GET',avatarPath),404)
  const changes=await Promise.allSettled(['一','二'].map((note,i)=>call('PATCH',editPath,{...noImage,note,version:3},i?b:a)))
  assert.equal(changes.filter(v=>v.status==='fulfilled').length,1)
  assert.equal(changes.find(v=>v.status==='rejected')?.reason.status,409)
  for (let i=0;i<50;i++) await call('POST',path,{...entry,id:randomUUID()})
  const first=await rows(path,selection)
  assert.equal(first.more,true)
  const last=first.entries.at(-1)!
  const next=await rows(path,{...selection,before:entry.time,key:last.id})
  assert.equal(next.more,false)
  assert.equal(new Set([...first.entries,...next.entries].map(e=>e.id)).size,52)
})
