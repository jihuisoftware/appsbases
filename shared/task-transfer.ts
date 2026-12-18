import { stages, type BoardTask } from './operations.ts'

export const transferFormat = 'appsbases.operations.tasks'
export const maxTransferBytes = 4 * 1024 * 1024

export function validSource(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 255) return false
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value
  } catch { return false }
}

export function taskIssue(value: unknown): string {
  if (typeof value !== 'object' || value === null) return '记录格式无效'
  const row = value as Record<string,unknown>
  if (typeof row.id !== 'string' || !row.id.trim() || row.id.length > 128 || row.id.includes('\0')) return '原任务编号无效'
  if (typeof row.title !== 'string' || !row.title.trim() || row.title.length > 140 || row.title.includes('\0')) return '任务名称无效'
  if (!stages.some(stage => stage === row.stage)) return '未知任务状态'
  if (typeof row.owner !== 'string' || row.owner.length > 256 || row.owner.includes('\0')) return '原负责人字段无效'
  if (typeof row.due !== 'string') return '截止日期无效'
  if (row.due) {
    const time = Date.parse(row.due)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.due) || row.due.startsWith('0000') || !Number.isFinite(time)
      || new Date(time).toISOString().slice(0,10) !== row.due) return '截止日期无效'
  }
  return ''
}

export function inspectTasks(rows: unknown[]) {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || !('id' in row) || typeof row.id !== 'string') continue
    if (seen.has(row.id)) duplicates.add(row.id)
    seen.add(row.id)
  }
  return rows.map((row, index) => {
    const task = row as BoardTask | null
    const issue = taskIssue(task) || (duplicates.has(task!.id) ? '来源中有重复任务编号' : '')
    const title = typeof task?.title === 'string' && task.title ? task.title : '第 ' + (index + 1) + ' 条记录'
    return {title, issue, task: issue ? null : task}
  })
}

export function readTransferFile(text: string): {source: string, tasks: unknown[]} {
  let data
  try { data = JSON.parse(text) } catch { throw Error('文件内容不是有效的 JSON') }
  if (data?.format !== transferFormat || data.version !== 1 || !validSource(data.source) || !Array.isArray(data.tasks)) {
    throw Error('请选择 OPERATION-AGENT 导出的第 1 版任务文件')
  }
  return {source:data.source, tasks:data.tasks}
}

