import {unread} from './hub.ts'
import {requireValue,Failure,type Account} from './auth.ts'
import type {Sql} from './db.ts'
import {projects} from '../shared/projects.ts'
import {priorities} from '../shared/work.ts'

type Body=Record<string,unknown>
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export function clean(value:unknown,max:number,label:string){
  requireValue(typeof value==='string' && value.trim() && value.length<=max && !/[\u0000\ud800-\udfff]/u.test(value),400,label+'无效')
  return value.trim()
}
export async function placement(sql:Sql,user:Account,body:Body,old?:{project:string,priority:string}){
  const project=body.project===undefined?old?.project??'':body.project
  const priority=body.priority===undefined?old?.priority??'普通':body.priority
  requireValue(typeof priority==='string' && priorities.some(p=>p===priority),400,'优先级无效')
  requireValue(typeof project==='string' && (!project || uuid.test(project)),400,'项目编号无效')
  if(project && project!==old?.project){
    const result=await sql.query('SELECT id FROM team_projects WHERE id=$1 AND team_id=$2 AND NOT archived FOR SHARE',[project,user.team_id])
    requireValue(result.rows.length,400,'项目不可用')
  }
  return {project,priority}
}

export async function notify(sql:Sql,user:Account,task:string,comment=false){
  // Notify the assignee and the creator, excluding the person making this change.
  await sql.query(`INSERT INTO notifications(team_id,recipient,task_id,message)
    SELECT t.team_id,a.id,t.id,$4 FROM tasks t JOIN task_events e ON e.task_id=t.id AND e.version=1
    JOIN accounts a ON a.id IN (t.assignee,e.actor) AND t.team_id=a.team_id
    WHERE t.team_id=$1 AND t.id=$2 AND a.id<>$3 AND NOT a.disabled`,
    [user.team_id,task,user.id,user.display_name+(comment?' 评论了任务':' 更新了任务')])
}

async function personal(sql:Sql,user:Account){
  const params=[user.id,user.team_id]
  const {rows:[profile]}=await sql.query(`SELECT a.id,a.admin,a.display_name,a.login,a.bio,a.symbol,t.name AS team
    FROM accounts a JOIN teams t ON a.team_id=t.id WHERE a.id=$1 AND t.id=$2`,params)
  const {rows:apps}=await sql.query('SELECT slug,favorite,opened_at FROM app_activity WHERE owner=$1 ORDER BY opened_at DESC NULLS LAST',[user.id])
  const {rows:notices}=await sql.query(`SELECT n.id,n.task_id,n.message,n.seen,n.created_at,t.title FROM notifications n
    JOIN tasks t ON t.id=n.task_id WHERE n.recipient=$1 AND n.team_id=$2
    ORDER BY n.seen,n.created_at DESC,n.id LIMIT 50`,params)
  const {rows:[total]}=await sql.query('SELECT count(*)::int AS unread FROM notifications WHERE recipient=$1 AND team_id=$2 AND NOT seen',params)
  const {rows:pending}=await sql.query(`SELECT id,title,priority,coalesce(due::text,'') AS due FROM tasks
    WHERE assignee=$1 AND team_id=$2 AND stage<>'已完成'
    ORDER BY CASE priority WHEN '紧急' THEN 1 WHEN '高' THEN 2 WHEN '普通' THEN 3 ELSE 4 END,due,created_at LIMIT 8`,params)
  const {rows:reminders}=await sql.query(`SELECT p.id,p.name,count(*)::int AS due FROM pet_care c
    JOIN pets p ON c.pet=p.id JOIN accounts a ON p.owner=a.id
    WHERE c.kind='提醒' AND NOT c.done AND c.day<=(now() AT TIME ZONE 'Asia/Shanghai')::date
      AND a.team_id=$2 AND NOT a.disabled
      AND (p.owner=$1 OR EXISTS(SELECT 1 FROM pet_family WHERE pet=p.id AND member=$1))
    GROUP BY p.id,p.name ORDER BY min(c.day) LIMIT 8`,params)
  const chats=await unread(sql,user)
  return {user:profile,apps,notices,unread:total.unread,pending,reminders,chatUnread:Object.values(chats).reduce((a,b)=>a+b,0)}
}

export async function workspace(sql:Sql,user:Account,method:string,path:string,body:Body){
  if(method==='GET' && path==='/desk')return personal(sql,user)
  const comments=path.match(/^\/tasks\/([a-f0-9-]+)\/comments$/)
  if(comments){
    const task=comments[1]
    requireValue(uuid.test(task) && (await sql.query('SELECT id FROM tasks WHERE id=$1 AND team_id=$2',[task,user.team_id])).rows.length,404,'任务不存在')
    if(method==='GET')return (await sql.query(`SELECT c.id,c.content,c.created_at,a.display_name AS name FROM task_comments c
      JOIN accounts a ON c.author=a.id WHERE task_id=$1 AND c.team_id=$2 ORDER BY c.created_at DESC,c.id LIMIT 100`,[task,user.team_id])).rows
    requireValue(method==='POST' && user.can_edit,403,'只有可编辑成员可评论')
    requireValue(body.actorId===user.id && typeof body.id==='string' && uuid.test(body.id),409,'账号或评论编号已变化')
    const content=clean(body.content,1000,'评论')
    const saved=await sql.query(`INSERT INTO task_comments(id,team_id,task_id,author,content) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT DO NOTHING RETURNING id`,[body.id,user.team_id,task,user.id,content])
    if(saved.rows.length)await notify(sql,user,task,true)
    else requireValue((await sql.query('SELECT id FROM task_comments WHERE id=$1 AND task_id=$2 AND author=$3 AND content=$4',[body.id,task,user.id,content])).rows.length,409,'评论编号已使用')
    return {ok:true}
  }
  requireValue(method==='POST',404,'接口不存在')
  requireValue(body.actorId===user.id,409,'账号已变化，请刷新')
  if(path==='/desk/profile'){
    const name=clean(body.name,60,'昵称')
    const symbol=clean(body.symbol,8,'头像')
    const bio=body.bio===''?'':clean(body.bio,300,'个人简介')
    await sql.query('UPDATE accounts SET display_name=$2,bio=$3,symbol=$4 WHERE id=$1',[user.id,name,bio,symbol])
  }else if(path==='/desk/app'){
    requireValue(projects.some(p=>p.slug===body.slug),400,'应用不存在')
    if(body.open===true){
      await sql.query(`INSERT INTO app_activity(owner,slug,opened_at) VALUES($1,$2,now())
        ON CONFLICT(owner,slug) DO UPDATE SET opened_at=now()`,[user.id,body.slug])
    }else{
      requireValue(typeof body.favorite==='boolean',400,'收藏状态无效')
      await sql.query(`INSERT INTO app_activity(owner,slug,favorite) VALUES($1,$2,$3)
        ON CONFLICT(owner,slug) DO UPDATE SET favorite=$3`,[user.id,body.slug,body.favorite])
    }
  }else if(path==='/desk/read'){
    requireValue(Array.isArray(body.ids) && body.ids.length<=50 && body.ids.every(id=>typeof id==='string'&&uuid.test(id)),400,'消息编号无效')
    await sql.query('UPDATE notifications SET seen=true WHERE recipient=$1 AND id=ANY($2::uuid[])',[user.id,body.ids])
  }else if(path==='/projects'){
    requireValue(user.can_edit,403,'只有可编辑成员可管理项目')
    requireValue(typeof body.id==='string' && uuid.test(body.id),400,'项目编号无效')
    const name=clean(body.name,60,'项目名')
    if(body.archived===undefined){
      const added=await sql.query('INSERT INTO team_projects(id,team_id,name) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id',[body.id,user.team_id,name])
      requireValue(added.rows.length,409,'项目已存在')
    }else{
      requireValue(typeof body.archived==='boolean',400,'项目状态无效')
      const result=await sql.query(`UPDATE team_projects SET archived=$3 WHERE id=$1 AND team_id=$2 AND name=$4 AND archived<>$3 RETURNING id`,[body.id,user.team_id,body.archived,name])
      requireValue(result.rows.length,409,'项目已变化，请刷新')
    }
  }else throw new Failure(404,'接口不存在')
  return {ok:true}
}
