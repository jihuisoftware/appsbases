import type {ModelChoice} from './work.ts'
import type {ContextRound} from './hosted-context.ts'

export type HostedStatus='running'|'complete'|'limited'|'stopped'|'failed'|'interrupted'
export type HostedRun={
  sources?:string[],id:string,topic:string,ordinal:number,question_id:string,prompt:string,model:string,answer:string,
  status:HostedStatus,revision:number,created_at:string,finished_at:string|null,
  input_tokens:number|null,output_tokens:number|null,first_text_at:string|null,failure_kind:string|null
}
export type HostedTopic={id:string,title:string,updated_at:string}
export type HostedDesk={
  defaultModel?:string,models?:ModelChoice[],user:{id:string,login:string},model:string|null,limit:number,used:number,
  resetAt:string,topics:HostedTopic[],next:string|null
}
export type HostedThread={topic:HostedTopic & {seed:ContextRound[]},runs:HostedRun[],before:number|null}
