import {Care,Square} from './Life'
import { useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { useSaved } from '../../shared/storage'
import { Workspace } from '../../shared/ui'
import {PrivatePets} from './PrivatePets'
import {activities,species as petSpecies,type LegacyEntry as Entry,type LegacyPet as Pet} from '../../shared/pets'

const timeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle:'medium', timeStyle:'short' })

function Journal({ pet, add }: { pet: Pet, add: (entry: Entry) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    add({
      id: crypto.randomUUID(),
      activity: String(data.get('activity')),
      note: String(data.get('note')).trim(),
      time: new Date().toISOString()
    })
    form.reset()
  }
  return <section className="panel">
    <div className="section-row"><h2>{pet.name}的日常</h2><span>{pet.species}</span></div>
    <form className="separated" onSubmit={submit}>
      <label>活动<select name="activity">{activities.map(activity => <option key={activity}>{activity}</option>)}</select></label>
      <label>备注（可选）<textarea name="note" maxLength={1000} rows={2}/></label>
      <button className="primary">记一笔</button>
    </form>
    <h3 className="separated">日常记录</h3>
    {pet.entries.length ? <ol className="pet-log">{pet.entries.map(entry => <li key={entry.id}>
      <strong>{entry.activity}</strong><time dateTime={entry.time}>{timeFormat.format(new Date(entry.time))}</time>
      {entry.note && <p>{entry.note}</p>}
    </li>)}</ol> : <p className="empty">还没有记录。</p>}
  </section>
}

function LocalPets() {
  const [pets, savePets] = useSaved<Pet[]>('pet-street.pets', [])
  const [selected, select] = useSaved('pet-street.selected', '')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const current = pets.find(p => p.id === selected) ?? pets[0]

  function createPet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    const species = String(new FormData(event.currentTarget).get('species'))
    const pet: Pet = { id:crypto.randomUUID(), name:name.trim(), species, entries:[] }
    savePets(previous => [...previous, pet])
    select(() => pet.id)
    setName('')
    setAdding(false)
  }

  return <>
    <div className="toolbar"><h2>我的宠物</h2><span className="muted">档案和日常记录保存在当前浏览器</span></div>
    <div className="split agent-layout">
      <aside className="panel"><div className="section-row"><h3>宠物档案</h3>{pets.length > 0 && <button onClick={() => setAdding(true)}>添加宠物</button>}</div>
        {pets.length > 0 && <div className="items">{pets.map(pet =>
          <button className="item" key={pet.id} aria-pressed={pet.id === current?.id} onClick={() => select(() => pet.id)}>{pet.name} · {pet.species}</button>
        )}</div>}
        {(!pets.length || adding) && <form className="separated" onSubmit={createPet}>
          <label>宠物名字<input required maxLength={40} value={name} onChange={event => setName(event.target.value)}/></label>
          <label>种类<select name="species">{petSpecies.map(species => <option key={species}>{species}</option>)}</select></label>
          <div className="controls"><button className="primary" disabled={!name.trim()}>建立档案</button>
          {pets.length > 0 && <button type="button" onClick={() => { setAdding(false); setName('') }}>取消</button>}</div>
        </form>}
      </aside>
      {current ? <Journal key={current.id} pet={current} add={entry =>
        savePets(previous => previous.map(pet => pet.id === current.id ? {...pet, entries:[entry, ...pet.entries]} : pet))
      }/> : <section className="panel"><h2>日常记录</h2><p className="empty">为第一只宠物建立档案后，就可以记录它的日常。</p></section>}
    </div>
  </>
}
function PetStreet() {
  const view=new URLSearchParams(location.search).get('view')||'local'
  const account=view==='private'
  return <Workspace slug="pet-street"><nav className="controls" aria-label="档案范围">
    <a className="button" aria-current={view==='local'?'page':undefined} href="?view=local">本机记录</a>
    <a className="button" aria-current={account?'page':undefined} href="?view=private">私人账号档案</a>
    <a className="button" aria-current={view==='care'?'page':undefined} href="?view=care">照护中心</a>
    <a className="button" aria-current={view==='square'?'page':undefined} href="?view=square">动态广场</a>
  </nav>{view==='care'?<Care/>:view==='square'?<Square/>:account?<PrivatePets/>:<LocalPets/>}</Workspace>
}
createRoot(document.getElementById('root')!).render(<PetStreet/>)
