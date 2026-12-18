import {useEffect,useState,useRef} from 'react'
import {apiRequest,ApiError} from '../../shared/api'
import {AccountForm} from '../../shared/AccountForm'
import {teamDate} from '../../shared/operations'
import {preparePhoto} from '../../shared/preparePhoto'
import {careKinds,type CareDesk,type PetPage} from '../../shared/products'
import './life.css'

const root='/api/pets/'
const today=()=>teamDate(new Date())
type Pet={id:string,name:string,species:string,owner?:string}
const kilos=(grams:number)=>grams/1000+' kg'
function age(date:string){
  if(!date)return '未填写生日'
  const [y,m,d]=date.split('-').map(Number),[year,month,day]=today().split('-').map(Number)
  const months=Math.max(0,12*(year-y)+month-m-Number(day<d))
  return months?Math.floor(months/12)+' 岁 '+months%12+' 个月':'未满月'
}

export function Care(){
  const [list,set]=useState<Pet[]>([])
  const [actor,login]=useState('')
  const [key,select]=useState(new URLSearchParams(location.search).get('pet')??'')
  const [ready,loaded]=useState(false)
  const [error,fail]=useState('')
  async function load(){
    try{
      const mine=await apiRequest<{user:{id:string},pets:Pet[]}>(root)
      const family=await apiRequest<{actorId:string,shared:Pet[]}>(root+'care')
      if(mine.user.id!==family.actorId)throw Error('账号已变化')
      login(family.actorId);set([...mine.pets,...family.shared]);fail('')
    }catch(e){if(!(e instanceof ApiError && e.status===401))fail((e as Error).message)}
    finally{loaded(true)}
  }
  useEffect(()=>{void load()},[])
  const pet=list.find(p=>p.id===key)??list[0]
  if(!ready)return <p>正在读取照护档案…</p>
  if(!actor)return <>{error}<AccountForm loginHeading="登录照护中心" onSignedIn={load}/></>
  return <section className="pet-life">
    <div className="toolbar"><h2>照护中心</h2><a className="button" href="?view=private">建档与记录日常</a></div>
    {pet?<><label>选择照护档案<select value={pet.id} onChange={e=>select(e.target.value)}>
      {list.map(p=><option key={p.id} value={p.id}>{p.name} · {p.species} · {p.owner?'来自 '+p.owner:'我的宠物'} · {p.id.slice(-6)}</option>)}</select></label>
      <CarePanel key={actor+pet.id} actor={actor} pet={pet}/></>:<p>先在私人账号档案建档，或让家人将你加入共同照护。</p>}
  </section>
}
function CarePanel({actor,pet}:{actor:string,pet:Pet}){
  const [data,set]=useState<CareDesk>()
  const [busy,lock]=useState(false)
  const [error,fail]=useState('')
  const [kind,choose]=useState<string>('体重')
  const [filter,show]=useState('')
  const path=root+'care/'+pet.id
  const generation=useRef(0)
  async function load(){
    const ticket=++generation.current
    const result=await apiRequest<CareDesk>(path)
    if(ticket!==generation.current)return
    if(result.actorId!==actor)throw Error('账号已变化，请重新打开')
    set(result);fail('')
  }
  async function run(body?:object,form?:HTMLFormElement){
    lock(true)
    try{
      if(body)await apiRequest(path,'POST',{actorId:actor,version:data?.pet.care_version,...body})
      await load()
      form?.reset()
    }catch(e){
      if(e instanceof ApiError && [401,403,404].includes(e.status))set(undefined)
      fail((e as Error).message)
    }finally{lock(false)}
  }
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden)void run()}
    void run()
    const timer=setInterval(refresh,30000)
    window.addEventListener('focus',refresh)
    return ()=>{clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[])
  if(!data)return <p role="status">{error||'正在载入…'}</p>
  const weights=data.items.filter(r=>r.kind==='体重').slice(0,30).reverse()
  const total=data.items.filter(r=>r.kind==='消费').reduce((sum,r)=>sum+r.amount!,0)
  const pending=data.items.filter(r=>r.kind==='提醒'&&!r.done).reverse()
  const high=Math.max(1,...weights.map(w=>w.amount!)),low=Math.min(high,...weights.map(w=>w.amount!))
  const points=weights.map((w,i)=>[10+i*300/Math.max(1,weights.length-1),94-(w.amount!-low)*80/Math.max(1,high-low)])
  const money=kind==='消费',weight=kind==='体重'
  const page=data.page
  return <>
    <div className="care-banner"><div><h2>{pet.name}</h2><p>{data.pet.breed||pet.species} · {age(data.pet.birthday)}</p></div>
      <div>最新体重<strong>{weights.length?kilos(weights.at(-1)!.amount!):'—'}</strong></div>
      <div>累计消费<strong>¥ {(total/100).toFixed(2)}</strong></div>
      <div>待办提醒<strong>{pending.length} 项</strong></div>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="controls"><button disabled={busy} onClick={()=>void run()}>刷新照护记录</button>
      {data.items.length>0 && <span className="badge">首次记录</span>}{weights.length>=3 && <span className="badge">成长观察员</span>}
      {data.items.some(r=>r.done) && <span className="badge">守约达人</span>}
      {data.items.length>=10 && <span className="badge">十次陪伴</span>}
    </div>
    {!!pending.length && <section className="panel"><h3>近期提醒 · 上海日期</h3>{pending.map(r=>
      <div className="life-row" key={r.id}><span className={r.day<=today()?'late':''}>{r.day}　{r.note}</span>
      <button disabled={busy} onClick={()=>void run({action:'done',id:r.id,done:true})}>完成提醒</button></div>)}</section>}
    <div className="care-grid">
      <form className="panel" onSubmit={e=>{
        e.preventDefault()
        const form=e.currentTarget,fields=Object.fromEntries(new FormData(form))
        void run({...fields,kind,id:crypto.randomUUID(),action:'add',amount:Math.round(Number(fields.amount)*(money?100:1000))},form)
      }}>
        <h3>新增照护记录</h3>
        <label>记录类型<select value={kind} onChange={e=>choose(e.target.value)}>{careKinds.map(k=><option key={k}>{k}</option>)}</select></label>
        <label>{kind==='提醒'?'提醒日期':'记录日期'}<input type="date" required name="day" defaultValue={today()} max={kind==='提醒'?undefined:today()}/></label>
        {(money||weight) && <label>{money?'金额（元）':'体重（千克）'}<input key={kind} type="number" name="amount" required min={money?'0.01':'0.001'} step={money?'0.01':'0.001'}/></label>}
        <label>照护说明<textarea name="note" maxLength={800} required={!money&&!weight}/></label>
        <button className="primary" disabled={busy}>保存照护记录</button>
      </form>
      <div className="panel"><h3>成长曲线 · 最近 30 次</h3>
        {weights.length?<><svg viewBox="0 0 320 110" role="img" aria-label="体重记录，按记录顺序排列">
          {[15,55,95].map(y=><path key={y} d={'M10 '+y+' H310'} stroke="#dfe9e1"/>)}
          <polyline points={points.map(p=>p.join(',')).join(' ')} stroke="#24684e" strokeWidth="3" fill="none"/>
          {points.map(([cx,cy],i)=><circle key={i} cx={cx} cy={cy} r={4} fill="#20583f"><title>{weights[i].day} · {kilos(weights[i].amount!)}</title></circle>)}
        </svg><div className="section-row"><small>{weights[0].day}</small><small>{weights.at(-1)!.day}</small></div>
        <p>最低 {kilos(low)} · 最高 {kilos(high)}</p></>:<p>记录首次体重，开始跟踪成长。</p>}
      </div>
    </div>
    <section className="panel"><div className="section-row"><h3>照护账本</h3><select aria-label="照护筛选" value={filter} onChange={e=>show(e.target.value)}>
      <option value="">全部记录</option>{careKinds.map(k=><option key={k}>{k}</option>)}</select></div>
      {data.items.filter(r=>!filter||filter===r.kind).map(r=><div key={r.id} className="life-row">
        <div><small>{r.day} · {r.name}</small><p>{r.kind} {r.kind==='消费'?'¥'+(r.amount!/100).toFixed(2):r.kind==='体重'?kilos(r.amount!):r.done?'已完成':''}　{r.note}</p></div>
        {(r.author===actor||data.owner) && <button disabled={busy} onClick={()=>{if(confirm('删除这条照护记录？'))void run({action:'remove',id:r.id})}}>删除</button>}
      </div>)}
    </section>
    {data.owner && <>
      <details className="panel"><summary>成长相册 · 最近 {data.album.length} 张私人日常照片</summary>
        <div className="care-album">{data.album.map(r=><figure key={r.id}><img loading="lazy" alt="私人日常照片" src={root+pet.id+'/entries/'+r.id+'/photo?version='+r.version}/><figcaption>{new Date(r.day).toLocaleDateString()}</figcaption></figure>)}</div>
      </details>
      <details className="panel"><summary>基本资料与家庭共管</summary>
        <form key={data.pet.care_version} onSubmit={e=>{e.preventDefault();void run({action:'profile',...Object.fromEntries(new FormData(e.currentTarget))})}}>
          <label>品种<input name="breed" defaultValue={data.pet.breed} maxLength={60}/></label>
          <label>出生日期<input type="date" name="birthday" max={today()} defaultValue={data.pet.birthday}/></label>
          <button disabled={busy}>保存基本资料</button>
        </form><p>授权后，同团队家人能查看基本资料及整个照护账本，添加照护记录、完成提醒。私人日常、相册和导出仍仅主人可见。</p>
        {data.members.map(m=><div key={m.id} className="life-row">{m.name} · {m.id.slice(-8)}
          <button disabled={busy} onClick={()=>{if(confirm((m.granted?'撤销':'授予')+m.name+' 的照护权限？'))void run({action:'family',member:m.id,granted:!m.granted})}}>{m.granted?'撤销授权':'加入共同照护'}</button>
        </div>)}
      </details>
      <details className="panel"><summary>公开宠物主页 · {page?.visible?'已开启':'未公开'}</summary>
        <p>任何人都可以查看公开昵称、介绍和另行发表的动态。关闭后主页和动态一起隐藏，重新公开后恢复。</p>
        <form key={data.pet.care_version} onSubmit={e=>{
          e.preventDefault()
          if(confirm('确认公开这份宠物主页？'))void run({action:'page',visible:true,...Object.fromEntries(new FormData(e.currentTarget))})
        }}>
          <label>公开昵称<input name="nickname" maxLength={40} required defaultValue={page?.nickname??pet.name}/></label>
          <label>公开介绍<textarea name="intro" maxLength={300} defaultValue={page?.intro}/></label>
          <div className="controls"><button className="primary" disabled={busy}>确认公开主页</button>
            {page?.visible && <><a className="text-link" href={'?view=square&page='+page.id}>进入主页并发动态</a>
              <button type="button" disabled={busy} onClick={()=>void run({action:'page',nickname:page.nickname,intro:page.intro,visible:false})}>关闭公开主页</button></>}
          </div>
        </form>
      </details>
    </>}
  </>
}

export function Square(){
  const target=new URLSearchParams(location.search).get('page')
  const [data,set]=useState<{actorId:string|null,pages:PetPage[]}>()
  const [error,fail]=useState('')
  const [busy,lock]=useState(false)
  const requestNumber=useRef(0)
  const [following,filter]=useState(false)
  const path=root+'square'
  async function load(){
    const ticket=++requestNumber.current
    const result=await apiRequest<NonNullable<typeof data>>(path+(target?'?page='+encodeURIComponent(target):''))
    if(ticket===requestNumber.current){set(result);fail('')}
  }
  useEffect(()=>{
    let active=true
    const refresh=()=>{if(active&&!document.hidden)void load().catch(e=>{fail(e.message);set(undefined)})}
    refresh()
    const timer=setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[])
  async function post(page:string,body:object,form?:HTMLFormElement){
    lock(true)
    try{
      const file=form?new FormData(form).get('photo'):null
      const photo=file instanceof File&&file.size?(await preparePhoto(file,false,true)).url:null
      await apiRequest(path,'POST',{actorId:data?.actorId,page,photo,...body})
      await load();form?.reset()
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  return <section className="pet-life"><div className="toolbar"><h2>宠物动态广场</h2><div className="controls">
    {target?<a href="?view=square">全部主页</a>:data?.actorId && <button aria-pressed={following} onClick={()=>filter(!following)}>我的关注</button>}
    <a className="button" href="?view=care">管理我的主页</a></div></div>
    {error && <p role="alert">{error}</p>}
    {data && !data.actorId && <details className="panel"><summary>登录后可关注、点赞和评论</summary><AccountForm onSignedIn={load}/></details>}
    {!data?.pages.length && !error && <p>暂无公开动态。</p>}
    {data?.pages.filter(p=>!following||p.following).map(p=><article className="panel" key={p.id}>
      <div className="section-row"><h2><a href={'?view=square&page='+p.id}>{p.nickname} ↗</a></h2>
        {data.actorId && !p.mine && <button disabled={busy} onClick={()=>void post(p.id,{action:'follow',active:!p.following})}>{p.following?'取消关注':'关注'}</button>}</div>
      <p>{p.intro}</p>
      {p.mine && <form onSubmit={e=>{
        e.preventDefault()
        if(confirm('确认将这些文字和所选照片公开给所有访客？'))void post(p.id,{action:'post',id:crypto.randomUUID(),content:new FormData(e.currentTarget).get('content')},e.currentTarget)
      }}><label>新动态<textarea required name="content" maxLength={800}/></label>
        <label>公开照片（可选）<input type="file" name="photo" accept="image/png,image/jpeg"/></label><button disabled={busy}>发表公开动态</button>
      </form>}
      {p.posts.map(r=><section className="pet-publication" key={r.id}>
        <small>{new Date(r.created_at).toLocaleString()}</small><p>{r.content}</p>{r.photo && <img src={r.photo} alt={p.nickname+'的动态照片'}/>}
        <div className="controls">{data.actorId && <button disabled={busy} aria-pressed={r.liked} onClick={()=>void post(p.id,{action:'like',post:r.id,active:!r.liked})}>喜欢 {r.likes}</button>}
        {p.mine && <button disabled={busy} onClick={()=>{if(confirm('删除这条动态及关联评论？'))void post(p.id,{action:'remove',post:r.id})}}>删除动态</button>}</div>
        {r.replies.map(c=><p key={c.id}><strong>{c.name}</strong>　{c.content} {(p.mine||c.mine)&&<button disabled={busy} onClick={()=>void post(p.id,{action:'removeReply',post:r.id,id:c.id})}>移除评论</button>}</p>)}
        {data.actorId && <form onSubmit={e=>{e.preventDefault();void post(p.id,{action:'reply',post:r.id,id:crypto.randomUUID(),content:new FormData(e.currentTarget).get('content')},e.currentTarget)}}>
          <label>公开评论（展示昵称）<input required maxLength={400} name="content"/></label><button disabled={busy}>发表评论</button>
        </form>}
      </section>)}
    </article>)}
  </section>
}
