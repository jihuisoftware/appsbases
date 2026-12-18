import {developerName,projects} from './projects'

export function lookup(text: string) {
  if (/开发者|开发方|开发单位|谁开发|谁做的|哪家公司/.test(text)) return `APPSBASES.com 的项目由${developerName}开发。`
  const words = text.toLowerCase().trim().split(/[\s，、？?]+/).filter(Boolean)
  const matches = projects.filter(p => words.some(w => [p.name, p.label, p.summary].some(field =>
    field.toLowerCase().includes(w) || w.includes(field.toLowerCase()))))
  if (!matches.length && !/项目|目录|全部|介绍/.test(text)) return '项目查询支持项目名或关键词，例如「流媒体」「智能体」。如需自由对话，请连接本机 Ollama。'
  return (matches.length ? matches : projects).map(p => p.name + '\n' + p.summary).join('\n\n')
}
