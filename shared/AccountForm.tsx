import {useState} from 'react'
import {apiRequest} from './api'

export function AccountForm({onSignedIn,loginHeading='团队登录'}:{onSignedIn:()=>Promise<void>,loginHeading?:string}) {
  const [register,setRegister]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  return <section className="panel editor"><div className="section-row"><h2>{register ? '接受团队邀请' : loginHeading}</h2>
    <button disabled={busy} onClick={()=>{setRegister(!register);setError('')}}>{register ? '已有账号' : '使用邀请码'}</button></div>
    {error && <p role="alert">{error}</p>}<form key={String(register)} className="separated" onSubmit={async e=>{
      e.preventDefault()
      const data=Object.fromEntries(new FormData(e.currentTarget))
      setBusy(true);setError('')
      try {
        await apiRequest('/api/operations/'+(register?'register':'login'),'POST',data)
        await onSignedIn()
      } catch(e){setError(e instanceof Error ? e.message : '操作失败，请重试')} finally{setBusy(false)}
    }}>
      {register && <><label>邀请码<input name="invite" autoComplete="off" required/></label><label>显示名称<input name="name" maxLength={60} required/></label></>}
      <label>登录名<input name="login" autoComplete="username" maxLength={80} required/></label>
      <label>密码<input name="password" type="password" minLength={register ? 12 : 1} maxLength={256} autoComplete={register?'new-password':'current-password'} placeholder={register ? '至少 12 位' : undefined} required/></label>
      <button disabled={busy} className="primary">{register?'加入团队':'登录'}</button>
    </form></section>
}
