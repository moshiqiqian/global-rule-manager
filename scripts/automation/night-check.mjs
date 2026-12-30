import {day,get,hash,json,set,withLock} from '../engine/core.mjs'
import {certified,assess,acceptReview} from './night-proof.mjs'
import {policy,attributed} from './night-uses.mjs'
import {guardChain,startChain} from './night-history.mjs'
import {intent} from '../engine/intent.mjs'
import {nightMark} from '../engine/local-records.mjs'
import {dailyPermit,managerPolicy,isManager} from '../catalog/access.mjs'

const digest=x=>hash(json(x))
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const check=x=>{if(!x)throw new Error('夜间核查依据待复核')}
const kinds=['runtime','rule','unjustified-retest','serial','duplicate','shared','reference','index','recurrence']
const domainPath=d=>{
 check(d==='general'||d==='quote')
 return (d==='quote'?'state/quote/':'')+'state/night-check.json'
}
const idOf=x=>digest([x.domain,x.platform,x.subject,x.origin])
const requestOf=x=>digest([x.id,x.owner,x.attempt,x.version,x.action])
const blank=d=>({mark:nightMark,domain:d,items:{},revision:0})
const within=(ctx,d,f)=>withLock(ctx,'night-'+d,()=>{
 const file=domainPath(d),load=()=>get(ctx,file,null)
 let head=load(),fault=false
 const data=structuredClone(head?.data??blank(d))
 check((!head||head.checksum===digest(data))&&data.domain===d&&data.mark===nightMark&&
  Number.isSafeInteger(data.revision)&&data.revision>=0&&data.items&&typeof data.items==='object'&&!Array.isArray(data.items))
 for(const [id,x] of Object.entries(data.items))check(x.id===id&&x.domain===d&&idOf(x)===id&&
  (!x.operation||x.operation===requestOf(x)))
 const save=()=>{
  check(!fault)
  fault=true
  check(digest(load())===digest(head))
  data.revision++
  const next={data,checksum:digest(data)}
  set(ctx,file,next)
  head=load()
  check(digest(head)===digest(next))
  fault=false
 }
 const assertCurrent=()=>check(!fault&&digest(load())===digest(head))
 const result=f(data,save,assertCurrent)
 check(!fault)
 return result
})

// Store only stable, scoped fingerprints before committing the period checkpoint.
// A scan detects a discrepancy. It cannot decide the owner or authorize a fix.
export function stageNight(ctx,domain,{findings=[],entries={},dirty,gaps=[],limited=[],runtime}){
 const candidates=[]
 if(runtime)candidates.push({origin:digest(['consolidation',runtime]),subject:digest('daily-memory'),
  platform:'local',kind:'runtime',version:digest([domain,'retry',runtime])})
 for(const f of findings)if(f.refs.some(r=>dirty.has(r.id))){
  for(const r of f.refs){
   const platform=entries[r.id]?.platform??'local'
   candidates.push({origin:digest(f.id),subject:digest([r.id,r.session]),platform,
    kind:'rule',version:digest([f.id,f.refs.map(z=>[z.id,z.anchor,entries[z.id]?.hash])])})
  }
 }
 for(const id of new Set([...gaps,...limited])){
  candidates.push({origin:digest(['source',id]),subject:digest(id),platform:entries[id]?.platform??'local',
   kind:'reference',version:digest([id,gaps.includes(id),limited.includes(id)])})
 }
 if(!candidates.length)return
 const result=within(ctx,domain,(data,save)=>{
  let changed=false
  for(const item of candidates){
   item.domain=domain
   if(!['codex','claude','local','feishu'].includes(item.platform))item.platform='local'
   const id=idOf(item),old=data.items[id]
   if(old?.version===item.version)continue
   if(old){if(old.drift===item.version)continue;old.drift=item.version;old.reason='changed'}
   else data.items[id]={...item,id,attempt:1,state:'pending',reason:'identity',seen:day()}
   changed=true
  }
  if(changed)save()
  return true
 })
 check(result===true)
}

function candidate(x,d,cycle){
 check(x.domain===d&&x.cycle===cycle&&['codex','claude','feishu','local'].includes(x.platform)&&
  [x.origin,x.subject,x.owner,x.version,x.evidence].every(hex)&&kinds.includes(x.kind)&&
  (!Object.hasOwn(x,'resolves')||hex(x.resolves)))
 const plan=intent(x.analysis,'night',x.evidence)
 const allowed=x.action==='defect'||x.action==='maintain'&&['reference','index','shared'].includes(x.kind)
 return {id:idOf(x),domain:d,subject:x.subject,platform:x.platform,origin:x.origin,owner:x.owner,kind:x.kind,
  version:x.version,evidence:x.evidence,resolves:hex(x.resolves)?x.resolves:undefined,analysis:plan?.digest,action:allowed&&plan&&!plan.uncertain?x.action:'review'}
}
function permit(host,x,cycle){
 const p=host.authorize(structuredClone(x),cycle)
 check(p&&p.current===true&&p.cycle===cycle&&p.id===x.id&&p.owner===x.owner&&p.domain===x.domain&&
  p.platform===x.platform&&p.subject===x.subject&&p.action===x.action&&p.version===x.version&&
  p.evidence===x.evidence&&p.analysis===x.analysis&&p.resolves===x.resolves&&hex(p.actor)&&hex(p.grant)&&
  (x.action==='defect'?p.originalOwner===x.owner:p.reversible===true&&hex(p.backup)))
 if(x.action==='maintain'){
  check(!x.backup||p.backup===x.backup)
  x.backup=p.backup
 }
 return digest([p.actor,p.grant,p.backup??null])
}
function advance(x,cycle,host,save,assertCurrent,items,checkpoint=save){
 if(x.recurrence||x.followup&&x.state==='pending'&&!x.suspended)return
 if(x.drift||x.conflict){if(!x.followup)x.reason='changed';return}
 if(!host||!x.owner){if(!x.operation)x.reason='identity';return}
 if(x.action==='review'){x.reason='manual';return}
 check(hex(x.analysis)&&hex(x.evidence)&&['maintain','defect'].includes(x.action))
 const fresh=!x.operation
 const authority=permit(host,x,cycle)
 const invoke=()=>{
  check(typeof host.invokeOnce==='function'&&typeof host.readBack==='function'&&
   (x.action!=='maintain'||typeof host.rollback==='function'))
  check(permit(host,x,cycle)===authority)
  x.stage='uncertain';save()
  check(permit(host,x,cycle)===authority)
  assertCurrent()
  check(!host.invokeOnce(structuredClone(x))?.then)
 }
 if(!x.operation){
  if(x.action==='defect')startChain(x)
  Object.assign(x,{operation:requestOf(x),authority,state:'requested',stage:'intent',reason:'receipt',requested:cycle})
  save()
  invoke()
 }
 check(x.authority===authority)
 const observe=()=>{
  const r=host.readBack(structuredClone(x),cycle)
  check(permit(host,x,cycle)===authority&&r&&r.operation===x.operation&&r.version===x.version&&
   r.owner===x.owner&&r.cycle===cycle&&hex(r.receipt)&&(!x.receipt||x.receipt===r.receipt))
  assertCurrent()
  return r
 }
 let r=observe()
 // Only a fresh, exclusive negative receipt for this very intent can unlock a retry.
 if(r.status==='not-started'){
  check(!fresh&&!x.receipt&&!x.rollback&&r.exclusive===true&&r.noFlight===true&&r.applied===false&&
   r.delivered===false&&!x.negative?.includes(r.receipt))
  x.negative=[...x.negative??[],r.receipt];x.stage='intent';save()
  invoke()
  r=observe()
 }
 check(r.status==='recorded'&&!x.negative?.includes(r.receipt)&&attributed(x,r))
 x.receipt=r.receipt;x.stage='observed'
 if(r.applied===false&&x.action==='maintain'&&r.canRollback===true&&r.unchanged===true&&!x.rollback){
  x.rollback=digest([x.operation,'undo']);x.reason='rollback';save()
  check(permit(host,x,cycle)===authority)
  assertCurrent()
  check(!host.rollback(structuredClone(x))?.then)
  return
 }
 if(x.rollback){
  check(r.restored===true&&r.rollback===x.rollback&&r.applied===false&&hex(r.restoredDigest)&&r.restoredDigest===x.backup)
  x.restored=true;x.reason='restored';return
 }
 if(x.action==='defect'){
  const before=digest(x)
  const result=assess(x,r,items)
  // Save the original finding before a correction can be requested or
  // a competing delta can replace this in-memory projection.
  if(before!==digest(x))checkpoint(result.status!=='valid')
  if(result.status==='incomplete'){
   check(!x.verified)
   x.reason=x.refusal?'refusal':'verification';return
  }
  check(result.status==='valid')
  const candidate=acceptReview(x,r,result,host,cycle,checkpoint)
  check(permit(host,x,cycle)===authority)
  assertCurrent()
  delete x.reserved
  Object.assign(x,candidate)
 }else{
  check(r.applied===true&&r.readable===true&&hex(r.readback)&&(!x.maintenance||x.maintenance===r.readback))
  x.maintenance=r.readback
 }
 if(x.suspended==='closed')check(r.followup===x.followup&&r.recurred===false&&cycle>x.verified)
 x.state='verified';x.verified??=cycle;x.reason='next-cycle'
 delete x.suspended
 if(cycle>x.verified&&hex(r.followup)&&r.followup!==r.receipt&&typeof r.recurred==='boolean'){
  check(!x.followup||x.followup===r.followup)
  x.followup=r.followup
  if(r.recurred===false){x.state='closed';x.reason=null}
  else if(r.recurred===true){
   x.state='pending';x.reason='recurrence'
   x.recurrence={cycle,anchor:continuity(x,cycle)}
  }
 }
}
// Bind a recurrence to the verified operation, never to the mutable display reason.
function continuity(x,cycle){
 return digest([x.id,x.attempt,x.operation,x.owner,x.authority,x.version,x.receipt,x.verified,
  x.verification??x.maintenance,x.followup,cycle,...([3,4,5,policy].includes(x.audit?.policy)?[x.audit.seal]:[])])
}
function predecessor(old,host,cycle){
 check(old.state==='pending'&&!old.suspended&&hex(old.operation)&&hex(old.followup)&&hex(old.receipt)&&
  old.operation===requestOf(old)&&old.followup!==old.receipt&&cycle>old.verified)
 const subject=structuredClone(old)
 check(permit(host,subject,cycle)===old.authority)
 if(old.recurrence){
  const p=old.recurrence
  check(p.cycle>old.verified&&cycle>=p.cycle&&p.anchor===continuity(old,p.cycle))
  if(certified(old))return
 }
  // Defects require the full historical chain. A current response alone
  // cannot recover a role missing from a previous operation.
  check(old.action==='maintain')
 const r=host.readBack(subject,cycle)
 check(permit(host,subject,cycle)===old.authority&&r?.cycle===cycle&&r.operation===old.operation&&
  r.version===old.version&&r.owner===old.owner&&r.receipt===old.receipt&&r.followup===old.followup&&
  r.recurred===true&&r.status==='recorded')
 check(r.applied===true&&r.readable===true&&hex(r.readback)&&(!old.maintenance||r.readback===old.maintenance))
}

// Reconcile a previously observed operation before a competing delta can
// change it. Only a read is permitted here, including on legacy drift.
function reconcile(data,old,next,cycle,host,assertCurrent,save){
 check(old.operation&&!old.conflict&&!old.rollback&&(old.state==='requested'||
  old.receipt&&old.verified&&old.stage==='observed'&&(old.action!=='defect'||hex(old.verification))))
 const same=next&&old.version===next.version&&old.evidence===next.evidence
 if(next)check(next.kind===old.kind&&next.owner===old.owner&&next.action===old.action&&
  (same||next.evidence!==old.evidence&&(!next.resolves||next.resolves===old.evidence)&&
   (next.version!==old.version||next.resolves===old.evidence)))
 const matches=!old.drift||old.drift===old.version||next&&old.drift===next.version
 check(matches||!next)
 const probe=structuredClone(old)
 delete probe.drift
 const readOnly={authorize:host.authorize,readBack:host.readBack,confirmCorrection:host.confirmCorrection}
 const checkpoint=unverified=>{
  check(old.operation===probe.operation&&probe.stage==='observed')
  for(const key of ['stage','receipt','reserved','sources','refusal','rejections','disputes','approvals'])
   if(key in probe)old[key]=structuredClone(probe[key])
  // A crash after recording a later conflict must not leave the previous
  // positive count active, even when no service is available on restart.
  if(unverified&&old.state==='verified'){
   old.suspended=old.state;old.state='pending';old.reason='verification'
  }
  save()
 }
 advance(probe,cycle,readOnly,()=>check(false),assertCurrent,data.items,checkpoint)
 assertCurrent()
 if(next&&!same&&!probe.recurrence){
  // Unknown, contradictory or same-cycle evidence is not a new grant.
  if(probe.state==='closed'){old.drift=next.version;old.reason='followup';return}
  probe.drift=next.version;probe.reason='followup'
  data.items[old.id]=probe
  return
 }
 if(old.drift&&!next&&!probe.recurrence){
  // The competing change is unresolved. Keep the authenticated correction
  // of the original, without treating it as approval of that change.
  if(!old.audit&&probe.audit&&probe.state==='verified'){
   probe.drift=old.drift;probe.reason='followup'
   data.items[old.id]=probe
  }
  return
 }
 if(old.drift&&probe.recurrence)probe.drift=old.drift
 data.items[old.id]=probe
}
function merge(data,x,cycle,host){
 const old=data.items[x.id]
 if(!old)return data.items[x.id]={...x,attempt:1,seen:cycle,state:'pending'}
 if(old.owner&&old.owner!==x.owner||old.kind!==x.kind){old.conflict=true;return}
 if(old.history?.some(h=>h.evidence===x.evidence))return
 if(old.suspended)return
 if(old.state==='pending'&&old.followup&&old.operation){
  if(old.evidence===x.evidence)return
  check(x.action===old.action&&(!x.resolves||x.resolves===old.evidence)&&
   (!old.conflict||x.resolves===old.evidence)&&(x.version!==old.version||x.resolves===old.evidence)&&
   (!old.drift||old.drift===old.version||old.drift===x.version))
  predecessor(old,host,cycle)
  const {history=[],...prior}=old
  const next={...x,attempt:old.attempt+1,seen:cycle,state:'pending',history:[...history,prior]}
  permit(host,next,cycle)
  data.items[x.id]=next
  return
 }
 if(old.conflict||old.drift||old.rollback){
  // A correction must cite the exact superseded evidence. An unknown external effect stays blocked.
  if(x.resolves!==(old.evidence??old.version)||x.evidence===old.evidence||
   old.drift&&x.version!==old.drift||
   old.operation&&!(old.state==='closed'||old.restored===true))return
  const {history=[],...prior}=old
  data.items[x.id]={...x,attempt:old.attempt+1,seen:cycle,state:'pending',history:[...history,prior]}
  return
 }
 if(!old.operation&&(!old.owner||old.action==='review')&&old.version===x.version){
  Object.assign(old,x);return
 }
 if(old.version===x.version&&old.evidence===x.evidence&&old.action===x.action&&!old.drift)return
 if(old.state==='closed'&&certified(old)&&cycle>old.verified&&x.evidence!==old.evidence&&
   (!x.resolves||x.resolves===old.evidence)&&(x.version!==old.version||x.resolves===old.evidence)){
  const {history=[],...prior}=old
  data.items[x.id]={...x,attempt:old.attempt+1,seen:cycle,state:'pending',history:[...history,prior]}
 }else old.drift=x.version
}

// host is a trusted, in-process adapter, never an argument from a command or a migration file.
// Missing capabilities leave work visible. A new cycle may attest a recurrence under the same ID.
export function resumeNight(ctx,domain,service=null,now=Date.now(),permitKey){
 if(ctx.self!==false){
  check(permitKey===dailyPermit||isManager(ctx))
  if(domain==='quote')check(managerPolicy(ctx)?.daily===true)
  now=Date.now()
 }
 const cycle=day(0,now)
 // Only the managed scheduler can supply the exclusive, authenticated transport.
 // No service is loaded from the layout, command line, process environment or ledger.
 if(ctx.self===false&&service&&!service.exclusive)return processNight(ctx,domain,service,cycle,'fixture')
 const manager=service&&managerPolicy(ctx)
 if(!manager?.daily)return processNight(ctx,domain,null,cycle,'unavailable')
 const scope={manager:manager.key,domain,cycle,environment:digest(ctx.center)}
 let entered=false,summary
 const result=service.exclusive({...scope},lease=>{
  check(!entered);entered=true
  const verify=()=>{
   const current=managerPolicy(ctx)
   check(current?.daily&&current.key===scope.manager&&lease.current===true&&lease.held()===true&&
    lease.environment===scope.environment&&lease.manager===scope.manager&&lease.cycle===cycle&&
    lease.domain===domain&&hex(lease.actor)&&lease.authenticated===true)
  }
  const host={}
  for(const method of ['delta','authorize','invokeOnce','readBack','rollback','readHistory','confirmCorrection']){
   if(typeof lease[method]!=='function')continue
   host[method]=(...args)=>{
    verify()
    const out=lease[method](...args)
    check(!out?.then)
    // Record a returned approval before the mandatory final permit.
    if(method!=='confirmCorrection')verify()
    if(method==='authorize')check(out?.actor===lease.actor)
    return out
   }
  }
  verify()
  summary=processNight(ctx,domain,host,cycle,'managed')
  verify()
  return summary
 })
 check(entered&&summary&&result===summary)
 return result
}
function processNight(ctx,domain,host,cycle,connection){
 const result=within(ctx,domain,(data,save,assertCurrent)=>{
  const before=digest(data)
  let failures=0
  const rows=()=>Object.values(data.items)
  const handled=new Set()
  const suspend=x=>{
   if(x.verified&&['verified','closed'].includes(x.state)){
    x.suspended=x.state;x.state='pending';x.reason='verification'
   }
  }
  const held=new Set()
  for(const x of rows()){
   try{
    const checked=guardChain(x,{host,cycle,authorize:permit,continuity,request:requestOf,items:data.items,current:assertCurrent})
    if(checked!==x){assertCurrent();data.items[x.id]=checked;save()}
   }catch{
    held.add(x.id);failures++
    suspend(x)
   }
  }
  if(host){
   try{
    const pending=rows().filter(x=>!held.has(x.id)&&(x.state!=='closed'||x.conflict||x.drift)).map(x=>({
     id:x.id,kind:x.kind,platform:x.platform,subject:x.subject,origin:x.origin,operation:x.operation,version:x.version,evidence:x.evidence,stage:x.stage
    }))
    const batch=host.delta(domain,cycle,pending)
    check(batch.domain===domain&&batch.cycle===cycle&&batch.complete===true&&Array.isArray(batch.items))
    const seen=new Map(),conflicts=new Set()
    for(const row of batch.items){
     try{
      const x=candidate(row,domain,cycle)
      const first=seen.get(x.id)
      if(first&&digest(first)!==digest(x)){conflicts.add(x.id);failures++}
      if(!first)seen.set(x.id,x)
     }catch{failures++;if(row?.domain===domain)conflicts.add(idOf(row))}
    }
    for(const id of held){seen.delete(id);conflicts.delete(id)}
    for(const id of conflicts){
     const first=seen.get(id)
     if(first)data.items[id]??={...first,attempt:1,seen:cycle,state:'pending'}
     if(data.items[id]){data.items[id].conflict=true;suspend(data.items[id])}
    }
    for(const old of rows()){
     if(held.has(old.id))continue
     let next=seen.get(old.id)
     // An old input replay cannot replace the current operation or stop its readback.
     if(next&&old.history?.some(x=>x.evidence===next.evidence)){
      seen.delete(old.id);next=undefined
     }
     const pendingChange=old.state==='requested'&&!old.rollback&&(old.drift||
      next&&(next.version!==old.version||next.evidence!==old.evidence||next.action!==old.action))
     if(!(old.state==='verified'||old.suspended||pendingChange)||old.conflict)continue
     handled.add(old.operation)
     try{
       reconcile(data,old,next,cycle,host,assertCurrent,save)
      if(!data.items[old.id].recurrence)seen.delete(old.id)
      else if(next&&next.evidence!==old.evidence)save() // durable old witness before admitting any successor
     }catch{
      failures++
      if(old.state==='requested'&&next)old.drift=next.version
      suspend(old);seen.delete(old.id)
     }
    }
    for(const [id,x] of seen){
     if(conflicts.has(id))continue
     try{merge(data,x,cycle,host)}catch{failures++}
    }
   }catch{failures++;host=null}
  }
  for(const x of rows()){
   if(held.has(x.id)||handled.has(x.operation)||x.state==='closed'&&!x.drift&&!x.conflict)continue
   try{advance(x,cycle,host,save,assertCurrent,data.items)}
    catch{failures++;suspend(x);x.reason=x.rollback?'rollback':x.refusal&&!x.audit?'refusal':x.operation?'receipt':'authority'}
  }
  if(digest(data)!==before)save()
  const closed=rows().filter(x=>!held.has(x.id)&&x.state==='closed'&&!x.drift&&!x.conflict).length
  return {cycle,connection,proofPolicy:policy,held:held.size,pending:rows().length-closed,closed,failures,
   requested:rows().filter(x=>x.state==='requested').length,
   waiting:rows().filter(x=>!held.has(x.id)&&x.state==='verified'&&!x.conflict&&!x.drift).length}
 })
 check(!result.busy)
 return result
}
