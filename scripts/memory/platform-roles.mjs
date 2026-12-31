// Read existing registrations only. The caller has already matched the live ACP
// handle, project instance and local binding. None of them confers a group role.
import fs from 'node:fs'
import {sha,ensure} from '../engine/roots.mjs'
import {digest,registry,read,unique,load,decode} from '../engine/codex-local.mjs'
import {under} from '../engine/platform-scope.mjs'
import {externalDoc} from '../engine/external-paths.mjs'
import {registered} from '../engine/platform-native.mjs'
import {visibleLines,sharedTitle,legacySection} from './shared-markdown.mjs'
import {known as ids} from './platform-read.mjs'

const keyOK=k=>typeof k==='string'&&/^[a-f0-9]{20}$/.test(k)
const active=r=>r&&!r.retired&&!r.revoked&&!r.temporary&&!r.subagent&&!r.archived&&!r.previousProject&&
 (!Object.hasOwn(r,'active')||r.active===true)&&(!Object.hasOwn(r,'enabled')||r.enabled===true)
const check=ok=>ensure(ok,'本端登记缺失或冲突')
const exists=file=>!!fs.lstatSync(file,{throwIfNoEntry:false})

export const reportsTo=(p,h)=>p.managerKey===h.key&&p.managerId===h.id&&p.managerWorkspace===h.workspace&&
 p.manager===h.project+'/'+h.name
// The issuer pins the exact approved grant in the controlled roster. Neither
// the policy file by itself nor a role name is a source of authority.
export function management(s,a,use,reg){
 const provider=a.provider
 if(provider==='codex'){
  const manager=read(under(s.center,'global/management.json'))
  check(s.platform==='codex'&&use==='find'&&a.manager&&active(manager)&&manager.schema===1&&
   manager.platform===provider&&manager.access==='all-sessions'&&keyOK(manager.key)&&manager.key===a.key)
  return {manager,reg:roleRegistry(s,a)}
 }
 check(['antigravity','opencode','opencode2'].includes(provider)&&s.platform===(provider==='opencode2'?'opencode':provider))
 const bytes=load(under(s.center,'global/management/'+provider+'.json'))
 const manager=JSON.parse(decode(bytes))
 const {source,key,access,projectId,workspace,instanceId}=manager
 const instant=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
 const now=Date.now()
 check(manager.schema===1&&active(manager)&&manager.active===true&&manager.approved===true&&
  manager.platform===provider&&keyOK(key)&&typeof source==='string'&&/^[\w.-]{1,128}$/.test(source)&&
  (!['find','register'].includes(use)||key===a.key)&&
  Array.isArray(access)&&access.includes(use)&&new Set(access).size===access.length&&
  access.every(k=>['find','register','groups','native'].includes(k))&&
  (manager.effectiveAt===undefined||instant(manager.effectiveAt)&&Date.parse(manager.effectiveAt)<=now)&&
  (manager.expiresAt===undefined||instant(manager.expiresAt)&&now<Date.parse(manager.expiresAt)))
 reg??=roleRegistry(s,a)
 const pin=unique(reg.managed.entries,p=>p.platform===provider&&active(p)&&active(p.management)&&p.management.active===true)
 check(pin&&pin.key===key&&pin.label==='综合'&&pin.scope==='general'&&pin.management.approved===true&&
  pin.management.source===source&&pin.management.sha256===sha(bytes))
 const master=reg.subject(key),r=master.row
 const p=a.name==='综合'?a:a.primary('综合')
 check(r.project==='综合'&&r.path===p.dir&&r.projectId===projectId&&projectId===p.project&&
  r.workspace===workspace&&workspace===p.root&&instanceId===p.instance&&
  (r.instanceId??r.instance)===instanceId&&(r.instance===undefined||r.instance===instanceId))
 const live=unique(registered({id:workspace,project:projectId,instance:instanceId},provider),x=>x.id===r.id)
 check(live?.native&&live.key===key)
 return {manager,master,reg}
}
export function roleRegistry(s,a){
 const provider=a.provider
 const client=sid=>sha('orca\0'+provider+'\0'+sid).slice(0,20)
 const get=f=>read(under(s.center,f))
 const {managed,clients,rows,schema}=registry(s)
 const retired=get('global/retired-sessions.json')
 check(retired.schema===1&&Array.isArray(retired.items)&&retired.items.every(p=>keyOK(p?.key)))
 function subject(k){
  const pin=unique(managed.entries,p=>p.key===k)
  const row=unique(rows,p=>p.key===k)
  check(keyOK(k)&&active(pin)&&pin.platform===provider&&!pin.section&&
   /^\d{4}-\d\d-\d\d$/.test(pin.day)&&new Date(pin.day).toISOString().slice(0,10)===pin.day&&
   (pin.label==='其他'||pin.project===undefined)&&
   !managed.missing?.some(p=>p.key===k)&&!retired.items.some(p=>p.key===k)&&
   active(row)&&!row.legacyUnverified&&row.active===true&&row.verified===true&&
   (row.platform===provider||provider==='codex'&&row.platform===undefined)&&
   typeof row.id==='string'&&row.id.trim()&&row.address==='orca_session_id:'+row.id&&
   unique(rows,p=>p.id===row.id||p.address===row.address)&&row.workspace&&row.projectId&&row.path&&
   typeof row.name==='string'&&row.name.trim()&&!/历史|已解散|子代理/.test(row.name)&&
   (pin.label==='其他'?pin.project===row.project:pin.label===row.project)&&
   (pin.scope==='quote'?pin.label==='报价':pin.scope==='general'&&['其他','综合'].includes(pin.label)))
  const link=unique(clients,p=>p.key===k||p.identity===client(row.id))
  check(active(link)&&link.key===k&&link.identity===client(row.id)&&
   (!Object.hasOwn(link,'platform')||link.platform===provider))
  if(row.project===a.name)check(row.projectId===a.project&&row.workspace===a.root&&row.path===a.dir&&
   (row.instanceId===undefined||row.instanceId===a.instance)&&(row.instance===undefined||row.instance===a.instance))
  return {pin,row,link}
 }
 return {subject,rows,managed,schema}
}

export function membership(s,{actor:a,id,key:native},signal,use='groups'){
 const provider=a.provider
 const key=sha(provider+'\0'+signal).slice(0,20)
 const get=f=>read(under(s.center,f))
 let reason='缺本端受管登记、客户端或有效派单'
 try{
  check(!a.child&&digest([provider,signal])===native)
  const reg=roleRegistry(s,a),{subject,managed}=reg
  const me=subject(key),r=me.row
  reason='本端派单与本人、项目或工作区实例不符'
  check(r.id===id&&r.project===a.name)
  reason='缺本端唯一在用管理人、授权原件或适用范围'
  const {manager,master}=management(s,a,use,reg)
  reason='缺本端显式组成员和在用负责人依据'
  const cfg=get('global/session-groups.json')
  check(cfg.schema===1&&Array.isArray(cfg.groups))
  const groups=[]
  // A foreign role is separate only when its registered owner proves that
  // fact. An ambiguous owner or duplicate on this tool cannot be ignored.
  const local=cfg.groups.filter(g=>{
   const owner=unique(managed.entries,p=>p.key===g.owner)
   return !['antigravity','opencode','opencode2','codex'].includes(owner?.platform)||
    owner.platform===provider||(g.platform&&g.platform!==owner.platform)
  })
  for(const g of local){
   if(!Object.hasOwn(ids,g.id)||!(g.owner===key||Array.isArray(g.members)&&g.members.includes(key)))continue
   try{
    check(active(g)&&(!Object.hasOwn(g,'platform')||g.platform===provider)&&
     Array.isArray(g.members)&&g.members.every(keyOK)&&new Set([g.owner,...g.members]).size===g.members.length+1&&
     unique(local,x=>x.id===g.id||x.owner===g.owner))
    const head=subject(g.owner),role=key===g.owner?'owner':'member'
    const independent=['development','testing'].includes(g.id)&&head.pin.label==='其他'
    check(head.pin.scope===me.pin.scope&&(independent||head.pin.label===(g.id==='quote'?'报价':'综合'))&&
     (g.scope===undefined||g.scope===me.pin.scope))
    const evidence=[me,g,head,manager,master]
    if(g.id!=='quote'){
     if(g.id==='coordination')check(manager.key===g.owner&&me.pin.label==='综合')
     else{
      const projects=g.id==='development'?['开发','质检']:['测试']
      reason='缺本端组负责人、成员直属或岗位实例依据'
      check(projects.includes(head.row.name)&&reportsTo(head.row,master.row))
      const lead=me.pin.label==='综合'||independent&&r.project===r.name?me:subject(r.managerKey)
      check(projects.includes(lead.row.name)&&reportsTo(lead.row,master.row)&&
       [g.owner,...g.members].includes(lead.row.key)&&(lead===me||lead.row.name===r.project&&reportsTo(r,lead.row)))
      if(independent){
       check(master.row.name==='综合'&&lead.pin.label==='其他'&&me.pin.label==='其他'&&projects.includes(r.project))
       for(const row of new Set([head.row,lead.row,master.row])){
        const place=a.primary(row.project)
        check(row.name===row.project&&row.path===place.dir&&row.workspace===place.root&&row.projectId===place.project&&
         (row.instanceId??row.instance)===place.instance&&(row.instance===undefined||row.instance===place.instance))
        const record=unique(registered({id:place.root,project:place.project,instance:place.instance},provider),x=>x.id===row.id)
        check(record?.native&&record.key===row.key)
        evidence.push(record.version)
       }
      }else check(lead.pin.label==='综合')
      evidence.push(lead)
      if(g.id==='development'){
       reason='缺本端开发与质检组逐人见证或代次不符'
       const w=get('state/group-memory/development-members.json')
       check(w.schema===1&&Array.isArray(w.members)&&(w.platform===undefined||w.platform===provider))
       for(const row of [r,head.row,lead.row]){
        const p=unique(w.members,x=>x.key===row.key||x.id===row.id)
        check(active(p)&&(p.platform===undefined||p.platform===provider)&&!w.stopped?.some(x=>x.key===row.key||x.id===row.id)&&
         (row.generation===undefined||Number.isSafeInteger(row.generation)&&row.generation>0)&&
         ['key','id','workspace','project','managerKey','generation'].every(k=>p[k]===row[k]))
        evidence.push(p)
       }
      }
     }
    }
    groups.push({id:g.id,owner:g.owner,role,provider,label:head.pin.label,
     ...(independent?{project:head.row.project}:{}),version:digest(evidence)})
   }catch{/* An unproved role never grants a lookup, including a metadata probe. */}
  }
  if(groups.length)return {groups}
 }catch{/* An incomplete register must not block independent personal or public reads. */}
 return {groups:[],reason}
}

// Only the designated owner's unique, visible sharing section is eligible.
// A withdrawn or externally managed source must never fall back to an old page.
async function approved(s,g,docs,recheck){
 if(docs.length!==ids[g.id].length||docs.some(d=>visibleLines(d.text).some(sharedTitle)))return []
 const file=rel=>under(s.center,rel)
 if(exists(file('state/group-sources/'+g.id)))return []
 const ptr=read(file('state/bindings/'+g.provider+'/'+g.owner+'.json'))
 check(ptr.label===g.label&&!ptr.section&&[8,12,20].some(n=>ptr.name===g.label+'-'+g.owner.slice(0,n)))
 const base='conversations/'+g.provider+'/'+ptr.name+'/'
 const scope=read(file(base+'scope.json'))
 if(g.project)check(active(ptr)&&scope.project===g.project&&(ptr.project===undefined||ptr.project===g.project)&&
  (ptr.platform===undefined||ptr.platform===g.provider))
 check(active(scope)&&scope.schema===1&&scope.key===g.owner&&scope.platform===g.provider&&!scope.section&&
  scope.label===g.label&&scope.scope===(g.id==='quote'?'quote':'general'))
 const route=read(file(base+'sources.json'))
 check(route.schema===1&&Array.isArray(route.ids)&&route.ids.includes('C01')&&
  Array.isArray(route.local)&&route.local.includes('RULES.md'))
 const {publicRuleLines}=await import('./public-rules.mjs')
 recheck()
 const text=decode(load(file(base+'RULES.md')))
 return legacySection(text).unique?publicRuleLines(text):[]
}

export async function groupView({scope:s,recheck},item,expect){
 const groups=s.groups.filter(g=>!item||item==='group:'+g.id)
 ensure(!item||groups.length===1,s.groupReason||'缺本端该组的有效授权')
 const collect=async()=>{
  const result=[]
  for(const g of groups){
   const docs=[]
   for(const id of ids[g.id]){
    recheck()
    const {locator}=externalDoc(id)
    try{
     const bytes=load(under(s.center,locator.slice(7))),text=decode(bytes)
     if(text.trim())docs.push({id,locator,version:sha(bytes),text})
    }catch{/* A missing or inaccessible original does not authorize a substitute. */}
   }
   recheck()
   let rules=[]
   try{rules=await approved(s,g,docs,recheck)}catch{/* No approved section. */}
   result.push({id:g.id,role:g.role,documents:docs.map(({text,...d})=>d),rules,sharedRead:rules.length>0,
    authorizesAction:false})
  }
  return result
 }
 const reports=await collect(),version=digest([s.version,item,reports])
 recheck()
 ensure((!expect||expect===version)&&(!groups.length||digest(reports)===digest(await collect())),'授权或共享来源发生变化')
 recheck()
 if(!item)return {groups:reports,version}
 const document=reports[0]
 return {platform:s.platform,document,version,permissionsGranted:false,
  ...(!document.sharedRead?{pending:true,reason:'缺可核的适用原件或负责人批准的共享要点'}:{})}
}
