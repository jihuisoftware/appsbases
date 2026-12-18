import {useState} from 'react'
import {blocks,initialLayout,type Layout,type Block} from '../../shared/products'

export function LayoutEditor({value=initialLayout,change}:{value?:Layout,change:(next:Layout)=>void}){
  const [drag,pick]=useState<Block>()
  function move(block:Block,index:number){
    const order=value.order.filter(v=>v!==block)
    order.splice(index,0,block)
    change({...value,order})
  }
  return <details className="layout-editor">
    <summary>可视化装修</summary>
    <div className="form-grid">
      <label>标题对齐<select value={value.center?'center':'left'} onChange={e=>change({...value,center:e.target.value==='center'})}>
        <option value="left">靠左</option><option value="center">居中</option></select></label>
      <label>字体<select value={value.serif?'serif':'sans'} onChange={e=>change({...value,serif:e.target.value==='serif'})}>
        <option value="sans">简洁黑体</option><option value="serif">书刊衬线</option></select></label>
      <label>封面比例<select value={value.cover} onChange={e=>change({...value,cover:e.target.value as Layout['cover']})}>
        <option value="wide">宽幅 4∶1</option><option value="tall">标准 2∶1</option></select></label>
      <label>相册列数<select value={value.columns} onChange={e=>change({...value,columns:Number(e.target.value)})}>
        {[1,2,3,4].map(n=><option key={n} value={n}>{n} 列</option>)}</select></label>
    </div>
    <p>拖动区块或使用箭头调整顺序。取消勾选的内容保留在草稿，发布时从主页隐藏。</p>
    {value.order.map((key,i)=><div className="block-sort" key={key} draggable
      onDragStart={()=>pick(key)} onDragEnd={()=>pick(undefined)}
      onDragOver={e=>{if(drag)e.preventDefault()}} onDrop={e=>{e.preventDefault();if(drag)move(drag,i);pick(undefined)}}>
      <label className="inline"><input type="checkbox" checked={!value.hidden.includes(key)} onChange={e=>change({...value,
        hidden:e.target.checked?value.hidden.filter(b=>b!==key):[...value.hidden,key]})}/>{blocks[key]}</label>
      <button type="button" aria-label={'上移'+blocks[key]} disabled={!i} onClick={()=>move(key,i-1)}>↑</button>
      <button type="button" aria-label={'下移'+blocks[key]} disabled={i===value.order.length-1} onClick={()=>move(key,i+1)}>↓</button>
    </div>)}
    <button type="button" onClick={()=>change(initialLayout)}>恢复默认布局</button>
  </details>
}
