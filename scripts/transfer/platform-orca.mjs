// Only local folder projects. Never infer a worktree ID, select by name, or
// treat a new tab as a business assignment. No prompt or message is sent.
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {complete,hostResult,sessionId} from '../engine/host-response.mjs'
import {digest,read,registry,unique} from '../engine/codex-local.mjs'
import {ensure,same,sha} from '../engine/roots.mjs'
import {under,demand} from '../engine/platform-scope.mjs'
import {registered} from '../engine/platform-native.mjs'
import {publish} from './offline-io.mjs'

const ok=b=>ensure(b,'原生回执、范围或唯一位置待核')
const text=s=>typeof s==='string'&&s.trim()===s&&s.length>0
const exists=p=>!!fs.lstatSync(p,{throwIfNoEntry:false})
function local(...args){
 const data=JSON.parse(execFileSync('orca',[...args,'--environment','local','--json'],{
  encoding:'utf8',maxBuffer:32e6,windowsHide:true,stdio:['ignore','pipe','pipe']}))
 ok(data?.ok===true&&data.result&&!['error','failure','errors','failed'].some(k=>k in data||k in data.result))
 return data.result
}
function inventory(){
 const {projects}=hostResult('project','list')
 const {setups}=hostResult('project','setups','--host','local')
 const {worktrees}=hostResult('worktree','list')
 return {projects,setups,worktrees}
}
function location({projects,setups,worktrees},dir,role){
 const hit=r=>text(r.path)&&same(r.path,dir)
 const found=worktrees.filter(hit),localSetup=setups.filter(hit)
 if(!found.length&&!localSetup.length&&!projects.some(hit))return null
 ok(found.length===1&&localSetup.length===1)
 const [w]=found,[setup]=localSetup,p=unique(projects,p=>p.id===w.projectId)
 ok(w.isArchived===false&&w.hostId==='local'&&w.isMainWorktree===true&&!w.parentWorktreeId&&
  w.displayName===role&&w.path===dir&&text(w.instanceId)&&text(w.repoId)&&
  unique(worktrees,t=>t.instanceId===w.instanceId)&&p?.kind==='folder'&&p.displayName===role&&
  Array.isArray(p.sourceRepoIds)&&p.sourceRepoIds.includes(w.repoId)&&
  setup.hostId==='local'&&setup.path===dir&&setup.setupState==='ready'&&setup.kind==='folder'&&
  setup.projectId===p.id&&setup.repoId===w.repoId&&w.projectHostSetupId===setup.id)
 const repo=local('repo','show','--repo','path:'+dir).repo
 const actual=local('worktree','show','--worktree','path:'+dir).worktree
 ok(repo?.kind==='folder'&&repo.path===dir&&repo.displayName===role&&repo.id===w.repoId&&
  ['id','path','hostId','instanceId','projectId','projectHostSetupId','repoId','displayName','isMainWorktree','isArchived']
   .every(k=>actual?.[k]===w[k]))
 return {id:w.id,project:w.projectId,instance:w.instanceId}
}

function candidates(w,provider){
 const data=local('agent','list','--worktree','id:'+w.id)
 ok(Array.isArray(data.agents)&&data.truncated===false)
 const {hostScope,...page}=data
 ok(hostScope?.hostIds?.length===1&&hostScope.hostIds[0]==='local'&&hostScope.omittedHostIds?.length===0)
 complete(page,data.agents.length,'agents')
 const result=[]
 for(const a of data.agents){
  ok(a.kind==='chat'&&a.hostId==='local'&&a.agent===provider&&a.worktreeId===w.id&&
   !a.archived&&!a.isArchived&&!a.deleted&&!a.isDeleted)
  const id=sessionId(a.orcaSessionId)
  ok(!result.includes(id))
  result.push(id)
 }
 return result.sort()
}
function confirm(id,w,provider,open){
 const data=local('agent','show','orca_session_id:'+id)
 ok(data.kind==='chat'&&sessionId(data.orcaSessionId)===id&&Array.isArray(data.places)&&data.places.length===(open?1:0))
 const {places,kind,orcaSessionId,hostScope,...rest}=data
 if(hostScope)ok(hostScope.hostIds?.length===1&&hostScope.hostIds[0]==='local'&&hostScope.omittedHostIds?.length===0)
 complete(rest,places.length,'places')
 if(!open)return
 const p=data.places[0]
 ok(p.kind==='chat'&&p.hostId==='local'&&p.agent===provider&&p.worktreeId===w.id&&
  sessionId(p.orcaSessionId)===id&&(!p.instanceId||p.instanceId===w.instance)&&
  (!p.projectId||p.projectId===w.project)&&!p.archived&&!p.isArchived&&!p.deleted&&!p.isDeleted)
}
function presence(w,provider){
 const records=registered(w,provider)
 const opened=candidates(w,provider)
 const ids=records.map(r=>r.id)
 ok(opened.every(id=>ids.includes(id)))
 if(ids.length===1)confirm(ids[0],w,provider,opened.includes(ids[0]))
 ok(digest(registered(w,provider))===digest(records))
 return {records,ids,opened}
}

export {confirm as confirmPosition}
// Inspect only one explicitly requested project in this installation.
export function rolePosition(s,role){
 const dir=under(path.dirname(s.workspace),role)
 ok(fs.lstatSync(dir).isDirectory())
 const w=location(inventory(),dir,role)
 ok(w)
 const {records,opened}=presence(w,s.principal.provider)
 return {dir,w,records,opened}
}

function roster(s,w,dir,role,ids){
 // Only a verified management principal may correlate someone else's dispatch
 // record. No enrollment, index repair or training write is performed here.
 if(!s.principal.manager)return null
 try{
  const {managed,clients,rows}=registry(s)
  const retired=read(under(s.center,'global/retired-sessions.json'))
  ok(retired.schema===1&&Array.isArray(retired.items))
  const provider=s.principal.provider
  const matches=rows.filter(r=>r.platform===provider&&r.active===true&&
   (r.workspace===w.id||r.path===dir)&&r.name===role)
  if(!matches.length)return {matched:false,empty:true}
  const [r]=matches,pin=unique(managed.entries,p=>p.key===r.key)
  const link=unique(clients,p=>p.key===r.key)
  ok(matches.length===1&&r.verified===true&&r.project===role&&r.path===dir&&r.workspace===w.id&&
   r.projectId===w.project&&(!r.instanceId||r.instanceId===w.instance)&&
   !r.retired&&!r.archived&&!r.temporary&&!r.subagent&&!r.previousProject&&
   pin?.platform===provider&&pin.scope==='general'&&!pin.previousProject&&
   !managed.missing?.some(p=>p.key===r.key)&&!retired.items.some(p=>p.key===r.key)&&
   r.address==='orca_session_id:'+r.id&&ids.includes(r.id)&&
   link?.identity===digestClient(provider,r.id))
  return {matched:true,id:r.id,version:digest([r,pin,link])}
 }catch{return null}
}
const digestClient=(tool,id)=>sha('orca\0'+tool+'\0'+id).slice(0,20)
function inspect(s,root,r,list){
 const role=r.role,dir=path.join(root,role),provider=s.principal.provider
 const row={role,project:'pending',workspace:'pending',chat:'pending',roster:'pending',
  binding:'本人在原主聊核对',sharing:'按本人组权核对',action:null}
 try{
  if(r.template!=='preserve')return {view:{...row,reason:'请先补齐并核对文件'}}
  ok(fs.lstatSync(under(root,role)).isDirectory())
  const w=location(list,dir,role)
  const here=same(dir,s.workspace)
  if(here)ok(w&&w.id===s.principal.root&&w.project===s.project&&w.instance===s.principal.instance)
  let proof,command
  if(!w){
   row.project=row.workspace='missing'
   command=['repo','add','--kind','folder','--path',dir]
  }else{
   row.project=row.workspace='verified'
   if(here)row.binding='verified'
   row.presence='unknown'
   const {records,ids,opened}=presence(w,provider)
   row.presence=ids.length>1?'multiple':ids.length===0?'absent':opened.length?'open':'registered-unmounted'
   const reg=roster(s,w,dir,role,ids)
   if(reg?.matched)row.roster='matched'
   if(here){
    const me=sessionId(process.env.ORCA_AGENT_SESSION_ID)
    ok(ids.includes(me))
    if(ids.length>1)confirm(me,w,provider,opened.includes(me))
    row.presence=opened.includes(me)?'open':'registered-unmounted'
    row.chat='current'
   }else if(ids.length){
    if(reg?.matched||ids.length===1){
     const chosen=reg?.id??ids[0]
     if(ids.length>1)confirm(chosen,w,provider,opened.includes(chosen))
     row.native=records.find(r=>r.id===chosen).native?'present':'pending'
     row.chat=row.native==='pending'?'pending':reg?.matched?'reuse':'candidate'
     row.presence=opened.includes(chosen)?'open':'registered-unmounted'
     row.next='保留原号，按本人凭据和已有回执核对，不重发、不另建，位置不授职'
    }else{row.chat='ambiguous';row.presence='conflict'}
   }else if(!s.principal.manager||reg?.empty){
    row.chat='absent'
    command=['agent','launch','--surface','chat','--agent',provider,'--worktree','id:'+w.id]
   }
   proof=[w,ids,reg,records.map(({id,native,version})=>({id,native,version})),opened]
  }
  const original=digest(['setup',s.platform,dir,'folder'])
  if(w&&!here){
   const prefix='provision/'+original+'/'
   const previous=under(s.domain,prefix+'claim.json'),completed=under(s.domain,prefix+'receipt.json')
   if(exists(previous)||exists(completed)){
    const receipt=read(completed)
    ok(read(previous).operation===original&&receipt.operation===original&&receipt.instance===w.instance&&
     receipt.workspace===w.id&&receipt.project===w.project)
    row.folderReceipt='matched'
   }
  }
  const operation=w?digest(['setup',s.platform,dir,w]):original
  const slot='provision/'+operation
  const claim=under(s.domain,slot+'/claim.json'),receipt=under(s.domain,slot+'/receipt.json')
  const claimed=exists(claim),done=exists(receipt)
  if(done||claimed){
   row.attempt='pending'
   command=null
   if(w&&!proof[1].length){row.presence='unknown';row.chat='pending'}
   if(done&&claimed&&w){
    const record=read(receipt)
    if(read(claim).operation===operation&&record.operation===operation&&record.instance===w.instance&&
     record.workspace===w.id&&record.project===w.project&&proof[1].includes(record.id)){
     row.attempt='confirmed'
     if(row.chat==='candidate')row.chat='created-location'
    }
   }
  }
  if(w&&command&&!row.folderReceipt){
   row.requires='既有项目须核无归档或在途冲突，禁止从空列表推定缺席'
   row.presence='unknown'
   row.chat='pending'
   command=null
  }
  row.action=command?(w?'chat':'folder'):null
  if(command){
   row.command=['orca',...command,'--environment','local','--json']
  }
  return {view:row,version:digest([row,proof,operation]),operation,claim,receipt,command,w}
 }catch(e){return {view:{...row,action:null,presence:e.message==='原生记录不完整或冲突'?'conflict':'unknown',
  reason:'本岗原生位置、归档、清单或回执待核，禁止重复创建'}}}
}

function launched(result,w,provider){
 ok(['structured','chat'].includes(result.outcome?.kind))
 const ids=new Set()
 if(result.outcome.kind==='structured'){
  ids.add(sessionId(result.outcome.sessionId))
  const h=result.outcome.handle
  ok(h&&(!h.agent||h.agent===provider)&&(!h.worktreeId||h.worktreeId===w.id)&&
   (!h.orcaSessionId||sessionId(h.orcaSessionId)===sessionId(result.outcome.sessionId)))
 }
 for(const p of [result,result.outcome,result.outcome.chat,result.receipt].filter(Boolean)){
  ok(!p.error&&!p.failed&&(!p.kind||['structured','chat'].includes(p.kind))&&(!p.agent||p.agent===provider)&&
   (!p.hostId||p.hostId==='local')&&(!p.worktreeId||p.worktreeId===w.id))
  for(const name of ['orcaSessionId','orca_session_id'])if(name in p)ids.add(sessionId(p[name]))
 }
 ok(ids.size===1)
 const [id]=ids
 const current=presence(w,provider)
 ok(current.ids.length===1&&current.ids[0]===id&&current.records[0].native)
 return id
}
const bytes=data=>Buffer.from(JSON.stringify(data))
export function nativeRoles({scope:s,recheck},plan,o){
 demand(s)
 ensure(!s.sandbox&&s.principal&&(!process.env.ORCA_ENVIRONMENT||process.env.ORCA_ENVIRONMENT==='local')&&
  !process.env.ORCA_PAIRING_CODE,'请在本机原工具核查')
 const scan=()=>{
  const list=inventory()
  return plan.roles.map(r=>inspect(s,plan.root,r,list))
 }
 const rows=scan()
 const token=digest(['orca-local',s.version,plan.token,rows.map(x=>[x.view,x.version])])
 recheck()
 const result={platform:s.platform,identity:'verified',phase:'native',token,roles:rows.map(x=>x.view),
  managed:s.principal.manager,permissionsGranted:false,scheduled:false,applied:0,createdSessions:0,
  complete:false,rosterChanged:false,requires:'只按原授权处理缺项。位置不授职，主聊须各自核对身份；不明先查原回执，不重新创建'}
 if(!o.apply)return result
 ensure(token===o.expect&&s.principal.manager,'须有本端当前管理职责和同次预演；未授权不调用原生写入')
 for(const [i,p] of rows.entries()){
  if(!p.command||p.view.requires)continue
  const row=p.view
  try{
   const current=()=>{recheck();demand(s)}
   current()
   const again=inspect(s,plan.root,plan.roles[i],inventory())
   ok(again.version===p.version&&again.command)
   publish([[p.claim,bytes({operation:p.operation,action:row.action})]],current,undefined,[],undefined,undefined,{sharedParents:true})
   current()
   const dir=under(plan.root,row.role)
   ok(fs.lstatSync(dir).isDirectory())
   const w=location(inventory(),dir,row.role)
   ok(digest(w)===digest(p.w))
   if(w)ok(!presence(w,s.principal.provider).ids.length)
   const raw=local(...p.command)
   const after=location(inventory(),dir,row.role)
   ok(after&&(!w||digest(w)===digest(after)))
   const id=w?launched(raw,w,s.principal.provider):null
   current()
   publish([[p.receipt,bytes({operation:p.operation,instance:after.instance,workspace:after.id,project:after.project,id})]],current)
   row.attempt='confirmed'
   row.project=row.workspace='verified'
   if(w){
    const currentView=presence(w,s.principal.provider)
    ok(currentView.ids.length===1&&currentView.ids[0]===id)
    row.presence=currentView.opened.includes(id)?'open':'registered-unmounted'
    row.chat='created-location';result.createdSessions++
   }
   result.applied++
  }catch{
   row.attempt='pending'
   if(p.w){row.presence='unknown';row.chat='pending'}
   row.reason='首次调用或读回状态待核，保留现有位置与操作，禁止重发'
  }
  delete row.command
  row.action=null
 }
 return result
}
