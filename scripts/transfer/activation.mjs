import {createHash} from 'node:crypto'
import {rootStamp} from '../sessions/workspace-instance.mjs'

const check=(ok)=>{if(!ok)throw Error('首次激活关联、主线程或直属权限待核')}
const text=x=>typeof x==='string'&&x.trim()===x&&!!x

// A trusted adapter joins independent evidence. Never consume a report or CLI flags as proof.
export function activation(a,e,previous){
 check(e&&e.authorized===true&&e.current===true&&e.main===true&&e.platform==='codex'&&
  e.manager===a.manager&&e.id===a.id&&e.workspace===a.workspaceId&&
  [e.id,e.thread,e.managerKey,e.launchId,e.manager,e.key].every(text)&&
  e.operation?.launchId===e.launchId&&e.operation.id===a.id&&e.operation.workspace===a.workspaceId&&
  e.root.id===a.workspaceId&&e.root.displayName===a.project&&e.cwd===e.root.path&&
  e.key===createHash('sha256').update('codex\0'+e.thread).digest('hex').slice(0,20))
 const root=rootStamp(e.root,[e.root])
 check(root&&e.unique===true&&Array.isArray(e.places)&&e.places.length<=1)
 const digest=createHash('sha256').update(JSON.stringify([root,e.id,e.thread,e.key,e.launchId,e.manager,e.managerKey])).digest('hex')
 check(!previous||previous===digest)
 if(!e.places.length)return {digest,active:false}
 const p=e.places[0]
 check([p,e].every(x=>['agent','platform','provider'].every(k=>!(k in x)||x[k]==='codex')&&['isArchived','archived'].every(k=>!(k in x)||x[k]===false)))
 check(p.orcaSessionId===a.id&&p.worktreeId===a.workspaceId&&p.kind==='chat'&&p.hostId==='local')
 return {digest,active:true}
}
