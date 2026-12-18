import type {Change} from './updates.ts'
import {hub} from './hub.ts'
import {administration,adminAction,audit,memberAccess,recordOpen} from './console.ts'
import {search} from './search.ts'
import {brief,archive} from './briefs.ts'
import {workspace,placement,notify} from './workspace.ts'
import { randomUUID } from 'node:crypto'
import type { Database, Sql } from './db.ts'
import { currentAccount, digest, hashPassword, issueInvite, matches, requireValue, session, Failure, type Account } from './auth.ts'
import {stages,teamReport,type TaskSnapshot,type TeamTask,type BoardTask} from '../shared/operations.ts'
import { taskIssue, validSource } from '../shared/task-transfer.ts'

type Body = Record<string, unknown>
type Result = { data: unknown, cookie?: string, replayed?: boolean, change?:Change }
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
    const {rows} = await sql.query<{id:string,password_hash:string}>('SELECT id,password_hash FROM accounts WHERE login=$1 AND NOT disabled FOR SHARE',[login])
    requireValue(await matches(password,rows[0]?.password_hash),401,'登录名或密码错误')
    id = rows[0].id
  }
  return {cookie:await session(sql,id),data:{ok:true}}
}

const taskColumns=`t.id,t.title,t.stage,t.version,t.priority,coalesce(t.starts::text,'') AS starts,coalesce(t.project_id::text,'') AS project,
  (SELECT count(*)::int FROM task_comments c WHERE c.task_id=t.id) AS comments,t.import_source,t.import_key,t.original_owner,
  coalesce(t.assignee::text,'') AS assignee,coalesce(a.display_name,'') AS owner,coalesce(t.due::text,'') AS due`

async function teamTasks(sql:Sql,team:string){
  const result=await sql.query<TeamTask>(`SELECT ${taskColumns}
    FROM tasks t LEFT JOIN accounts a ON a.id=t.assignee WHERE t.team_id=$1 ORDER BY t.created_at DESC,t.id`,[team])
  return result.rows
}

async function board(sql:Sql,actor:Account,after:string|null){
  const team=[actor.team_id]
  const {rows:[info]}=await sql.query<{name:string,editorial:boolean,board_version:string}>(
    'SELECT name,editorial,board_version FROM teams WHERE id=$1',team)
  const revision=digest(JSON.stringify([actor,info]))
  if(after===revision)return {unchanged:true}
  const {rows:members}=await sql.query(`SELECT id,display_name AS name,can_edit,admin,editorial_role,disabled,access_version
    FROM accounts WHERE team_id=$1 ORDER BY display_name,id`,team)
  const tasks=await teamTasks(sql,actor.team_id)
  const {rows:projects}=await sql.query('SELECT id,name,archived FROM team_projects WHERE team_id=$1 ORDER BY archived,name',team)
  return {user:actor,projects,team:info.name,editorial:info.editorial,members,tasks,revision}
}

async function changePassword(sql:Sql,user:Account,body:Body):Promise<Result>{
  requireValue(body.actorId===user.id,409,'登录账号已变化，请刷新')
  const {currentPassword,newPassword}=body
  requireValue(typeof currentPassword==='string' && currentPassword.length<=256,400,'请填写原密码')
  requireValue(typeof newPassword==='string' && newPassword.length>=12 && newPassword.length<=256,400,'新密码需为 12 至 256 位')
  requireValue(currentPassword!==newPassword,400,'新密码不能与原密码相同')
  const {rows}=await sql.query<{password_hash:string}>('SELECT password_hash FROM accounts WHERE id=$1',[user.id])
  requireValue(await matches(currentPassword,rows[0].password_hash),400,'原密码错误')
  await sql.query('UPDATE accounts SET password_hash=$2 WHERE id=$1',[user.id,await hashPassword(newPassword)])
  await sql.query('DELETE FROM sessions WHERE account_id=$1',[user.id])
  return {data:{ok:true},cookie:''}
}

async function setDisabled(sql:Sql,user:Account,id:string,body:Body){
  requireValue(user.admin,403,'需要团队管理员权限')
  requireValue(body.actorId===user.id,409,'登录账号已变化，请刷新')
  requireValue(typeof body.disabled==='boolean',400,'请选择成员状态')
  requireValue(id!==user.id,403,'不能停用自己')
  const result=await sql.query(`UPDATE accounts SET disabled=$3
    WHERE id=$1 AND team_id=$2 AND NOT admin RETURNING id`,[id,user.team_id,body.disabled])
  requireValue(result.rows.length,404,'可管理的成员不存在')
  if(body.disabled){
    await sql.query('DELETE FROM sessions WHERE account_id=$1',[id])
    await sql.query('DELETE FROM media_leases WHERE actor=$1',[id])
    await sql.query(`UPDATE hosted_runs SET status='interrupted',revision=revision+1,finished_at=now()
      WHERE owner=$1 AND status='running'`,[id])
  }
  return {data:{ok:true}}
}

async function checkAssignee(sql:Sql,team:string,value:unknown){
  if(value==='' || value==null)return null
  requireValue(typeof value==='string' && uuid.test(value),400,'负责人无效')
  const member=await sql.query('SELECT id FROM accounts WHERE team_id=$1 AND id=$2 AND can_edit AND NOT disabled FOR SHARE',[team,value])
  requireValue(member.rows.length,400,'请选择本团队可编辑的成员')
  return value
}

async function recordEvent(sql:Sql,id:string,actor:string,before:TaskSnapshot|null){
  await sql.query(`INSERT INTO task_events(task_id,version,actor,stage,before_task,after_task)
    SELECT t.id,t.version,$2,t.stage,$3::jsonb,
      jsonb_build_object('title',t.title,'stage',t.stage,'starts',coalesce(t.starts::text,''),'due',coalesce(t.due::text,''),
        'assignee',coalesce(t.assignee::text,''),'owner',coalesce(a.display_name,''),
        'project',coalesce(t.project_id::text,''),'priority',t.priority)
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
    requireValue(body.title!==null && body.starts!==null && body.due!==null && body.assignee!==null && body.stage!==null,400,'请用空字符串清除负责人或截止日')
  }
  const signature = digest(JSON.stringify([taskId ?? null,body.title,body.assignee,body.due,body.stage,body.version,...(body.project!==undefined || body.priority!==undefined?[body.project,body.priority]:[]),...(body.starts!==undefined?['starts',body.starts]:[])]))
  const claim = await sql.query('INSERT INTO task_requests(actor,key,payload) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING key',[actor.id,key,signature])
  if (!claim.rows.length) {
    const {rows} = await sql.query<{payload:string,result:unknown}>('SELECT payload,result FROM task_requests WHERE actor=$1 AND key=$2',[actor.id,key])
    requireValue(rows[0].payload === signature,409,'该请求编号已用于其他操作')
    return {data:rows[0].result,replayed:true}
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
    const starts=body.starts===undefined?old.starts:date(body.starts)??''
    requireValue(!starts || starts<=due,400,'设置开始日后，截止日不能早于开始日或留空')
    const assignee=body.assignee===undefined || body.assignee===old.assignee
      ? old.assignee : (await checkAssignee(sql,actor.team_id,body.assignee))??''
    const {project,priority}=await placement(sql,actor,body,old)
    requireValue(starts!==old.starts || project!==old.project || priority!==old.priority || title!==old.title || stage!==old.stage || due!==old.due || assignee!==old.assignee,400,'任务内容没有变化')
    before={starts:old.starts,priority:old.priority,project:old.project,title:old.title,stage:old.stage,due:old.due,assignee:old.assignee,owner:old.owner}
    version=old.version+1
    await sql.query('UPDATE tasks SET title=$2,assignee=$3,due=$4,stage=$5,version=$6,project_id=$7,priority=$8,starts=$9 WHERE id=$1',[id,title,assignee||null,due||null,stage,version,project||null,priority,starts||null])
  } else {
    const assignee=await checkAssignee(sql,actor.team_id,body.assignee)
    const {project,priority}=await placement(sql,actor,body)
    const starts=date(body.starts),due=date(body.due)
    requireValue(!starts || (due && starts<=due),400,'设置开始日后，截止日不能早于开始日或留空')
    await sql.query("INSERT INTO tasks(id,team_id,title,assignee,due,stage,project_id,priority,starts) VALUES($1,$2,$3,$4,$5,'待处理',$6,$7,$8)",
      [id,actor.team_id,field(body,'title',140),assignee,due,project||null,priority,starts])
  }
  await recordEvent(sql,id,actor.id,before)
  await notify(sql,actor,id)
  const result = {id,version}
  await sql.query('UPDATE task_requests SET result=$3::jsonb WHERE actor=$1 AND key=$2',[actor.id,key,JSON.stringify(result)])
  return {data:result,replayed:false}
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
  await notify(sql,actor,id)
  return {imported:true}
}

export async function api(db: Database, method: string, path: string, body: Body, cookie: string,after:string|null=null): Promise<Result> {
  return db.transaction(async sql => {
    if(method==='POST' && path==='/search'){
      await sql.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      return {data:await search(sql,cookie,body.query)}
    }
    if(method==='POST' && path==='/open')return {data:await recordOpen(sql,body)}
    if (method === 'POST' && (path === '/login' || path === '/register')) return signIn(sql,path,body)
    if (method === 'POST' && path === '/logout') {
      const value = cookie.match(/(?:^|;\s*)appsbases_session=([A-Za-z0-9_-]+)/)?.[1] ?? ''
      await sql.query('DELETE FROM sessions WHERE digest=$1',[digest(value)])
      return {data:{ok:true},cookie:''}
    }
    // A single snapshot binds the marker to the exact members, permissions and tasks returned.
    const readingBoard=method==='GET' && path==='/board'
    if(readingBoard || (method==='GET' && path==='/admin'))await sql.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    const passwordChange=method==='POST' && path==='/password'
    const user=await currentAccount(sql,cookie,passwordChange?'update':method!=='GET')
    if(method==='GET' && path==='/admin')return {data:await administration(sql,user)}
    if(method==='POST' && path.startsWith('/admin/'))return {data:await adminAction(sql,user,path,body)}
    if(method==='GET' && path==='/identity')return {data:{id:user.id}}
    if(path==='/hub'||path.startsWith('/hub/')){
      const data=await hub(sql,user,method,path,body,after)
      if(path.startsWith('/hub/messages/') && (method==='POST'||method==='DELETE')){
        const channel=path.slice('/hub/messages/'.length)
        return {data,change:{team:user.team_id,sender:user.id,peer:channel==='team'?null:channel}}
      }
      return {data}
    }
    if(passwordChange)return changePassword(sql,user,body)
    if(path==='/desk' || path.startsWith('/desk/') || path==='/projects' || path.endsWith('/comments')){
      return {data:await workspace(sql,user,method,path,body)}
    }
    if(path==='/brief/archive')return {data:await archive(sql,user,method,body,after)}
    if(method==='GET' && (path==='/brief/day' || path==='/brief/week'))return {data:await brief(sql,user,path.endsWith('week'))}
    if(readingBoard)return {data:await board(sql,user,after)}
    if(method==='GET' && path==='/report'){
      const {rows}=await sql.query<{name:string}>('SELECT name FROM teams WHERE id=$1',[user.team_id])
      const tasks=await teamTasks(sql,user.team_id)
      return {data:{...teamReport(tasks,rows[0].name,new Date()),actorId:user.id}}
    }
    if (method === 'POST' && path === '/imports') return {data:await importTask(sql,user,body)}
    if (method === 'POST' && path === '/invitations') {
      requireValue(user.admin,403,'需要团队管理员权限')
      requireValue(typeof body.canEdit === 'boolean',400,'请选择成员权限')
      if(body.actorId!==undefined)requireValue(body.actorId===user.id,409,'登录账号已切换')
      const invite=await issueInvite(sql,user.team_id,body.canEdit)
      const {rows:[ticket]}=await sql.query<{id:string}>('SELECT invite_id AS id FROM invitations WHERE digest=$1',[digest(invite)])
      await audit(sql,user,(body.canEdit?'签发可编辑邀请':'签发只读邀请')+' · '+ticket.id.slice(-8))
      return {data:{invite}}
    }
    const [,resource,id,action] = path.split('/')
    if (id) requireValue(uuid.test(id),404,'资源不存在')
    if(method==='PATCH' && resource==='members' && id && path==='/members/'+id+'/status'){
      await memberAccess(sql,user,id,body)
      const result=await setDisabled(sql,user,id,body)
      await audit(sql,user,body.disabled?'停用账号':'恢复账号',id)
      return result
    }
    if (method==='PATCH' && resource==='members' && id && path==='/members/'+id+'/editorial') {
      requireValue(user.admin,403,'需要团队管理员权限')
      const team=await sql.query('SELECT id FROM teams WHERE id=$1 AND editorial',[user.team_id])
      requireValue(team.rows.length,403,'当前团队无站点内容管理权限')
      requireValue(typeof body.role==='string' && ['none','editor','publisher'].includes(body.role),400,'编辑角色无效')
      await memberAccess(sql,user,id,body)
      const member=await sql.query('UPDATE accounts SET editorial_role=$3 WHERE id=$1 AND team_id=$2 AND NOT disabled RETURNING id',[id,user.team_id,body.role])
      requireValue(member.rows.length,404,'成员不存在')
      await audit(sql,user,body.role==='publisher'?'授予发布权限':body.role==='editor'?'设为作品编辑者':'取消作品权限',id)
      return {data:{ok:true}}
    }
    if (method === 'PATCH' && resource === 'members' && id && path === '/members/'+id) {
      requireValue(user.admin,403,'需要团队管理员权限')
      requireValue(typeof body.canEdit === 'boolean',400,'请选择成员权限')
      await memberAccess(sql,user,id,body)
      const {rows} = await sql.query('UPDATE accounts SET can_edit=$3 WHERE id=$1 AND team_id=$2 AND NOT disabled AND NOT admin RETURNING id',[id,user.team_id,body.canEdit])
      requireValue(rows.length,404,'可管理的成员不存在')
      await audit(sql,user,body.canEdit?'授予任务编辑权':'改为任务只读',id)
      return {data:{ok:true}}
    }
    if (method === 'POST' && path === '/tasks') return changeTask(sql,user,body)
    if (method === 'PATCH' && resource === 'tasks' && id && path === '/tasks/'+id) return changeTask(sql,user,body,id)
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
