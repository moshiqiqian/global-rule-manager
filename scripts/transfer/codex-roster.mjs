import {currentRoot,pinRoot} from '../sessions/workspace-instance.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {idFor,json,get} from '../engine/core.mjs'
import {hostThread,requireManager} from '../catalog/access.mjs'
import {formalWorkspaces} from '../sessions/codex-projects.mjs'
import {check,cli,inventoryAt,projects} from './snapshot.mjs'

import {retiredSessions} from '../sessions/session-identity.mjs'
import {historicalKeys} from '../sessions/instance-history.mjs'

// 用独立原生集合及管理登记反查。异端要有唯一宿主行，失联不能充当停用。
function coverage(ctx,trees,rows,raw,native){
 const reg=get(ctx,'global/managed-sessions.json',null)
 check(reg?.schema===1&&Array.isArray(reg.entries)&&Array.isArray(reg.missing??[]),'管理登记待核')
 const dirs=new Set([...projects,'调度'].map(p=>path.join(ctx.project,p)))
 const live=new Map(rows.map(r=>[r.key,r])),gone=retiredSessions(ctx)
 const pins=reg.entries.filter(p=>p.platform==='codex'&&p.scope==='general'&&
  (p.label==='综合'||dirs.has(path.join(ctx.project,p.project||''))||!p.project))
 const extras=pins.filter(p=>!live.has(p.key))
 const past=historicalKeys(ctx,extras,rows,native)
 const keys=new Set([...pins.map(p=>p.key),...live.keys()])
 for(const h of raw){
  if(h.provider!=='codex'||h.deleted||!trees.some(t=>t.id===h.workspaceId&&dirs.has(t.path)&&!t.isArchived&&t.hostId==='local'))continue
  check(typeof h.thread==='string'&&h.thread,'宿主主线程待核')
  const key=idFor('codex\0'+h.thread)
  if(native.has(key)||pins.some(p=>p.key===key))keys.add(key)
 }
 for(const [key,dir] of native)if(dirs.has(dir))keys.add(key)
 for(const p of reg.missing??[])if(p.scope==='general'&&(!p.platform||p.platform==='codex'))keys.add(p.key)
 const excluded=[]
 // 本端原生线程或在用登记优先触发冲突；异端行不能抹去独立本端依据。
 for(const h of raw){
  if(h.provider!=='claude'||h.deleted||!trees.some(t=>t.id===h.workspaceId&&dirs.has(t.path)&&!t.isArchived&&t.hostId==='local'))continue
  check(h.thread&&raw.filter(a=>a.thread===h.thread).length===1,'异端身份不唯一，待核')
  const key=idFor('codex\0'+h.thread)
  check(!keys.has(key)&&!native.has(key)&&!reg.entries.some(p=>p.key===key&&p.platform==='codex'),'本端登记或主线程与宿主端别冲突，待核')
  excluded.push('异端隔离')
 }
 for(const key of keys){
  const dir=native.get(key),r=live.get(key),pin=pins.filter(p=>p.key===key)
  const matches=raw.filter(h=>h.thread&&idFor('codex\0'+h.thread)===key)
  if(r){
   check(matches.length===1&&pin.length===1&&r.project===(pin[0].project??pin[0].label)&&
    !(reg.missing??[]).some(p=>p.key===key)&&!gone.has(key),'管理登记缺失、重复或停用')
   continue
  }
  let reason
  if(gone.get(key)?.platform==='codex'&&!pin.length&&!reg.missing?.some(p=>p.key===key))reason='已登记停用'
  else if(past.has(key))reason=ctx.inactiveHistory?.has(key)?'已核拆分实例有删除标记，仅保留历史':'已核拆分历史实例'

  check(reason,'管理登记或原生主线程缺对应宿主，待核，禁止成包')
  excluded.push(reason)
 }
 return excluded.sort()
}
function roster(portable=false){
 let raw
 const list=cli('worktree','list')
 check(Array.isArray(list?.worktrees)&&!list.truncated&&
  (list.totalCount===undefined||list.totalCount===list.worktrees.length),'宿主工作区清单不完整')
 const trees=list.worktrees
 const rows=inventoryAt(path.join(process.env.APPDATA,'orca/agent-session-domain.db'),()=>trees,true,portable,value=>{raw=value})
 return {trees,rows,raw}
}
function verify(ctx,{trees,rows,raw},all,owner,portable=false){
 const current=idFor('codex\0'+hostThread(ctx))
 const roots=rows.filter(r=>r.project==='综合'&&r.name==='综合')
 check(roots.length===1&&roots[0].key===(owner??current),'主管宿主身份不符')
 const expected=all?rows:owner?rows.filter(r=>r.key===current||r.key===owner):roots
 const native=formalWorkspaces(ctx,portable&&all?null:new Set(expected.map(r=>r.key)))
 if(portable&&all)Object.defineProperty(rows,"excluded",{value:coverage(ctx,trees,rows,raw,native)})
 const seen=new Map()
 for(const r of expected){
  const workspaces=trees.filter(x=>x.id===r.workspace)
  const t=workspaces[0]
  check(workspaces.length===1&&t.hostId==='local'&&!t.isArchived&&
   t.id===r.projectId.slice(5)+'::'+r.path&&path.isAbsolute(r.path)&&
   (!all||r.path===path.join(ctx.project,r.project))&&
   fs.lstatSync(r.path).isDirectory()&&path.relative(r.path,fs.realpathSync.native(r.path))===''&&
   rows.filter(x=>x.key===r.key||x.id===r.id).length===1&&native.get(r.key)===r.path,
   '原生主线程或工作区身份不一致，禁止迁移')
  const {places}=cli('agent','show','orca_session_id:'+r.id)
  check(places[0].worktreeId===r.workspace&&places[0].hostId==='local'&&places[0].kind==='chat','缺唯一活动位置')
  if(!seen.has(t.id))seen.set(t.id,currentRoot(t,trees))
  const stamp=seen.get(t.id)
  pinRoot(ctx,t,stamp)
  if(stamp){
   if(r.key===current)check(r.id===process.env.ORCA_AGENT_SESSION_ID?.replace(/^orca_session_id:/i,''),'当前会话和主线程不符')
   r.rootStamp=stamp
  }
 }
 if(all)check(projects.every(p=>rows.some(r=>r.project===p||portable&&r.project==='综合'&&r.name===p&&rows.some(a=>a.project==='调度'))),'五项目在用身份不完整')
 return rows
}

// 外部实例文件不能参与主管的身份判定。
export function authorizeManager(ctx){
 try{
  requireManager(ctx)
  verify(ctx,roster(),false)
 }catch{throw Error('综合主管身份、权限或宿主登记未核实')}
}

export function nativeRoster(ctx,portable=false){
 const read=()=>verify(ctx,roster(portable),true,undefined,portable)
 const live=read()
 const signature=rows=>json([rows.map(r=>json(r)).sort(),rows.excluded??[]])
 const initial=signature(live)
 return {live,recheck(){
  check(signature(read())===initial,'宿主名册或原生身份已变化，禁止迁移')
 }}
}

export function participantRoster(ctx,owner,all=true,portable=false){
 check(owner,"主管登记缺失")
 const rows=verify(ctx,roster(portable),all,owner,portable)
 const actor=rows.find(r=>r.key===idFor('codex\0'+hostThread(ctx)))
 check(actor&&actor.id===process.env.ORCA_AGENT_SESSION_ID?.replace(/^orca_session_id:/i,''),'当前宿主与主线程不符')
 return {rows,actor}
}
