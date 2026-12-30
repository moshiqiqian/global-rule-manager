import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {checked,ensure,ordinary,sha} from '../engine/roots.mjs'
import {helperMark} from '../engine/local-records.mjs'
import {poolRows,reducePool,idleTargets,eligibleTargets,noticeRows} from './helper-pool.mjs'
import {helperPlan} from './helper-plan.mjs'

const copy=structuredClone
const encode=x=>Buffer.from(JSON.stringify(x))
const hash=x=>sha(encode(x))
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const text=x=>typeof x==='string'&&x.length&&x===x.trim()&&!/[\x00-\x1f]/.test(x)
const stamp=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,-1)+'+08:00'
function persist(file,bytes){
 const fd=fs.openSync(checked(file),'wx',0o600)
 try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 ensure(ordinary(file).equals(bytes),'在途记录落盘待核')
}
function readJournal(dir){
 const names=fs.readdirSync(checked(dir)).filter(n=>n!=='guard').sort()
 const entries=[],journal=[]
 let head=null
 for(const [i,n] of names.entries()){
  ensure(n===filename(i),'全局名额记录不连续，保留待核')
  const bytes=ordinary(path.join(dir,n)),r=JSON.parse(bytes)
  ensure(r.previous===head&&r.kind===helperMark&&valid(r.seal)&&valid(r.source)&&
   bytes.equals(encode(r))&&valid(r.proof)&&r.time.endsWith('+08:00'),'名额见证不符')
  head=sha(bytes)
  journal.push(r.decision)
  entries.push(r)
 }
 const state=journal.length?{version:journal.at(-1).policy===2?2:1,journal}:null
 return {head,entries,state,...poolRows(state)}
}
function filename(n){return String(n+1).padStart(12,'0')+'.json'}
function publicView(view,event,phase){
 const r=view.rows.find(x=>x.op===event.op)
 return {revision:view.revision,used:view.used,retained:view.retained,queued:view.queued,replay:view.replay,
  phase:r?.phase,cleanup:r?.cleanup,needsReuse:view.reuse?.includes(event.op)??false,
  backlog:view.reviews.length,review:view.reviews,assignment:view.assignments.find(x=>x.op===event.op)?.from??null,
  result:phase,dispatched:false,authorityInherited:false}
}

// 可信调度服务在全工作区锁内提供唯一数据根、写入代次、独立现行证据和原始回执。
// 本模块不接受命令行或迁移包提供这些字段。调度核当前实例、签发角色、原生原件以及已批准的分工边界。
function authorize(lease,prior,event,observation){
 const {proof,actor,target,source,scope}=observation
 const row=prior.rows.find(x=>x.op===event.op)
 const q=event.request??row?.request
 const subject=event.subject??row?.subject??null
 ensure(valid(source)&&proof.boot===lease.boot&&proof.actor===actor.id&&
  actor.host==='local'&&actor.current===true&&actor.lead===true&&actor.temporary===false&&
  [actor.id,actor.account,actor.key,actor.workspace,actor.instance,actor.thread,actor.project,actor.grant].every(text)&&
  Number.isSafeInteger(actor.generation)&&actor.generation>0,'主管现行性、完整身份或原始凭据待核')
 if(['restart','settle','notice'].includes(event.type)){
  ensure(actor.coordinator===true&&actor.project==='综合'&&actor.id===lease.coordinator,'仅调度可接管在途核验')
  if(event.type!=='restart')ensure(scope?.approved===true&&scope.current===true&&scope.task===event.task&&
   scope.origin===event.origin&&scope.dispatcher===actor.id,'项目与原单范围不符')
  return hash(actor)
 }
 ensure(q&&target.host==='local'&&target.platform===q.platform&&q.platform===actor.platform&&
  target.project==='调度'&&target.workspace===q.workspace&&target.instance===q.instance&&
  [target.projectId,target.setup,target.account].every(text)&&target.account===actor.account&&
  target.owner===actor.id&&target.unique===true&&target.current===true&&target.helperOnly===true&&
  equal(subject,target.subject)&&target.operation===event.op&&
  (q.platform!=='synthetic'||lease.isolated===true),'工作区、实例、唯一直属或对象不符')
 const plan=helperPlan(scope.plan)
 const job=plan.jobs.find(x=>x.duty===q.duty)
 ensure(plan.task===q.task&&job&&!job.needsReview&&job.role===q.role&&job.priority===q.priority&&
  scope.approved===true&&scope.current===true&&scope.assignment===job.scope&&scope.operation===event.op&&
  scope.authority===actor.id&&scope.dispatcher===lease.coordinator&&scope.coordinated===true&&
  scope.fixedExcluded===true&&scope.independent===true&&scope.conflictFree===true&&
  (!['create','start','reuse'].includes(event.type)||scope.ready===true),'分工、依赖、独立性或调度核准待核')
 const manager=hash([actor.platform,actor.id,actor.key,actor.thread,actor.workspace,actor.project,actor.instance,
  actor.account,actor.generation,actor.grant,target.projectId,target.setup,q.workspace,q.instance])
 const profile={origin:scope.origin,manager,class:scope.dutyClass,access:scope.access,isolation:scope.isolation,mode:job.mode}
 ensure(scope.reviewed===true,'助手职责、访问范围或隔离条件未重核')
 proof.profile=profile
 if(event.type==='reuse'){
  const old=prior.rows.find(x=>x.op===event.from)
  ensure(old?.subject&&target.original===old.op&&target.originalAttempt===old.attempt&&
   equal(old.subject,subject)&&target.reverified===true,'原任务与会话连续性不足')
 }
 const seal=hash([actor.platform,actor.id,actor.key,actor.thread,actor.workspace,actor.project,actor.instance,
  actor.account,actor.generation,actor.grant,target.projectId,target.setup,q.workspace,q.instance,job.scope,plan.reasoning.digest])
 const first=prior.entries.find(r=>r.decision.event.op===event.op)
 ensure(!first||first.seal===seal,'原主管、任务授权或操作范围变化，保留待核')
 return seal
}
function assess(lease,prior,event){
 const o=copy(lease.inspect(copy(event),copy({revision:prior.revision,head:prior.head,row:prior.rows.find(x=>x.op===event.op)??null,
  original:event.type==='reuse'?prior.rows.find(x=>x.op===event.from):null})))
 o.proof.profile=null
 const seal=authorize(lease,prior,event,o)
 o.proof.inventory=event.type==='remove'?inventory(lease,prior,event.op):
  event.type==='notice'?noticeInventory(lease,prior,event):null
 const result=reducePool(prior.state,copy(event),o.proof)
 const prev=prior.entries.find(r=>r.source===o.source||r.decision.event.key===event.key)
 ensure(!prev||prev.source===o.source&&equal(prev.decision.event,event),'回执冲突或重复挪用')
 return {seal,source:o.source,proof:hash(o.proof),...result}
}

// Recheck the entire pressure queue, per-object proof and identity. A failed
// observation permits at most a pending report, never a clearance list.
function noticeInventory(lease,prior,event){
 const {task,origin}=event
 const rows=noticeRows(prior.rows,task,origin)
 const targets=idleTargets(rows,task,origin)
 let list
 try{
  list=copy(lease.inventory(copy(targets),prior.head))
  eligibleTargets(rows,task,origin,list)
 }catch{return null}
 for(const item of list){
  const row=prior.rows.find(r=>r.op===item.op)
  if(row.cleanup!=='pending')continue
  try{
   const prev=prior.entries.findLast(r=>r.decision.event.op===item.op&&r.decision.event.type==='remove')
   const original=prev.decision.event
   const o=copy(lease.inspect(copy(original),copy({revision:prior.revision,head:prior.head,row})))
   const seal=authorize(lease,prior,original,o)
   const {proof}=o
   ensure(seal===prev.seal&&o.source===prev.source&&proof.authorized===true&&proof.main===true&&
    proof.locked===true&&proof.revision===prior.revision&&equal(proof.event,original)&&equal(proof.request,row.request)&&
    equal(proof.subject,row.subject)&&proof.attempt===row.attempt&&equal(proof.profile,row.profile)&&
    ['unique','owned','original','leaf','birthLocked','exclusive','protectedSafe','idle','dependenciesClear',
     'receiptChecked','evidence','returned','accepted','demandChecked'].every(k=>proof.flags[k]===true),'交接前依据变化')
  }catch{item.safe=false}
 }
 return list
}
function transition(lease,dir,held,event){
 const prior=readJournal(dir)
 const verifyHead=head=>{
  held()
  ensure(readJournal(dir).head===head&&lease.head()===head,'全局名额基线不符，禁止重放动作')
 }
 verifyHead(prior.head)
 const item=assess(lease,prior,event)
 verifyHead(prior.head)
 if(item.view.replay)return publicView(item.view,event,'replay')
 const {seal,source,proof,state,view}=item
 const entry={kind:helperMark,time:stamp(),previous:prior.head,decision:state.journal.at(-1),seal,source,proof}
 const bytes=encode(entry),head=sha(bytes)
 ensure(equal(assess(lease,prior,event),item),'提交前授权、任务或原始凭据变化')
 verifyHead(prior.head)
 persist(path.join(dir,filename(prior.revision)),bytes)
 held()
 ensure(readJournal(dir).head===head&&lease.publish(prior.head,head)===true,'见证提交结果不明，禁止重发')
 verifyHead(head)
 const {action}=view
 if(action){
  // 意图与受信基线已一并持久化。发起后只能通过独立的原号观测推进，不能凭成功返回推进。
  try{
   ensure(equal(assess(lease,prior,event),item),'在途条件已变化，按原操作复核')
   verifyHead(head)
  }catch(error){
   if(action.kind==='delete'){
    // No invocation yet. A crash before this observation is durable still
    // requires receipt reconciliation, as does any exception in invokeOnce.
    verifyHead(head)
    const blocked={type:'withheld',op:event.op,intent:event.key,key:'withheld-'+head}
    const decision={policy:2,event:blocked,boot:lease.boot,profile:entry.decision.profile,inventory:null,permitted:false}
    const data=encode({kind:helperMark,time:stamp(),previous:head,decision,seal,source:hash(blocked),proof})
    persist(path.join(dir,filename(view.revision)),data)
    held()
    ensure(readJournal(dir).head===sha(data)&&lease.publish(head,sha(data))===true,'未调用的持久见证中断')
    verifyHead(sha(data))
   }
   throw error
  }
  try{
   const value=lease.invokeOnce(copy(action),head)
   ensure(!value?.then,'不可异步脱锁执行')
  }catch{throw Error('操作结果不明，保全原号与在途记录，先回查再恢复')}
  verifyHead(head)
  if(action.kind==='delete'){
   const result=lease.readBack(copy(action),head)
   ensure(result&&['deleted','retained','uncertain'].includes(result.type)&&result.op===event.op&&
    !state.journal.some(x=>x.event.key===result.key),'清理回查不符，原操作待核')
   const receipt=transition(lease,dir,held,copy(result))
   return receipt.cleanup==='deleted'?receipt:{...receipt,result:'pending-review'}
  }
  return publicView(view,event,'receipt-required')
 }
 return publicView(view,event,view.rows.some(x=>x.op===event.op&&x.cleanup==='pending')?'pending-cleanup':'recorded')
}

// 只接同步受信服务。服务必须在跨项目共享的独占期内核 boot、原始回执和外部持久 head，
// 并在真正调用时按同一对象再次核权，封锁生子。结果不明时不得重试创建或删除。
export function helperEvent(service,event){
 const request=copy(event)
 return service.exclusive(lease=>{
  ensure(lease.global===true&&lease.locked===true&&text(lease.boot)&&text(lease.coordinator)&&lease.current===true&&
   typeof lease.head==='function'&&typeof lease.inspect==='function'&&typeof lease.publish==='function','缺共池协调或全局互斥')
  const dir=checked(path.join(checked(lease.stateRoot),'temporary-assistants'))
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const guard=path.join(dir,'guard'),token=encode({kind:helperMark,owner:randomUUID()})
  persist(guard,token)
  function held(){
   ensure(ordinary(guard).equals(token)&&lease.held()===true,'独占状态变化，保留待核')
  }
  try{
   const result=transition(lease,dir,held,request)
   if(!['settle','request','finish'].includes(request.type))return result
   // An exact replay can finish the *unstarted* inventory of the original
   // order. It can never retry a prepared invocation or an unrelated sweep.
   if(result.replay&&!result.review.some(x=>x.cleanup==='review'&&
     (request.type==='settle'?x.task===request.task&&x.origin===request.origin:x.demand===request.op)))return result
   return sweep(lease,dir,held,request,result)
  }
  finally{held();fs.unlinkSync(guard)}
 })
}

function inventory(lease,prior,op){
 const r=prior.rows.find(x=>x.op===op)
 ensure(r?.profile,'没有独立核准的原操作')
 return copy(lease.inventory(copy(idleTargets(prior.rows,r.request.task,r.profile.origin)),prior.head))
}

// 满额检查服务于一件具体在等的申请。结清检查限定原单和归属项目。
// 每号单独提交，不通过批量清空弥补部分失败。
function sweep(lease,dir,held,trigger,result){
 const initial=readJournal(dir)
 const settled=trigger.type==='settle'
 const next=initial.rows.find(r=>r.op===initial.demand)
 if(!settled&&!next)return result
 const task=settled?trigger.task:next.request.task,origin=settled?trigger.origin:next.profile.origin
 const demand=settled?null:next.op
 const matches=r=>r.request.task===task&&r.profile?.origin===origin
 if(!settled&&initial.rows.some(x=>x.demand===demand&&['deleting','verify','pending'].includes(x.cleanup)))return result
 let targets=idleTargets(initial.rows,task,origin)
 if(!settled&&targets.length){
  let check
  try{
   check=inventory(lease,initial,targets[0].op)
   targets=eligibleTargets(initial.rows,task,origin,check).slice(0,1)
  }catch(error){
   held()
   ensure(readJournal(dir).head===initial.head&&initial.head===lease.head(),'盘点时见证变化')
   if(check&&!result.replay)throw error
   return {...result,pendingReview:true,result:'inventory-required'}
  }
 }
 const outcomes=[]
 for(const r of targets){
  const event={type:'remove',op:r.op,demand,key:'release-'+hash([trigger.key,r.op])}
  try{
   const v=transition(lease,dir,held,event)
   outcomes.push({op:r.op,cleanup:v.cleanup??'retained',result:v.result})
  }catch{
   // 单号失败后仅在共池原始见证和独占仍完整时核下一号。失败号只能按原操作复查。
   held()
   const p=readJournal(dir)
   ensure(p.head===lease.head(),'清理见证中断，保留全池与原操作')
   outcomes.push({op:r.op,cleanup:'verify',result:'pending-review'})
  }
 }
 let end=readJournal(dir)
 const ref=JSON.stringify([task,origin])
 const blocked=end.rows.some(r=>matches(r)&&r.request.platform!=='synthetic'&&
   (r.cleanup==='pending'||settled&&end.reviews.some(x=>x.op===r.op)))
 let escalation=null
 if(blocked&&!end.notices.includes(ref)){
  const event={type:'notice',key:'notice-'+hash(ref),task,origin}
  try{escalation=transition(lease,dir,held,event).result}
  catch{escalation='pending-review'}
  end=readJournal(dir)
 }
 held()
 ensure(end.head===lease.head(),'清理回查待核')
 const row=end.rows.find(r=>r.op===trigger.op)
 return {...result,revision:end.revision,used:end.used,retained:end.retained,queued:end.queued,
  needsReuse:end.reuse.includes(trigger.op),pendingReview:end.reviews.length>0,
  assignment:end.assignments.find(x=>x.op===trigger.op)?.from??null,
  phase:row?.phase,cleanup:row?.cleanup,outcomes,escalation,
  backlog:end.reviews.length,review:end.reviews}
}
