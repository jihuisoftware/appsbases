import {requireValue,type Account} from './auth.ts'
import type {Database,Sql} from './db.ts'
import {teamDate} from '../shared/operations.ts'

export async function brief(sql:Sql,user:Pick<Account,'id'|'team_id'>,weekly:boolean,now=new Date()){
  const date=teamDate(now)
  const monday=new Date(date)
  if(weekly)monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7)
  const start=monday.toISOString().slice(0,10)
  const {rows}=await sql.query<{title:string,stage:string,owner:string,priority:string,due:string,project:string,created:boolean,completed:boolean,changed:boolean}>(`
    WITH changes AS (
      SELECT e.task_id,bool_or(e.version=1) AS created,
        bool_or(e.stage='已完成' AND e.before_task->>'stage' IS DISTINCT FROM '已完成') AS completed
      FROM task_events e JOIN tasks t ON e.task_id=t.id
      WHERE t.team_id=$1 AND e.occurred_at>=($2::date::timestamp AT TIME ZONE 'Asia/Shanghai')
      AND e.occurred_at<(($3::date+1)::timestamp AT TIME ZONE 'Asia/Shanghai')
      GROUP BY e.task_id
    )
    SELECT t.title,t.stage,t.priority,t.due::text,coalesce(a.display_name,'待指派') AS owner,
      p.name AS project,c.created,c.completed,c.task_id IS NOT NULL AS changed
    FROM tasks t LEFT JOIN changes c ON c.task_id=t.id
    LEFT JOIN accounts a ON a.id=t.assignee LEFT JOIN team_projects p ON p.id=t.project_id
    WHERE t.team_id=$1 AND (t.stage<>'已完成' OR c.task_id IS NOT NULL)
    ORDER BY t.due NULLS LAST,t.created_at,t.id`,[user.team_id,start,date])
  const changes=rows.filter(t=>t.changed)
  const pending=rows.filter(t=>t.stage!=='已完成')
  const finished=changes.filter(t=>t.completed && t.stage==='已完成')
  const late=pending.filter(t=>t.due && t.due<date)
  const section=(title:string,tasks:typeof rows)=>'## '+title+'（'+tasks.length+'）\n'+(tasks.map(t=>
    '- '+(t.project?'['+t.project+'] ':'')+t.title+' · '+t.owner+' · '+t.priority+' · '+t.stage+(t.due?' · '+t.due:'')).join('\n')||'暂无')
  const text=['# 团队'+(weekly?'周报 '+start+' 至 ':'日报 ')+date+'（上海时间）',
    '新增 '+changes.filter(t=>t.created).length+' 项，完成 '+finished.length+' 项，变动 '+changes.length+' 项，当前未完成 '+pending.length+' 项，逾期 '+late.length+' 项。',
    section('本期完成',finished),section('逾期跟进',late),section('其他待办',pending.filter(t=>!t.due || t.due>=date))].join('\n\n')
  return {actorId:user.id,text}
}

// Store only local task summaries. No automatic model calls or external delivery.
export async function generateDue(db:Database,now=new Date()){
  const date=teamDate(now)
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',hourCycle:'h23'}).format(now))
  if(hour<18)return
  const friday=new Date(date).getUTCDay()===5
  const {rows}=await db.transaction(sql=>sql.query<{id:string}>(`SELECT t.id FROM teams t
    WHERE auto_briefs AND (SELECT count(*) FROM team_briefs b WHERE b.team_id=t.id AND b.report_date=$1)<$2`,[date,friday?2:1]))
  for(const {id} of rows){
    await db.transaction(async sql=>{
      const enabled=await sql.query('SELECT id FROM teams WHERE id=$1 AND auto_briefs FOR SHARE',[id])
      if(!enabled.rows.length)return
      for(const period of friday?['day','week']:['day']){
        const data=await brief(sql,{id:'',team_id:id},period==='week',now)
        await sql.query(`INSERT INTO team_briefs(team_id,period,report_date,content)
          VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[id,period,date,data.text])
      }
      await sql.query(`DELETE FROM team_briefs WHERE team_id=$1 AND (period,report_date) IN
        (SELECT period,report_date FROM team_briefs WHERE team_id=$1 ORDER BY report_date DESC,period OFFSET 60)`,[id])
    })
  }
}

export async function archive(sql:Sql,user:Account,method:string,body:Record<string,unknown>,key:string|null){
  if(method==='POST'){
    requireValue(user.admin,403,'仅管理员可设置自动报告')
    requireValue(body.actorId===user.id && typeof body.enabled==='boolean',409,'账号或设置已变更')
    await sql.query('UPDATE teams SET auto_briefs=$2 WHERE id=$1',[user.team_id,body.enabled])
  }else requireValue(method==='GET',404,'接口不存在')
  if(key){
    const item=await sql.query(`SELECT content FROM team_briefs WHERE team_id=$1 AND period||'/'||report_date::text=$2`,[user.team_id,key])
    requireValue(item.rows.length,404,'报告已过期或不存在')
    return {actorId:user.id,...item.rows[0]}
  }
  const settings=await sql.query('SELECT auto_briefs AS enabled FROM teams WHERE id=$1',[user.team_id])
  const list=await sql.query(`SELECT period,report_date::text AS date,generated_at FROM team_briefs
    WHERE team_id=$1 ORDER BY report_date DESC,period LIMIT 60`,[user.team_id])
  return {actorId:user.id,admin:user.admin,...settings.rows[0],items:list.rows}
}
