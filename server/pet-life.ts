import {currentAccount,Failure,requireValue} from './auth.ts'
import {id,text,day,type Body} from './fields.ts'
import type {Database,Sql} from './db.ts'
import {careKinds,type PetPage,type PetPost} from '../shared/products.ts'
import {teamDate} from '../shared/operations.ts'
import {validatedImage} from './private-image.ts'

async function square(sql:Sql,viewer:string|null,target:unknown){
  const pageId=target?id(target):null
  const {rows:pages}=await sql.query<Omit<PetPage,'posts'>>(`SELECT s.id,s.nickname,s.intro,coalesce(p.owner=$1,false) AS mine,
    EXISTS(SELECT 1 FROM pet_follows WHERE page=s.id AND actor=$1) AS following
    FROM pet_pages s JOIN pets p ON p.id=s.pet JOIN accounts a ON p.owner=a.id
    WHERE s.visible AND NOT a.disabled AND ($2::uuid IS NULL OR s.id=$2)
    ORDER BY (SELECT max(created_at) FROM pet_posts WHERE page=s.id) DESC NULLS LAST,s.id LIMIT 30`,[viewer,pageId])
  requireValue(!pageId||pages.length,404,'公开主页不可用')
  const {rows}=await sql.query<PetPost & {page:string}>(`SELECT d.id,d.page,d.created_at,d.content,d.photo,
    (SELECT count(*)::int FROM pet_likes l WHERE l.post=d.id) AS likes,
    EXISTS(SELECT 1 FROM pet_likes l WHERE l.post=d.id AND l.actor=$1) AS liked,
    coalesce((SELECT json_agg(r) FROM (SELECT c.id,c.content,a.display_name AS name,coalesce(c.actor=$1,false) AS mine
      FROM pet_replies c JOIN accounts a ON c.actor=a.id WHERE c.post=d.id AND NOT a.disabled
      ORDER BY c.created_at DESC LIMIT 30) r),'[]') AS replies
    FROM pet_posts d WHERE page=ANY($2::uuid[]) ORDER BY d.created_at DESC LIMIT 24`,[viewer,pages.map(p=>p.id)])
  return {actorId:viewer,pages:pages.map(p=>({...p,posts:rows.filter(r=>r.page===p.id)}))}
}

export function petLife(db:Database,method:string,path:string,body:Body,cookie:string){
  return db.transaction(async sql=>{
    if(method==='GET' && path==='/square'){
      let viewer:string|null=null
      try{viewer=(await currentAccount(sql,cookie)).id}catch(e){if(!(e instanceof Failure && e.status===401))throw e}
      return square(sql,viewer,body.page)
    }
    const user=await currentAccount(sql,cookie,method!=='GET')
    if(method!=='GET')requireValue(body.actorId===user.id,409,'账号已变化，请刷新')
    if(path==='/square' && method==='POST'){
      const page=id(body.page)
      const {rows:[record]}=await sql.query<{owner:string}>(`SELECT p.owner FROM pet_pages s JOIN pets p ON s.pet=p.id
        JOIN accounts a ON p.owner=a.id WHERE s.id=$1 AND s.visible AND NOT a.disabled FOR SHARE OF s`,[page])
      requireValue(record,404,'主页未公开')
      const own=record.owner===user.id
      if(body.action==='follow'){
        requireValue(!own && typeof body.active==='boolean',400,'关注状态无效')
        await sql.query(body.active?'INSERT INTO pet_follows VALUES($1,$2) ON CONFLICT DO NOTHING':'DELETE FROM pet_follows WHERE page=$1 AND actor=$2',[page,user.id])
      }else if(body.action==='post'){
        requireValue(own,403,'需要主人权限')
        const photo=body.photo?validatedImage(body.photo):null
        await sql.query('INSERT INTO pet_posts(id,page,content,photo) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[id(body.id),page,text(body.content,800),photo])
      }else{
        const post=id(body.post)
        requireValue((await sql.query('SELECT id FROM pet_posts WHERE id=$1 AND page=$2 FOR SHARE',[post,page])).rows.length,404,'动态不存在')
        if(body.action==='like' && typeof body.active==='boolean'){
          await sql.query(body.active?'INSERT INTO pet_likes VALUES($1,$2) ON CONFLICT DO NOTHING':'DELETE FROM pet_likes WHERE post=$1 AND actor=$2',[post,user.id])
        }else if(body.action==='reply'){
          await sql.query('INSERT INTO pet_replies(id,post,actor,content) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[id(body.id),post,user.id,text(body.content,400)])
        }else if(body.action==='removeReply'){
          const r=await sql.query('DELETE FROM pet_replies WHERE id=$1 AND post=$2 AND ($3 OR actor=$4) RETURNING id',[id(body.id),post,own,user.id])
          requireValue(r.rows.length,403,'没有管理权限')
        }else if(body.action==='remove' && own)await sql.query('DELETE FROM pet_posts WHERE id=$1',[post])
        else throw new Failure(403,'没有管理权限')
      }
      return {ok:true}
    }
    if(path==='/care' && method==='GET'){
      const list=await sql.query(`SELECT p.id,p.name,p.species,a.display_name AS owner FROM pet_family f JOIN pets p ON f.pet=p.id
        JOIN accounts a ON p.owner=a.id WHERE f.member=$1 AND NOT a.disabled AND a.team_id=$2 ORDER BY p.name`,[user.id,user.team_id])
      return {actorId:user.id,shared:list.rows}
    }
    const pet=id(path.slice('/care/'.length))
    const {rows:[profile]}=await sql.query<{owner:string,care_version:number}>(`SELECT p.name,p.breed,coalesce(p.birthday::text,'') AS birthday,p.care_version,p.owner
      FROM pets p JOIN accounts a ON p.owner=a.id WHERE p.id=$1 AND a.team_id=$2 AND NOT a.disabled
      FOR ${method==='GET'?'SHARE':'UPDATE'} OF p`,[pet,user.team_id])
    const own=profile?.owner===user.id
    requireValue(profile && (own || (await sql.query('SELECT pet FROM pet_family WHERE pet=$1 AND member=$2',[pet,user.id])).rows.length),404,'照护档案不可用')
    if(method==='GET'){
      const items=await sql.query(`SELECT c.id,c.author,c.note,c.day::text AS day,c.kind,c.amount,c.done,a.display_name AS name
        FROM pet_care c JOIN accounts a ON a.id=c.author WHERE c.pet=$1 ORDER BY c.day DESC,c.created_at DESC`,[pet])
      const members=own?(await sql.query(`SELECT a.id,a.display_name AS name,f.pet IS NOT NULL AS granted FROM accounts a
        LEFT JOIN pet_family f ON f.member=a.id AND f.pet=$1 WHERE a.team_id=$2 AND a.id<>$3 AND (NOT a.disabled OR f.pet IS NOT NULL)
        ORDER BY a.display_name,a.id`,[pet,user.team_id,user.id])).rows:[]
      const album=own?(await sql.query(`SELECT id,occurred_at AS day,version FROM pet_entries WHERE pet_id=$1 AND photo IS NOT NULL
        ORDER BY occurred_at DESC LIMIT 60`,[pet])).rows:[]
      const page=own?(await sql.query('SELECT id,nickname,intro,visible FROM pet_pages WHERE pet=$1',[pet])).rows[0]:undefined
      const {owner,...visible}=profile
      return {actorId:user.id,owner:own,pet:visible,items:items.rows,members,album,page}
    }
    requireValue(method==='POST',404,'接口不存在')
    if(body.action==='add'){
      const kind=text(body.kind,8),date=day(body.day)
      requireValue(careKinds.some(c=>c===kind),400,'照护类型无效')
      if(kind!=='提醒')requireValue(date<=teamDate(new Date()),400,'已发生的记录不能晚于今天')
      const financial=kind==='消费'||kind==='体重'
      const amount=financial?body.amount:null
      if(financial)requireValue(typeof amount==='number' && Number.isInteger(amount) && amount>0 && amount<=100000000,400,'数值超出范围')
      const note=text(body.note,800,financial)
      const key=id(body.id)
      const r=await sql.query(`INSERT INTO pet_care(id,pet,author,kind,day,amount,note) VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT DO NOTHING RETURNING id`,[key,pet,user.id,kind,date,amount,note])
      if(!r.rows.length)throw new Failure(409,'记录已提交，请刷新')
    }else if(body.action==='done'){
      requireValue(typeof body.done==='boolean',400,'提醒状态无效')
      const r=await sql.query("UPDATE pet_care SET done=$3 WHERE id=$1 AND pet=$2 AND kind='提醒' RETURNING id",[id(body.id),pet,body.done])
      requireValue(r.rows.length,404,'提醒不存在')
    }else if(body.action==='remove'){
      const r=await sql.query('DELETE FROM pet_care WHERE id=$1 AND pet=$2 AND ($3 OR author=$4) RETURNING id',[id(body.id),pet,own,user.id])
      requireValue(r.rows.length,403,'不能删除其他成员的记录')
    }else{
      requireValue(own,403,'仅限宠物主人')
      requireValue(profile.care_version===body.version,409,'档案已变化，请刷新')
      if(body.action==='profile'){
        const birthday=body.birthday?day(body.birthday):null
        requireValue(!birthday || birthday<=teamDate(new Date()),400,'生日不能晚于今天')
        await sql.query('UPDATE pets SET breed=$2,birthday=$3 WHERE id=$1',[pet,text(body.breed,60,true),birthday])
      }else if(body.action==='family'){
        const member=id(body.member)
        requireValue(member!==user.id && typeof body.granted==='boolean',400,'授权无效')
        if(body.granted){
          const allowed=await sql.query('SELECT id FROM accounts WHERE id=$1 AND team_id=$2 AND NOT disabled FOR SHARE',[member,user.team_id])
          requireValue(allowed.rows.length,400,'请选择本团队成员')
          await sql.query('INSERT INTO pet_family VALUES($1,$2) ON CONFLICT DO NOTHING',[pet,member])
        }else await sql.query('DELETE FROM pet_family WHERE pet=$1 AND member=$2',[pet,member])
      }else if(body.action==='page'){
        requireValue(typeof body.visible==='boolean',400,'公开状态无效')
        await sql.query(`INSERT INTO pet_pages(pet,nickname,intro,visible) VALUES($1,$2,$3,$4)
          ON CONFLICT(pet) DO UPDATE SET nickname=$2,intro=$3,visible=$4`,[pet,text(body.nickname,40),text(body.intro,300,true),body.visible])
      }else throw new Failure(404,'接口不存在')
      await sql.query('UPDATE pets SET care_version=care_version+1 WHERE id=$1',[pet])
    }
    return {ok:true}
  })
}
