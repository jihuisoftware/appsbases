import {test} from 'node:test'
import assert from 'node:assert/strict'
import {projects} from '../shared/projects.ts'
import {productEntry,parseEntries} from '../shared/releases.ts'

test('集成版和静态版采用各自可用的入口，直播默认只开放咨询',()=>{
  for(const p of projects){
    const integrated=productEntry(p,false)
    const standalone=productEntry(p,true)
    if(p.slug==='orange-streaming'){
      assert.equal(standalone.type,'mail')
      assert.equal(integrated.type,'mail')
      assert.match(standalone.href,/^mailto:/)
    }else{
      assert.equal(integrated.href,'../../apps/'+p.slug+'/')
      assert.equal(standalone.href,p.slug==='homepage'?'#screens':'#sample')
      assert.doesNotMatch(standalone.note,/可直接使用|本机可用|可直接浏览/)
    }
    const url='https://'+p.slug+'.example.com/start/'
    const custom=parseEntries(JSON.stringify({[p.slug]:url}))
    assert.equal(productEntry(p,true,custom).href,url)
    assert.equal(productEntry(p,false,custom).href,url)
    for(const type of ['contact','soon']){
      const entry=productEntry(p,false,parseEntries(JSON.stringify({[p.slug]:type})))
      assert.equal(entry.type,type==='soon'?'soon':'mail')
      assert.match(entry.href,/^mailto:/)
    }
  }
})

test('无效的入口配置不能进入发布包',()=>{
  for(const value of ['{}[]','[]','null','{"other":"contact"}','{"homepage":"http://example.org/"}',
    '{"homepage":"https://me:pass@example.org/"}','{"homepage":"https://example.org/?secret=private"}',
    '{"homepage":"javascript:void(0)"}','{"homepage":false}']){
    assert.throws(()=>parseEntries(value))
  }
})
