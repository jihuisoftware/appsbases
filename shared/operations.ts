export const stages = ['待处理', '进行中', '已完成'] as const
export type Stage = typeof stages[number]
export type BoardTask = { id: string; title: string; owner: string; due: string; stage: Stage }
export type TaskSnapshot=Omit<BoardTask,'id'> & {assignee:string,starts?:string,project?:string,priority?:string}
export type TeamTask=TaskSnapshot & {
  starts:string,project:string,priority:string,comments:number,id:string,version:number,import_source:string|null,import_key:string|null,original_owner:string|null
}
export type TaskHistory={
  version:number,stage:Stage,actor:string,time:string,action:'import'|'create'|'update',
  before:TaskSnapshot|null,after:TaskSnapshot|null
}
export type TeamReport={generatedAt:string,date:string,text:string,unfinished:string}
export function teamDate(now:Date){
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(now)
}

export function isOverdue(task: BoardTask, date: string) {
  return Boolean(task.due && task.due < date && task.stage !== '已完成')
}

export function summarize(tasks: BoardTask[], date: string) {
  const counts = stages.map(stage => tasks.filter(task => task.stage === stage).length)
  const overdue = tasks.filter(task => isOverdue(task, date))
  const ongoing = tasks.filter(task => task.stage === '进行中')
  function section(title: string, items: BoardTask[]) {
    const lines = items.map(t => '• ' + t.title + ' · ' + (t.owner || '待指派') + (t.due ? ' · ' + t.due : ''))
    return [title, ...(lines.length ? lines : ['暂无'])].join('\n')
  }
  const text = [
    '运营简报 · ' + date,
    stages.map((s, i) => s + ' ' + counts[i] + ' 项').join('，'),
    section('逾期跟进', overdue),
    section('进行中的工作', ongoing)
  ].join('\n\n')
  return { counts, overdueCount: overdue.length, text }
}

export function teamReport(tasks:BoardTask[],team:string,now:Date):TeamReport{
  const date=teamDate(now)
  const time=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',timeStyle:'short',hourCycle:'h23'}).format(now)
  const summary=summarize(tasks,date)
  const pending=tasks.filter(task=>task.stage!=='已完成')
  const lines=pending.map(t=>'• '+t.title+' · '+(t.owner||'待指派')+' · '+t.stage+' · '+(t.due||'未设截止日')+(isOverdue(t,date)?' · 逾期':''))
  const header=team+' · 全团队运营简报 · '+date+' '+time+'（上海时间）'
  const counts=stages.map((stage,i)=>stage+' '+summary.counts[i]+' 项').join('，')
  const list=['未完成任务 '+pending.length+' 项',...lines].join('\n')
  return {
    generatedAt:now.toISOString(),date,
    text:[header,counts+'，逾期 '+summary.overdueCount+' 项',list].join('\n\n'),
    unfinished:[header,list].join('\n\n')
  }
}
