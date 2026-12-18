import {requireValue,type Account} from './auth.ts'
import type {Sql} from './db.ts'
import {id,type Body} from './fields.ts'
import {projects} from '../shared/projects.ts'
import type {AdminData} from '../shared/console.ts'

const today="(now() AT TIME ZONE 'Asia/Shanghai')::date"
const areas=new Set(['portal','desk',...projects.flatMap(p=>['product/'+p.slug,'app/'+p.slug])])
export async function recordOpen(sql:Sql,body:Body){
  requireValue(typeof body.area==='string' && areas.has(body.area),400,'未知页面')
  await sql.query(`INSERT INTO page_counts(day,area,opens) VALUES(${today},$1,1)
    ON CONFLICT(day,area) DO UPDATE SET opens=page_counts.opens+1`,[body.area])
  return {ok:true}
}
export async function audit(sql:Sql,user:Account,action:string,subject?:string){
  await sql.query('INSERT INTO admin_events(team_id,actor,subject,action) VALUES($1,$2,$3,$4)',[user.team_id,user.id,subject??null,action])
}

export async function administration(sql:Sql,user:Account):Promise<AdminData>{
  requireValue(user.admin,403,'仅团队管理员可进入管理后台')
  const team=[user.team_id]
  const {rows:[info]}=await sql.query<{name:string,editorial:boolean}>('SELECT name,editorial FROM teams WHERE id=$1',team)
  const {rows:members}=await sql.query<AdminData['members'][number]>(`SELECT a.id,a.login,a.display_name AS name,a.admin,a.can_edit,a.editorial_role,a.disabled,a.access_version,
    (SELECT count(*)::int FROM sessions s WHERE s.account_id=a.id AND s.expires_at>now()) AS sessions
    FROM accounts a WHERE a.team_id=$1 ORDER BY a.disabled,a.admin DESC,a.display_name,a.id`,team)
  const {rows:invites}=await sql.query<AdminData['invites'][number]>(`SELECT invite_id AS id,can_edit,expires_at FROM invitations
    WHERE team_id=$1 AND NOT admin AND expires_at>now() ORDER BY expires_at DESC`,team)
  const {rows:events}=await sql.query<AdminData['events'][number]>(`SELECT a.login AS actor,b.login AS subject,e.action,e.occurred_at
    FROM admin_events e JOIN accounts a ON e.actor=a.id LEFT JOIN accounts b ON e.subject=b.id
    WHERE e.team_id=$1 ORDER BY e.id DESC LIMIT 100`,team)
  const {rows:[stats]}=await sql.query<AdminData['stats']>(`SELECT count(*)::int AS tasks,
    count(*) FILTER(WHERE stage='已完成')::int AS complete,
    count(*) FILTER(WHERE stage<>'已完成' AND due<${today})::int AS late,
    (SELECT count(*)::int FROM works WHERE team_id=$1 AND kind='work' AND published IS NOT NULL) AS works,
    (SELECT count(*)::int FROM personal_sites s JOIN accounts a ON a.id=s.owner WHERE a.team_id=$1 AND NOT a.disabled AND s.published IS NOT NULL) AS sites,
    (SELECT count(*)::int FROM media_items WHERE team_id=$1 AND published AND (until IS NULL OR until>now())) AS media,
    (SELECT coalesce(sum(plays),0)::float8 FROM media_items WHERE team_id=$1) AS plays,
    (SELECT count(*)::int FROM site_feedback WHERE team_id=$1 AND resolved_at IS NULL) AS feedback
    FROM tasks WHERE team_id=$1`,team)
  const {rows:days}=await sql.query<AdminData['days'][number]>(`WITH events AS (
      SELECT (e.occurred_at AT TIME ZONE 'Asia/Shanghai')::date AS day,e.stage,e.before_task
      FROM task_events e JOIN tasks t ON t.id=e.task_id WHERE t.team_id=$1
        AND e.occurred_at>=((${today}-29)::timestamp AT TIME ZONE 'Asia/Shanghai'))
    SELECT (${today}-n)::text AS day,count(events.day)::int AS changes,
      count(events.day) FILTER(WHERE stage='已完成' AND before_task->>'stage' IS DISTINCT FROM '已完成')::int AS completed
      FROM generate_series(0,29) AS d(n) LEFT JOIN events ON events.day=${today}-n
      GROUP BY n ORDER BY n DESC`,team)
  const traffic=info.editorial?(await sql.query<AdminData['traffic'][number]>(
    `SELECT day::text AS day,area,opens::float8 AS opens FROM page_counts WHERE day BETWEEN ${today}-29 AND ${today}`)).rows:[]
  return {actorId:user.id,team:info.name,editorial:info.editorial,members,invites,events,stats,days,traffic}
}

export async function memberAccess(sql:Sql,user:Account,memberId:string,body:Body){
  requireValue(user.admin,403,'需要团队管理员权限')
  if(body.actorId!==undefined)requireValue(body.actorId===user.id,409,'登录账号已切换')
  const {rows:[member]}=await sql.query<{access_version:number,admin:boolean}>(
    'SELECT access_version,admin FROM accounts WHERE team_id=$1 AND id=$2 FOR UPDATE',[user.team_id,memberId])
  requireValue(member,404,'成员不存在')
  if(body.version!==undefined)requireValue(body.version===member.access_version,409,'成员权限已变化，请刷新后重试')
  return member
}

export async function adminAction(sql:Sql,user:Account,path:string,body:Body){
  requireValue(user.admin,403,'需要团队管理员权限')
  requireValue(body.actorId===user.id,409,'登录账号已切换')
  if(path==='/admin/revoke'){
    const result=await sql.query('DELETE FROM invitations WHERE team_id=$1 AND invite_id=$2 AND NOT admin RETURNING invite_id',[user.team_id,id(body.id)])
    requireValue(result.rows.length,409,'邀请已使用或已撤销')
    await audit(sql,user,'撤销邀请 · '+String(body.id).slice(-8))
  }else{
    requireValue(path==='/admin/signout',404,'操作不存在')
    const target=id(body.id)
    const member=await memberAccess(sql,user,target,body)
    requireValue(!member.admin,403,'不能强制管理员下线')
    await sql.query('DELETE FROM sessions WHERE account_id=$1',[target])
    await sql.query('DELETE FROM media_leases WHERE actor=$1',[target])
    await audit(sql,user,'结束全部会话',target)
  }
  return {ok:true}
}
