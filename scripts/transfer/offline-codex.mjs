import fs from 'node:fs'
import path from 'node:path'
import {initialPaths,idFor} from '../engine/core.mjs'
import {ordinary,defaults,sha,ensure,same} from '../engine/roots.mjs'
import {center,home,projects} from './snapshot.mjs'
import {readRows,reconcile} from './dispatch.mjs'
import {authorizeManager,nativeRoster,participantRoster} from './codex-roster.mjs'
import {retiredSessions} from '../sessions/session-identity.mjs'
import {label,checkPeople} from './offline-people.mjs'
export function relations(live,registered){
 const rows=reconcile(live,[],undefined,true)
 ensure(live.length&&rows.length===live.length-1&&rows.every(r=>r.verified),'直属或配对缺失')
 const keep=registered.filter(x=>x.active===true&&(!Object.hasOwn(x,"retired")||x.retired===false))
 ensure(rows.length===keep.length,'登记与当前范围不符')
 ensure(live.every(x=>x.id&&x.key&&x.path),'身份不完整')
 const result=live.map(x=>{
  ensure(x.platform==='codex'&&x.provider==='codex'&&x.side==='desktop'&&x.rootStamp,'缺少完整的本机实例')
  const r=rows.find(y=>y.id===x.id)
  if(r){
   const matches=keep.filter(y=>y.id===r.id||y.key===r.key)
   ensure(matches.length===1&&["shared","business","delegated"].every(k=>!(k in matches[0])||matches[0][k]===false)&&(!("requester" in matches[0])||matches[0].requester===r.manager)&&['key','id','project','name','workspace','projectId','manager','managerId','managerKey','managerWorkspace','pair','path','provider','platform','side']
    .every(k=>matches[0][k]===r[k]),'独立登记与原生身份不一致')
  }
  const job=x.project==="调度"
  const duty=r?keep.find(y=>y.key===r.key).duty:"主对话"
  ensure(typeof duty==="string"&&/^[\p{L}\p{N} ·_-]{1,64}$/u.test(duty),"职责需核验")
  if(r&&x.project===x.name&&['开发','质检','测试'].includes(x.project)&&x.manager==='综合/综合')ensure(keep.find(y=>y.key===r.key).duty==='主对话','独立主管职责缺证')
  if(job)ensure(["临时执行","独立核验","新增成员"].includes(duty)&&keep.find(y=>y.key===r.key).business===false,"缺调度非业务职责")
  return {nonBusiness:job,project:x.project,name:x.name,key:x.key,id:idFor(x.id),manager:x.manager,group:x.group,
   source:sha(JSON.stringify([x.rootStamp,x.id,x.key,x.manager,x.project,x.name,x.group,duty,r&&keep.find(y=>y.key===r.key)?.generation])),duty,
   pair:r?.pair?label(live.find(y=>'orca_session_id:'+y.id===r.pair)):null}
 })
 checkPeople(result)
 return result
}
export function current(){
 const ctx=initialPaths({project:defaults(home).workspace})
 authorizeManager(ctx)
 const {live,recheck}=nativeRoster(ctx,true)
 const registered=readRows(center),retired=retiredSessions(ctx)
 const managed=JSON.parse(ordinary(path.join(center,'global/managed-sessions.json')))
 ensure(managed.schema===1,'管理登记版本不符')
 for(const x of live){
  const all=managed.entries.filter(y=>y.key===x.key)
  ensure(all.length===1&&all[0].platform==='codex'&&all[0].scope==='general'&&all[0].active!==false&&
   (!Object.hasOwn(all[0],'retired')||all[0].retired===false)&&
   !retired.has(x.key)&&!managed.missing?.some(y=>y.key===x.key),'登记缺失或停用')
 }
 const people=relations(live,registered)
 const owner=ordinary(path.join(center,"global/management.json"))
 return {people,live,recheck:()=>{
  recheck();authorizeManager(ctx)
  ensure(owner.equals(ordinary(path.join(center,"global/management.json"))),"主管权限变化")
  ensure(JSON.stringify(readRows(center))===JSON.stringify(registered)&&
   JSON.stringify(JSON.parse(ordinary(path.join(center,'global/managed-sessions.json'))))===JSON.stringify(managed)&&
   live.every(x=>!retiredSessions(ctx).has(x.key)),'采集期间名册变化')
 }}
}

export function participants(roots,{coordination=false}={}){
 const ctx=initialPaths({project:roots.workspace})
 const owner=JSON.parse(ordinary(path.join(roots.center,'global/management.json')))
 ensure(owner.schema===1&&owner.platform==='codex'&&owner.access==='all-sessions','主管权限不符')
 const {actor,rows}=participantRoster(ctx,owner.key,true,true)
 const registered=readRows(roots.center)
 const people=relations(rows,registered),target=people.find(x=>x.key===actor.key)
 const managed=JSON.parse(ordinary(path.join(roots.center,'global/managed-sessions.json')))
 ensure(target&&people.some(x=>x.key===owner.key&&label(x)==='综合/综合'),'主管登记不符')
 const peers=people.filter(x=>['综合/综合',label(target),target.manager,target.pair].includes(label(x)))
 ensure(managed.schema===1&&peers.every(x=>managed.entries.filter(y=>y.key===x.key).length===1&&
  managed.entries.some(y=>y.key===x.key&&y.scope==='general'&&y.platform==='codex'&&y.active!==false&&
   (!Object.hasOwn(y,'retired')||y.retired===false))&&
  !managed.missing?.some(y=>y.key===x.key)&&!retiredSessions(ctx).has(x.key)),'当前登记待核')
 if(coordination)for(const x of people){
  const pins=managed.entries.filter(y=>y.key===x.key)
  ensure(pins.length===1&&pins[0].scope==='general'&&pins[0].platform==='codex'&&
   pins[0].active!==false&&(!Object.hasOwn(pins[0],'retired')||pins[0].retired===false)&&!pins[0].previousProject&&
   (pins[0].project??pins[0].label)===x.project,'调度登记缺失或身份冲突')
 }
 ensure(same(actor.path,process.cwd()),'当前目录不符')
 const proof=Object.fromEntries(registered.filter(x=>x.active).map(r=>[r.key,sha(JSON.stringify([r.verified,r.required,r.version,r.generation,r.status,r.history]))]))
 return {authority:sha(JSON.stringify(owner)),key:actor.key,target,chain:peers.map(x=>x.source).sort(),people,proof}
}
export function self(roots){
 const {people,proof,...subject}=participants(roots)
 return subject
}
export const codex={platform:'codex',version:1,current,self}
