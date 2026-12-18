import type {ServerResponse} from 'node:http'
import type {Database} from './db.ts'
import {currentAccount} from './auth.ts'

export type Change={team:string,sender:string,peer:string|null}

// Only signal that the inbox may have changed. Messages are fetched through
// the authenticated API, even when a notification arrived on an older session.
export function updates(db:Database){
  const clients=new Map<ServerResponse,{team:string,actor:string}>()
  async function subscribe(cookie:string,response:ServerResponse){
    const user=await db.transaction(sql=>currentAccount(sql,cookie))
    if(response.destroyed)return
    response.setHeader('Content-Type','text/event-stream')
    response.setHeader('X-Accel-Buffering','no')
    response.write('retry: 1500\n\n: connected\n\n')
    clients.set(response,{team:user.team_id,actor:user.id})
    const heartbeat=setInterval(()=>response.write(': ping\n\n'),25000)
    // Reconnect periodically to revalidate membership and login.
    const timeout=setTimeout(()=>response.end(),120000)
    response.once('close',()=>{
      clients.delete(response)
      clearInterval(heartbeat);clearTimeout(timeout)
    })
  }
  function notify(change:Change){
    for(const [response,user] of clients){
      if(change.team!==user.team)continue
      if(change.peer && change.sender!==user.actor && change.peer!==user.actor)continue
      if(!response.writableNeedDrain)response.write('data: refresh\n\n')
    }
  }
  function close(){for(const response of clients.keys())response.end()}
  return {subscribe,notify,close}
}
