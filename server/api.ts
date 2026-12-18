import { randomUUID } from 'node:crypto'
import type { Database, Sql } from './db.ts'
import { currentAccount, digest, hashPassword, issueInvite, matches, requireValue, session, Failure, type Account } from './auth.ts'
import {stages,teamReport,type TaskSnapshot,type TeamTask,type BoardTask} from '../shared/operations.ts'
import { taskIssue, validSource } from '../shared/task-transfer.ts'

type Body = Record<string, unknown>
type Result = { data: unknown, cookie?: string }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function field(body: Body, name: string, max: number) {
  const value = body[name]
  requireValue(typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\u0000\uD800-\uDFFF]/u.test(value), 400, '字段无效：' + name)
  return value.trim()
}
function date(value: unknown) {
  if (value === '' || value == null) return null
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),400,'日期格式无效')
  const parsed = new Date(value)
  requireValue(value.slice(0,4)!=='0000' && Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(value),400,'日期无效')
  return value
}

async function signIn(sql: Sql, path: string, body: Body): Promise<Result> {
  const login = field(body,'login',80).toLowerCase()
  const password = body.password
  requireValue(typeof password === 'string' && password.length <= 256,400,'密码格式无效')
  let id: string
  if (path === '/register') {
    requireValue(password.length >= 12,400,'密码至少需要 12 位')
    const name = field(body,'name',60)
    const invitation = await sql.query<{team_id:string,admin:boolean,can_edit:boolean}>(
      'DELETE FROM invitations WHERE digest=$1 AND expires_at>now() RETURNING team_id,admin,can_edit',
      [digest(field(body,'invite',128))])
    const invite = invitation.rows[0]
    requireValue(invite,400,'邀请码无效或已过期')
    id = randomUUID()
    const created = await sql.query('INSERT INTO accounts(id,team_id,login,display_name,password_hash,admin,can_edit) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(login) DO NOTHING RETURNING id',
      [id,invite.team_id,login,name,await hashPassword(password),invite.admin,invite.can_edit])
    requireValue(created.rows.length,409,'此登录名已使用')
  } else {
    const {rows} = await sql.query<{id:string,password_hash:string}>('SELECT id,password_hash FROM accounts WHERE login=$1',[login])
    requireValue(await matches(password,rows[0]?.password_hash),401,'登录名或密码错误')
    id = rows[0].id
  }
  return {cookie:await session(sql,id),data:{ok:true}}
}

const taskColumns=`t.id,t.title,t.stage,t.version,t.import_source,t.import_key,t.original_owner,
  coalesce(t.assignee::text,'') AS assignee,coalesce(a.display_name,'') AS owner,coalesce(t.due::text,'') AS due`

async function teamTasks(sql:Sql,team:string){
  const result=await sql.query<TeamTask>(`SELECT ${taskColumns}
    FROM tasks t LEFT JOIN accounts a ON a.id=t.assignee WHERE t.team_id=$1 ORDER BY t.created_at DESC,t.id`,[team])
  return result.rows
}

async function board(sql: Sql, actor: Account) {
  const team = [actor.team_id]
  const {rows:members} = await sql.query('SELECT id,display_name AS name,can_edit,admin,editorial_role FROM accounts WHERE team_id=$1 ORDER BY display_name,id',team)
  const tasks=await teamTasks(sql,actor.team_id)
  const {rows} = await sql.query<{name:string,editorial:boolean}>('SELECT name,editorial FROM teams WHERE id=$1',team)
  return {user:actor,team:rows[0].name,editorial:rows[0].editorial,members,tasks}
}

async function checkAssignee(sql:Sql,team:string,value:unknown){
  if(value==='' || value==null)return null
  requireValue(typeof value==='string' && uuid.test(value),400,'负责人无效')
  const member=await sql.query('SELECT id FROM accounts WHERE team_id=$1 AND id=$2 AND can_edit FOR SHARE',[team,value])
  requireValue(member.rows.length,400,'请选择本团队可编辑的成员')
  return value
}

async function recordEvent(sql:Sql,id:string,actor:string,before:TaskSnapshot|null){
  await sql.query(`INSERT INTO task_events(task_id,version,actor,stage,before_task,after_task)
    SELECT t.id,t.version,$2,t.stage,$3::jsonb,
      jsonb_build_object('title',t.title,'stage',t.stage,'due',coalesce(t.due::text,''),
        'assignee',coalesce(t.assignee::text,''),'owner',coalesce(a.display_name,''))
    FROM tasks t LEFT JOIN accounts a ON a.id=t.assignee WHERE t.id=$1`,
    [id,actor,before?JSON.stringify(before):null])
}

export class TaskConflict extends Failure{
  latest:TeamTask
  constructor(latest:TeamTask){
    super(409,'这项任务刚被更新，请比较两个版本')
    this.latest=latest
  }
}

async function changeTask(sql: Sql, actor: Account, body: Body, taskId?: string) {
  requireValue(actor.can_edit,403,'当前账号只有读取权限')
  const key = field(body,'requestId',36)
  requireValue(uuid.test(key),400,'请求编号无效')
  if(body.actorId!==undefined)requireValue(body.actorId===actor.id,409,'登录账号已变化，请刷新团队看板')
  if(taskId){
    requireValue(Number.isInteger(body.version),400,'版本无效')
    requireValue(body.title!==null && body.due!==null && body.assignee!==null && body.stage!==null,400,'请用空字符串清除负责人或截止日')
  }
  const signature = digest(JSON.stringify([taskId ?? null,body.title,body.assignee,body.due,body.stage,body.version]))
  const claim = await sql.query('INSERT INTO task_requests(actor,key,payload) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING key',[actor.id,key,signature])
  if (!claim.rows.length) {
    const {rows} = await sql.query<{payload:string,result:unknown}>('SELECT payload,result FROM task_requests WHERE actor=$1 AND key=$2',[actor.id,key])
    requireValue(rows[0].payload === signature,409,'该请求编号已用于其他操作')
    return rows[0].result
  }
  let version = 1
  const id = taskId ?? randomUUID()
  let before:TaskSnapshot|null=null
  if (taskId) {
    const {rows}=await sql.query<TeamTask>(`SELECT ${taskColumns} FROM tasks t
      LEFT JOIN accounts a ON a.id=t.assignee WHERE t.id=$1 AND t.team_id=$2 FOR UPDATE OF t`,[id,actor.team_id])
    const old=rows[0]
    requireValue(old,404,'任务不存在')
    if(old.version!==body.version)throw new TaskConflict(old)
    const title=body.title===undefined?old.title:field(body,'title',140)
    const stage=body.stage===undefined?old.stage:field(body,'stage',10)
    requireValue(stages.some(s=>s===stage),400,'状态无效')
    const due=body.due===undefined?old.due:date(body.due)??''
    const assignee=body.assignee===undefined || body.assignee===old.assignee
      ? old.assignee : (await checkAssignee(sql,actor.team_id,body.assignee))??''
    requireValue(title!==old.title || stage!==old.stage || due!==old.due || assignee!==old.assignee,400,'任务内容没有变化')
    before={title:old.title,stage:old.stage,due:old.due,assignee:old.assignee,owner:old.owner}
    version=old.version+1
    await sql.query('UPDATE tasks SET title=$2,assignee=$3,due=$4,stage=$5,version=$6 WHERE id=$1',[id,title,assignee||null,due||null,stage,version])
  } else {
    const assignee=await checkAssignee(sql,actor.team_id,body.assignee)
    await sql.query("INSERT INTO tasks(id,team_id,title,assignee,due,stage) VALUES($1,$2,$3,$4,$5,'待处理')",
      [id,actor.team_id,field(body,'title',140),assignee,date(body.due)])
  }
  await recordEvent(sql,id,actor.id,before)
  const result = {id,version}
  await sql.query('UPDATE task_requests SET result=$3::jsonb WHERE actor=$1 AND key=$2',[actor.id,key,JSON.stringify(result)])
  return result
}

async function importTask(sql: Sql, actor: Account, body: Body) {
  requireValue(actor.can_edit,403,'当前账号只有读取权限')
  requireValue(body.teamId === actor.team_id && body.actorId === actor.id,409,'当前登录身份已变更，请重新预览')
  requireValue(validSource(body.source),400,'任务来源无效')
  const issue = taskIssue(body.task)
  requireValue(!issue,400,issue)
  const task = body.task as BoardTask
  const assignee = body.assignee
  requireValue(typeof assignee === 'string',400,'请选择负责人或待指派')
  await checkAssignee(sql,actor.team_id,assignee)
  const id = randomUUID()
  const inserted = await sql.query(`INSERT INTO tasks(id,team_id,title,assignee,due,stage,import_source,import_key,original_owner)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(team_id,import_source,import_key) DO NOTHING RETURNING id`,
    [id,actor.team_id,task.title.trim(),assignee || null,task.due || null,task.stage,body.source,task.id,task.owner])
  if (!inserted.rows.length) return {imported:false}
  await recordEvent(sql,id,actor.id,null)
  return {imported:true}
}

export async function api(db: Database, method: string, path: string, body: Body, cookie: string,after:string|null=null): Promise<Result> {
  return db.transaction(async sql => {
    if (method === 'POST' && (path === '/login' || path === '/register')) return signIn(sql,path,body)
    if (method === 'POST' && path === '/logout') {
      const value = cookie.match(/(?:^|;\s*)appsbases_session=([A-Za-z0-9_-]+)/)?.[1] ?? ''
      await sql.query('DELETE FROM sessions WHERE digest=$1',[digest(value)])
      return {data:{ok:true},cookie:''}
    }
    const user = await currentAccount(sql,cookie,method !== 'GET')
    if(method==='GET' && path==='/report'){
      const {rows}=await sql.query<{name:string}>('SELECT name FROM teams WHERE id=$1',[user.team_id])
      const tasks=await teamTasks(sql,user.team_id)
      return {data:{...teamReport(tasks,rows[0].name,new Date()),actorId:user.id}}
    }
    if (method === 'GET' && path === '/board'){
      const current=await board(sql,user)
      const revision=digest(JSON.stringify(current))
      return {data:after===revision?{unchanged:true}:{...current,revision}}
    }
    if (method === 'POST' && path === '/imports') return {data:await importTask(sql,user,body)}
    if (method === 'POST' && path === '/invitations') {
      requireValue(user.admin,403,'需要团队管理员权限')
      requireValue(typeof body.canEdit === 'boolean',400,'请选择成员权限')
      return {data:{invite:await issueInvite(sql,user.team_id,body.canEdit)}}
    }
    const [,resource,id,action] = path.split('/')
    if (id) requireValue(uuid.test(id),404,'资源不存在')
    if (method==='PATCH' && resource==='members' && id && path==='/members/'+id+'/editorial') {
      requireValue(user.admin,403,'需要团队管理员权限')
      const team=await sql.query('SELECT id FROM teams WHERE id=$1 AND editorial',[user.team_id])
      requireValue(team.rows.length,403,'当前团队无站点内容管理权限')
      requireValue(['none','editor','publisher'].includes(String(body.role)),400,'编辑角色无效')
      const member=await sql.query('UPDATE accounts SET editorial_role=$3 WHERE id=$1 AND team_id=$2 RETURNING id',[id,user.team_id,body.role])
      requireValue(member.rows.length,404,'成员不存在')
      return {data:{ok:true}}
    }
    if (method === 'PATCH' && resource === 'members' && id && path === '/members/'+id) {
      requireValue(user.admin,403,'需要团队管理员权限')
      requireValue(typeof body.canEdit === 'boolean',400,'请选择成员权限')
      const {rows} = await sql.query('UPDATE accounts SET can_edit=$3 WHERE id=$1 AND team_id=$2 AND NOT admin RETURNING id',[id,user.team_id,body.canEdit])
      requireValue(rows.length,404,'可管理的成员不存在')
      return {data:{ok:true}}
    }
    if (method === 'POST' && path === '/tasks') return {data:await changeTask(sql,user,body)}
    if (method === 'PATCH' && resource === 'tasks' && id && path === '/tasks/'+id) return {data:await changeTask(sql,user,body,id)}
    if (method === 'GET' && resource === 'tasks' && id && action === 'history' && path === '/tasks/'+id+'/history') {
      const result = await sql.query(`SELECT e.version,e.stage,a.display_name AS actor,e.occurred_at AS time,e.before_task AS "before",e.after_task AS "after",
        CASE WHEN e.version=1 AND t.import_key IS NOT NULL THEN 'import' WHEN e.version=1 THEN 'create' ELSE 'update' END AS action
        FROM tasks t JOIN task_events e ON t.id=e.task_id JOIN accounts a ON a.id=e.actor
        WHERE t.team_id=$1 AND t.id=$2 ORDER BY e.version DESC`,[user.team_id,id])
      requireValue(result.rows.length,404,'任务不存在')
      return {data:result.rows}
    }
    throw new Failure(404,'接口不存在')
  })
}
