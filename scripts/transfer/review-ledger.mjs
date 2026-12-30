import {ensure} from '../engine/roots.mjs'
import {ledgerSources} from './review-evidence.mjs'
import {assessment,ledgerBytes} from './review-impact.mjs'
import {label} from './offline-people.mjs'
import {plan,principal,orderId} from './coordination-plan.mjs'
import {openScope,record,missing,digest,classify} from './review-flow.mjs'
import {reviewMark} from '../engine/local-records.mjs'
import {intent} from '../engine/intent.mjs'
import {changeProof,amendScope} from './review-amend.mjs'

// 每个项目仅有一份日志。重放所有范围、提交及退回，不能从可见的成功件反推分母。
const marker='综合/调度'
const first=(history,type)=>history.find(e=>e.type===type)
const stamp=e=>e&&({id:e.id,at:e.at,evidence:e.evidence,revision:e.revision,...(e.tree?{tree:e.tree}:{})})
const eventList=s=>s.history.filter(e=>['implemented','fixed','selftest','assembled','freeze','submit','returned',
 'supplement','joint','passed','pushed','deployed','risk','early','scope'].includes(e.type)).map(e=>({type:e.type,...stamp(e)}))
function roster(q,context){
 const {people,proof,authority,workspace,center}=context
 const full=classify(q)==='major'
 const result=plan({schema:1,order:q.order,requester:q.requester,complex:full,steps:q.steps},people)
 const heads=[q.requester,'开发','质检',...(full?['调度','测试']:[])].map(x=>principal(people,x))
 const subjects=new Set(['综合/综合',...heads.map(label)])
 const pairs=new Set()
 for(const step of result.steps){
  subjects.add(step.owner);subjects.add(step.manager)
  const p=people.find(x=>label(x)===step.owner)
  if(p.pair){
   subjects.add(p.pair)
   if(p.project==='开发')pairs.add(p.pair)
  }
 }
 ensure(pairs.size,'开发项目须有已登记的执行专项和同名独立验收岗')
 const actual=people.filter(p=>subjects.has(label(p))).map(p=>[label(p),p.source,p.key,p.id,p.manager,p.pair,proof?.[p.key]??null]).sort()
 const binding=digest([q.project,workspace,center,authority,actual,result.steps.map(s=>s.binding)])
 return {result,binding,requester:label(heads[0]),reviewers:[...pairs].sort()}
}

// 上次完整验收后新增或仍未验的小修都查回。未拿到独立通过不能冲销上次遗留。
function toCarry(all,order){
 const done=new Map()
 for(const state of all.values())if(state.grade==='major'&&state.passed)
  for(const c of state.inherited)done.set(c.order,c.head)
 return [...all.values()].filter(s=>s.request.order!==order&&s.grade==='minor'&&
  (!s.passed||done.get(s.request.order)!==s.head)).map(s=>({
   order:s.request.order,revision:s.revision,head:s.head,passed:s.passed,
   problem:s.request.problem,impact:s.request.impact,change:s.request.change,criteria:s.request.criteria,
   unresolved:s.passed?[]:s.cases,proof:stamp(first(s.history,'passed'))??null
  }))
}
function present(s,all){
 const split=s.request.mergeAt
 const span=events=>split?{before:events.filter(e=>e.at<split).length,after:events.filter(e=>e.at>=split).length}:
  {total:events.length,before:null,after:null}
 const history=eventList(s),current=assessment(s)
 const runs=history.filter(e=>e.type==='selftest')
 const repeats=runs.filter((e,i)=>runs.findIndex(x=>x.revision===e.revision&&x.tree===e.tree)!==i)
 const priorities=['safety','blocker','urgent','normal']
 const queue=[...all.values()].filter(o=>!o.passed).map(o=>({
  order:o.request.order,revision:o.revision,at:o.request.at,priority:o.needsRevision||o.request.risk==='high'?'safety':
   o.held.length&&o.request.priority!=='safety'?'blocker':o.request.priority
 })).sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority)||a.at.localeCompare(b.at))
 const carry=s.grade==='major'&&!s.passed&&digest(s.inherited)!==digest(toCarry(all,s.request.order))
 const waiting=missing(s)
 if(carry)waiting.push('期间记录变化，需重新合入')
 const blocked=new Set([...s.held,...s.questions.flatMap(q=>q.affects)])
 for(const parent of blocked)for(const child of s.request.steps)if(child.after.includes(parent))blocked.add(child.id)
 const done=new Set(s.progress)
 const ready=s.request.steps.filter(t=>!done.has(t.id)&&!blocked.has(t.id)&&t.after.every(id=>done.has(id)&&!blocked.has(id))).map(t=>t.id)
 return {schema:2,project:s.request.project,grade:s.grade,revision:s.revision,range:s.request.range??null,
  priority:s.request.priority,queue,scope:s.version,required:s.leads,acknowledged:s.acks,missing:waiting,
  interpretation:intent(s.request.analysis,'coordinate',s.request.evidence),
  amendment:s.amendment??null,priorChecks:s.priorChecks??[],
  urgent:s.needsRevision||s.held.length>0||s.request.priority!=='normal'||s.request.risk==='high',
  tree:s.tree,cases:s.cases,scenarios:s.designs,ready,blocked:[...blocked],completed:s.progress,
  impact:s.request.impact,acceptance:s.request.criteria,delivery:s.request.deployment,interfaces:s.request.interfaces,
  baseline:s.request.baseline,recorded:s.history.map(e=>({type:e.type,...stamp(e)})),
  pendingQuestions:s.questions,handoffs:s.handoffs,issues:s.issues,carry:s.inherited,needsRevision:s.needsRevision||carry,
  assessment:current,needsExpansion:s.expanded,alert:s.risks,
  coverage:s.matrix&&s.measurement?s.measurement.filter(r=>r.id):null,
  coverageSource:s.matrix&&s.measurement?(current.independent.receipt??current.development.receipt):null,
  firstComplete:stamp(first(history,'assembled'))??null,history,rounds:s.rounds,
  counts:{corrections:span(s.rounds),early:span(history.filter(e=>e.type==='early')),
   changes:span(history.filter(e=>e.type==='scope'&&e.revision>1)),selftests:span(runs),reruns:span(repeats)},
  timezone:'Asia/Shanghai',mergeAt:split??null,selftested:s.self,assembled:s.assembled,frozen:s.frozen,
  submitted:s.submitted||null,independentReceipt:s.passed,canFreeze:Boolean(s.matrix)&&!s.frozen&&s.self&&s.assembled&&!waiting.length,
  localEvidenceOnly:true,enabled:false,closed:false,cleanupAllowed:false,acceptedByHost:false,
  notice:'只按本机留存的原回执列示。缺证待核，未记录不代表未发生。调度负责原生交接，人工独立核验、发布、部署各自另行授权。'}
}
export function reviewLedger({project,order,input,item,saved,actor,apply,context,amendment}){
 ensure(orderId(project)&&orderId(order)&&(!input||input.project===project&&input.order===order),'项目代号或原单不符')
 if(amendment!==undefined)ensure(amendment&&input&&!item&&amendment.next===input&&
  Object.keys(amendment).every(k=>['message','next','approval'].includes(k)),'请按原单预演明确变更')
 const body=saved?.body??{schema:2,mark:reviewMark,project,entries:[]}
 ensure(body.mark===reviewMark&&body.project===project&&Array.isArray(body.entries)&&body.entries.length<=2048,'项目台账缺证')
 const entries=body.entries.slice(),all=new Map(),ids=new Map(),sources=ledgerSources()
 let baseline=null,proposal=null
 const messages=new Set()
 const ledgerAt=position=>digest({...body,entries:entries.slice(0,position)})
 function replay(row,position,preview=false){
  const {order:key,data,kind,binding}=row
  ensure(orderId(key)&&['scope','event'].includes(kind)&&!ids.has(data.id),'原始回执重复或来源冲突')
  let s=all.get(key)
  if(kind==='scope'){
   ensure(data.project===project&&data.order===key,'原单归属冲突')
   ensure(!entries.length||entries[0].data.requester===data.requester,'项目原主管不符，先核实项目代码与旧登记')
   const {reviewers,binding:checked}=roster(data,context)
   ensure(checked===binding,'原单岗位、权限或环境变化，保留旧记录待核')
   const full=classify(data)==='major'
   if(full)ensure(![...all.values()].some(x=>x.request.order!==key&&x.grade==='major'&&!x.passed),'请先合入在办大修，禁止另立重复范围')
   if(full&&baseline)ensure(data.baseline===baseline,'上次独立验收基线不符')
   const inherited=full?toCarry(all,key):[]
   const old=s
   s=openScope(data,old,inherited,sources)
   if(old){
    ensure(row.message&&!messages.has(row.message),'须通过 --amend 关联唯一的原授权消息')
    const proof=changeProof(old,s,ledgerAt(position),row.message)
    if(preview)proposal=proof
    else ensure(row.approval&&digest(row.approval)===digest(proof),'授权变更与原单、范围或台账基线不符，请重新预演')
    messages.add(row.message)
    amendScope(old,s,proof)
   }else ensure(!row.message&&!row.approval,'尚无可变更的原单')
   s.binding=binding;s.reviewers=reviewers
   s.history.push({...data,type:'scope'})
   all.set(key,s)
  }else{
   ensure(s&&binding===s.binding,'未核原单或身份关联失效')
   if(data.message){
    ensure(!messages.has(data.message),'原消息已关联其他动作')
    messages.add(data.message)
   }
   if(s.grade==='major'&&['freeze','submit','passed'].includes(data.type))
    ensure(digest(s.inherited)===digest(toCarry(all,key)),'期间小修或遗留已变化，须合入新需求版本')
   record(s,data,s.reviewers)
   if(data.type==='passed'&&s.grade==='major')baseline=s.tree
  }
  if(!['pushed','deployed'].includes(data.type))s.head=digest([s.head??null,row])
  ids.set(data.id,position)
 }
 // 预演标志只能由尚未核准的新请求设置。既有事件总是重验批准差异。
 entries.forEach((row,i)=>replay(row,i))
 const existing=all.get(order),request=input||existing?.request
 ensure(request,'本项目无此原单，旧版记录需原主管核对，不自动转入')
 const {requester,binding,result}=roster(request,context)
 ensure(actor===marker||actor===requester,'无该项目原单查阅权限')
 const write=input||item
 const next={kind:input?'scope':'event',order,binding,data:write}
 const drafting=amendment&&!Object.hasOwn(amendment,'approval')
 if(amendment){
  ensure(existing&&amendment.message&&(!apply||!drafting),'先查原单，核授权原件与变更摘要后再确认')
  next.message=amendment.message
  if(!drafting)next.approval=amendment.approval
 }
 const index=write?ids.get(write.id):undefined
 if(write){
  if(index!==undefined){
   if(item&&entries[index].impactPolicy===1)next.impactPolicy=1
   ensure(existing?.revision===write.revision&&digest(entries[index])===digest(next),'旧版、跨单或同编号回执冲突')
  }else{
   if(item)next.impactPolicy=1
   ensure(entries.length<2048,'历史容量已满，请保全后另核')
   replay(next,entries.length,drafting);entries.push(next)
  }
 }
 const state=all.get(order)
 const editor=state.grade==='major'?marker:requester
 ensure(!apply||actor===editor,'仅原主管可登记直办小修，仅调度可登记大修')
 const token=digest([actor,context.target.source,project,order,binding,entries.slice(0,index??(write?entries.length-1:entries.length)),write?next:null])
 const updated={...body,entries}
 const bytes=Buffer.from(JSON.stringify({body:updated,version:digest(updated)}))
 ensure(bytes.length<=ledgerBytes,'台账过大，保留原件')
 const status=present(state,all)
 const steps=result.steps.map(t=>({...t,status:status.blocked.includes(t.id)?'受阻':status.completed.includes(t.id)?
  '已记本地回执':status.ready.includes(t.id)?'待接续':'等待依赖'}))
 const view={...result,...status,steps,token,editor,requesterLabel:requester,reviewers:state.reviewers,
  ledger:apply?digest(updated):digest(body),proposal:proposal??(amendment?state.amendment:null),approvalRequired:!!drafting,
  existing:!!existing,changed:false,coordinator:marker,eventCount:state.history.length,
  instruction:state.grade==='minor'?'原主管直办并核同名独验，范围不明立即升级。':'调度唯一归集需求、答复及进度，原主管负责交付，独立复核另行办理。'}
 return {view,bytes}
}
