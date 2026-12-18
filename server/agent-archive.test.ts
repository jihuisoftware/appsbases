import test from 'node:test'
import assert from 'node:assert/strict'
import {snapshotOf} from '../shared/agent-archive.ts'

test('旧版智能体主题只复制预览字段，保留顺序、中文和中断状态',()=>{
  const topic={title:'主题',draft:'私人草稿',endpoint:'应忽略',messages:[
    {role:'user',content:'问题',id:'local',unused:true},
    {role:'assistant',content:'未完的回答',model:'旧模型',status:'stopped',retry:true},
    {role:'assistant',content:'',status:'failed'}
  ]}
  assert.deepEqual(snapshotOf(topic),{title:'主题',messages:[
    {role:'user',content:'问题'},{role:'assistant',content:'未完的回答',model:'旧模型',status:'stopped',retry:true},
    {role:'assistant',content:'',status:'failed'}]})
  for(const row of [null,{role:'user',content:'\0'}, {role:'assistant',content:'',status:'unknown'},
    {role:'assistant',content:'',finishedAt:'无效'}, {role:'user',content:'中'.repeat(140000)}]){
    assert.throws(()=>snapshotOf({title:'主题',messages:[row]}))
  }
})
