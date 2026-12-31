// 登记外部证据的索引，不代表宿主批准。只按原始回执重放，不从当前时钟补历史。
import {ensure,sha} from '../engine/roots.mjs'
import {secrets} from '../engine/policy.mjs'
import {orderId} from './coordination-plan.mjs'
import {ledgerSources,traceEvidence} from './review-evidence.mjs'
import {assessment,matrix,parallel,helperReceipt,caseLimit,requireAssessment,closeWindow,assessmentsComplete} from './review-impact.mjs'
import {intent} from '../engine/intent.mjs'

export const digest=x=>sha(JSON.stringify(x))
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const tree=s=>typeof s==='string'&&/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s)
const text=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=200&&!secrets.test(s)&&
 !/[\x00-\x1f]|orca_session_id:|[a-z]:[\\/]/i.test(s)
const clear=s=>text(s)&&!/(?:待核|未知|不明|待定|未复现|无法复现|未确认)/.test(s)
const fields=(o,names)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>names.includes(k))
const distinct=a=>Array.isArray(a)&&a.length<=caseLimit&&a.every(orderId)&&new Set(a).size===a.length
const exact=(a,b)=>distinct(a)&&a.length===b.length&&b.every(k=>a.includes(k))
export function beijing(s){
 if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00$/.test(s)||!Number.isFinite(Date.parse(s)))return false
 return new Date(Date.parse(s)+28800000).toISOString().slice(0,19)===s.slice(0,19)
}
const common=['at','evidence','id','revision']
function receipt(x){
 ensure(orderId(x.id)&&hex(x.evidence)&&Number.isSafeInteger(x.revision)&&x.revision>0&&beijing(x.at),
  '请核原回执编号、证据、需求版本及北京时间（含秒和 +08:00）')
}
const brief=['problem','repro','change','impact','criteria','interfaces','deployment']
export function classify(q){
 ensure(fields(q,[...common,...brief,'schema','project','order','requester','mode','priority','risk','bounded',
  'steps','baseline','mergeAt','backlog','range','analysis'])&&q.schema===2&&orderId(q.order)&&orderId(q.project)&&
  ['major','minor'].includes(q.mode)&&['normal','urgent','safety','blocker'].includes(q.priority)&&
  ['low','unknown','high'].includes(q.risk)&&typeof q.bounded==='boolean'&&tree(q.baseline)&&
  brief.every(k=>text(q[k]))&&Array.isArray(q.steps)&&q.steps.length>0&&q.steps.length<=64&&
  q.steps.every(s=>typeof s?.eta==='string'&&s.eta.endsWith('+08:00')&&beijing(s.eta.length===22?s.eta.slice(0,16)+':00+08:00':s.eta))&&
  (!('mergeAt'in q)||beijing(q.mergeAt))&&(!('range'in q)||text(q.range))&&distinct(q.backlog??[]),
  '请核项目、实际基线、复现与影响、权限及交付条件')
 receipt(q)
 const interpretation=intent(q.analysis,'coordinate',q.evidence)
 const minor=!interpretation?.uncertain&&q.mode==='minor'&&q.risk==='low'&&q.bounded&&q.steps.length===1&&q.steps[0].role==='执行'&&
  q.priority!=='safety'&&brief.every(k=>clear(q[k]))
 return minor?'minor':'major'
}
const set=a=>Array.from(new Set(a))
export function openScope(q,previous,inherited,sources=previous?.sources??ledgerSources()){
 const grade=classify(q)
 ensure(q.revision===(previous?.revision??0)+1,'须按同一原单连续更新需求版本')
 if(previous){
  const old=previous.request
  ensure(q.project===old.project&&q.order===old.order&&q.requester===old.requester&&q.baseline===old.baseline&&
   q.mergeAt===old.mergeAt&&q.at>=previous.last&&(!previous.full||grade==='major'),'原单、分段、基线或扩验范围不可倒退')
  ensure(!previous.returned,'先归集正式退回及联合查因，未完成修复不得用换版抹去')
  ensure(!previous.passed,'已验版本留档，后续需求另行登记')
  for(const s of old.steps)ensure(q.steps.some(n=>n.id===s.id&&n.owner===s.owner&&n.role===s.role),'在办职责不能随版本消失或换人')
 }
 const full=grade==='major'
 const offices=q.steps.map(x=>x.owner?.split('/')[0]).filter(x=>['综合','测试','杂活'].includes(x))
 const leads=set([q.requester,'开发','质检',...(full?['测试','调度',...offices]:[])])
 const cases=set(['original','impact',...(full?['regression']:[]),...(q.backlog??[]),...(previous?.cases??[]),
  ...(q.risk==='high'||q.priority==='safety'?[q.id]:[])])
 ensure(cases.length+inherited.length<=caseLimit,'原单清单含归集项超过 1024，保全原单，禁止截断')
 const state={sources,assessments:structuredClone(previous?.assessments??[]),parallel:[],help:[],matrix:null,measurement:null,failures:previous?.failures??[],request:q,grade,full,revision:q.revision,leads,cases,inherited,acks:[],designs:[],issues:[],
  questions:previous?.questions??[],held:previous?.held??[],history:previous?.history??[],handoffs:previous?.handoffs??[],
  rounds:previous?.rounds??[],returned:null,needsRevision:false,tree:null,self:false,assembled:false,
  frozen:false,submitted:false,passed:false,risks:[...(previous?.risks??[]),...(
   q.risk==='high'||q.priority==='safety'?[q.id]:[])],last:q.at,
  version:digest([q,inherited,cases]),progress:[],expanded:previous?.expanded??false}
 requireAssessment(state,q,previous?'change':'intake')
 traceEvidence(state,{...q,type:'scope'})()
 return state
}

const kinds={
 matrix:['tree','scope','changed','rows'],parallel:['scope','stage','reviewer','lookup','independent','benefit','available','reason','jobs'],
 helperReceipt:['scope','op','identity','supervisor','returned','accepted'],
 handoff:['action','target','message'],reply:['action','target','message','original'],
 early:['note'],risk:['note'],question:['note','affects'],answer:['question','note','synced'],
 blocked:['step','note'],resume:['step'],completed:['step'],ack:['office','scope'],scenario:['office','cases'],
 implemented:['tree','steps'],selftest:['tree','results','included'],assembled:['tree'],freeze:['tree','scope'],
 submit:['tree'],returned:['tree','issues','results','included','reviewer'],supplement:['tree','issues'],joint:['tree','development','quality','note'],
 fixed:['tree','steps','note'],passed:['tree','results','included','reviewer','release'],
 pushed:['tree','authorization'],deployed:['tree','authorization']
}
// Only classify newly proposed scenarios. This never removes an original
// requirement, incident, outstanding risk or previously registered case.
function requiredCase(c){
 const b=c.basis
 if(b===undefined)return true
 ensure(fields(b,['source','severity','rare','impact','reason'])&&
  ['request','usage','incident','risk','gap','hypothesis'].includes(b.source)&&
  ['minor','normal','major'].includes(b.severity)&&typeof b.rare==='boolean'&&
  clear(b.impact)&&text(b.reason),'请说明实际场景或风险依据、影响和通过条件')
 return b.source!=='hypothesis'&&!(b.source==='risk'&&b.rare&&b.severity==='minor')
}
function cases(s,e){
 ensure((s.full?['测试','质检']:['质检']).includes(e.office)&&!s.designs.some(x=>x.office===e.office)&&
  Array.isArray(e.cases)&&e.cases.length&&e.cases.length<=caseLimit,'请按岗独立登记场景，变更需升需求版本')
 for(const c of e.cases){
  ensure(fields(c,['id','normal','exception','expected','basis'])&&orderId(c.id)&&[c.normal,c.exception,c.expected].every(clear)&&
   !['original','impact','regression','expanded'].includes(c.id)&&e.cases.filter(x=>x.id===c.id).length===1&&
   !s.designs.some(d=>d.cases.some(x=>x.id===c.id)),'预期、正常场景和异常输入应分别登记，编号不得重复')
  if(requiredCase(c)&&!s.cases.includes(c.id))s.cases.push(c.id)
 }
 ensure(e.cases.some(c=>s.cases.includes(c.id)),'仅建议或假设不能代替实际验收场景')
 s.designs.push(e)
}
function checkResults(s,e,partial=false){
 const plan=assessment(s)
 ensure(s.matrix&&s.matrix.tree===e.tree&&s.matrix.scope===s.version&&assessmentsComplete(s),
  '还缺本次影响清单或质检并行评估')
 const needed=k=>!plan.carried.includes(k)
 const covered=(a,b)=>partial?distinct(a)&&a.every(id=>b.includes(id)):exact(a,b)
 const proof=r=>hex(r.evidence)
 const basis=r=>['observed','simulated','unverified'].includes(r.basis)
 ensure(Array.isArray(e.results)&&e.results.every(r=>fields(r,['id','actual','result','basis','evidence'])&&proof(r)&&basis(r)&&text(r.actual)&&
  ['pass','fail','pending'].includes(r.result))&&covered(e.results.map(r=>r.id),s.cases.filter(needed))&&
  Array.isArray(e.included)&&covered(e.included.map(x=>x.order),s.inherited.map(r=>r.order).filter(k=>needed('order/'+k)))&&
  e.included.every(x=>fields(x,['order','head','actual','result','basis','evidence'])&&proof(x)&&basis(x)&&text(x.actual)&&
   ['pass','fail','pending'].includes(x.result)&&x.head===s.inherited.find(p=>p.order===x.order)?.head),
  '原例、依赖影响、独立场景、遗留及归集项必须逐项有实值')
 s.measurement=[...e.results,...e.included]
 for(const r of s.measurement)if(r.result!=='pass'||r.basis!=='observed'){
  const k=r.id??'order/'+r.order
  if(!s.failures.includes(k))s.failures.push(k)
 }
 return s.measurement.every(r=>r.result==='pass'&&r.basis==='observed'&&clear(r.actual))
}
export function missing(s){
 const unable=brief.filter(k=>!clear(s.request[k]))
 if(intent(s.request.analysis,'coordinate',s.request.evidence)?.uncertain)unable.push('需求中的未知或冲突待核，核实后按原单修订')
 return [...unable,...s.assessments.filter(x=>!x.receipt).map(x=>x.stage+(x.cutoff?' 事前评估已逾期 ':' 评估缺证 ')+x.trigger),
  ...(s.needsRevision?['风险须升版']:[]),...s.held,
  ...s.handoffs.filter(x=>!x.reply).map(x=>x.message+' 待核回信'),
  ...s.questions.map(q=>q.id),...s.leads.filter(k=>!s.acks.includes(k)),
  ...(s.full?['测试','质检']:['质检']).filter(k=>!s.designs.some(x=>x.office===k)).map(k=>k+'场景')]
}
function addIssues(s,e){
 ensure(Array.isArray(e.issues)&&e.issues.length&&e.issues.length<=caseLimit,'缺集中问题')
 for(const item of e.issues){
  ensure(fields(item,['id','note'])&&orderId(item.id)&&clear(item.note),'问题须有稳定编号和依据')
  const old=s.issues.find(v=>v.id===item.id)
  if(old){ensure(old.note===item.note,'同号问题不一致');continue}
  if(!s.cases.includes(item.id))s.cases.push(item.id)
  s.issues.push(item)
 }
}
export function record(s,e,reviewer){
 receipt(e)
 ensure(Object.hasOwn(kinds,e.type)&&fields(e,[...common,'type',...kinds[e.type]])&&
  e.revision===s.revision&&e.at>=s.last,'回执类型、时序、版本或字段不符')
 const steps=s.request.steps.map(v=>v.id)
 const kind=e.type
 const note=()=>ensure(text(e.note),'请记录脱敏说明')
 const same=()=>ensure(tree(s.tree)&&s.tree===e.tree,'交付树与原回执不一致')
 const free=()=>ensure(!s.passed&&!s.frozen&&!s.submitted&&!s.returned&&!s.needsRevision,'须先处理冻结、退回或升版')
 const version=()=>ensure(s.version===e.scope,'范围确认已过期')
 if(s.passed)ensure(['pushed','deployed'].includes(kind),'已验版本不得追加未经复验的修改')
 const commitEvidence=traceEvidence(s,e)
 if(['passed','returned'].includes(kind)){
  ensure(assessmentsComplete(s)&&s.parallel.some(p=>p.stage==='recheck')&&assessment(s).pending.length===0,
   '独立核验前须重核并行分工、原号交回与直属验收')
  if(kind==='passed')ensure(hex(e.release),'还需主管独立放行依据')
 }
 if(['assembled','freeze','submit'].includes(kind))ensure(assessmentsComplete(s)&&s.matrix&&s.self,'须按现行影响清单核验')
 switch(kind){
 case 'parallel':
  ensure(!s.frozen||s.submitted,'冻结期间不能改动分工')
  parallel(s,e);break
 case 'helperReceipt':helperReceipt(s,e);break
 case 'matrix':{
  free();same();version()
  ensure(!s.assessments.some(w=>w.late),'事前并行评估已逾期，保留原单和实际迟报，不能抵扣')
  ensure(!s.matrix&&assessmentsComplete(s)&&s.designs.length===(s.full?2:1),'缺场景或并行评估，已有判据不得替换')
  s.matrix=matrix(s,e)
  ensure(!s.parallel.some(p=>p.jobs.some(j=>j.cases.some(id=>s.matrix.rows.some(r=>r.id===id&&r.decision==='已过沿用')))),'不能重派沿用项')
  s.self=false;s.assembled=false;s.measurement=null
  break
 }
 case 'handoff':case 'reply':{
  ensure(orderId(e.message)&&/^msg_[a-z0-9]+$/.test(e.message)&&
   ['scope','clarify','implement','test','review','verify'].includes(e.action)&&
   (s.leads.includes(e.target)||steps.includes(e.target)),'核对原生消息、动作及本单对象')
  const pair=x=>x.target===e.target&&x.action===e.action
  if(kind==='handoff'){
   ensure(!s.handoffs.some(x=>pair(x)&&(x.revision===e.revision||!x.reply)),
    '同版已有相同交接或前次送达待核，禁止重派')
   if(s.submitted&&['verify','review'].includes(e.action))closeWindow(s,e)
   s.handoffs.push({...e})
  }else{
   const original=s.handoffs.find(x=>x.message===e.original)
   ensure(original&&!original.reply&&pair(original),'须关联待核的原始交接与对象')
   original.reply={id:e.id,message:e.message,revision:e.revision,at:e.at,evidence:e.evidence}
  }
  break
 }
 case 'early':
  note()
  if(!s.cases.includes(e.id))s.cases.push(e.id)
  if(s.frozen||s.submitted)s.needsRevision=true
  s.assembled=false;s.self=false;s.matrix=null;s.measurement=null;requireAssessment(s,e,'change');break
 case 'risk':
  if(!s.cases.includes(e.id))s.cases.push(e.id)
  note();s.risks.push(e.id);s.full=true;s.needsRevision=true;s.acks=[];s.self=false;s.frozen=false
  s.assembled=false;break
 case 'question':{
  note()
  ensure(distinct(e.affects)&&e.affects.length&&e.affects.every(k=>steps.includes(k)),'疑点须定位受影响步骤')
  const affected=new Set(e.affects)
  for(const parent of affected)for(const child of s.request.steps)
   if(child.after.includes(parent))affected.add(child.id)
  s.questions.push({...e,affects:[...affected]});break
 }
 case 'answer':{
  note()
  const q=s.questions.find(q=>q.id===e.question)
  ensure(q&&exact(e.synced,q.affects),'答复须覆盖全部受影响步骤')
  s.questions=s.questions.filter(x=>x!==q)
  break
 }
 case 'blocked':
  note();ensure(steps.includes(e.step)&&!s.held.includes(e.step),'步骤缺失或已受阻');s.held.push(e.step);break
 case 'resume':
  ensure(s.held.includes(e.step),'不是受阻步骤');s.held=s.held.filter(k=>k!==e.step);break
 case 'completed':{
  free()
  const step=s.request.steps.find(v=>v.id===e.step)
  ensure(step&&step.after.every(id=>s.progress.includes(id))&&!s.progress.includes(step.id)&&
   !s.held.includes(step.id)&&!s.questions.some(q=>q.affects.includes(step.id)),'步骤有阻塞、依赖未完成或已记过')
  closeWindow(s,e);s.progress.push(step.id);break
 }
 case 'ack':
  free();version()
  ensure(s.leads.includes(e.office)&&!s.acks.includes(e.office),'须核同范围各岗原回执')
  s.acks.push(e.office);break
 case 'scenario':free();cases(s,e);break
 case 'implemented':
  free()
  ensure(tree(e.tree)&&!s.held.length&&!s.questions.length&&exact(e.steps,steps)&&!s.assembled,'缺最后一项实现或仍有阻塞，交齐后改动需升版')
  ensure(!s.tree||s.tree!==e.tree,'同树实现不能清除既有判据')
  closeWindow(s,e)
  if(s.tree)requireAssessment(s,e,'change')
  s.tree=e.tree;s.self=false;s.assembled=false;s.progress=steps;s.matrix=null;s.measurement=null;break
 case 'selftest':
  free();same()
  ensure(!s.held.length&&!s.questions.length&&s.designs.length===(s.full?2:1),'有阻塞或缺独立场景')
  s.self=checkResults(s,e);s.assembled=false;break
 case 'assembled':
  free();same();ensure(s.self&&!s.assembled&&!s.held.length&&!s.questions.length,'尚未同树自测交齐或已有回执')
  s.assembled=true;break
 case 'freeze':
  free();same();version()
  ensure(s.self&&s.assembled&&!missing(s).length,'缺全项自测、交齐、真实依据或同范围确认')
  s.frozen=true;break
 case 'submit':
  same();ensure(s.frozen&&!s.submitted&&!s.returned&&!missing(s).length,'未核冻结或已正式送检')
  s.submitted=e.id;requireAssessment(s,e,'recheck');break
 case 'returned':
  same();ensure(s.submitted&&!s.returned,'仅正式独检汇总退回')
  if(s.rounds.length)s.expanded=true
  if('results'in e||'included'in e||'reviewer'in e){
   ensure(digest(e.reviewer??[])===digest(reviewer),'缺固定同名岗复核依据')
   checkResults(s,e,true)
  }
  s.returned=e.id;s.joint=null;addIssues(s,e);break
 case 'supplement':
  same();ensure(s.returned,'补充问题只归入当前集中退回')
  {const n=s.issues.length;addIssues(s,e);if(n!==s.issues.length)s.joint=null}
  break
 case 'joint':
  same();note()
  ensure(s.returned&&hex(e.development)&&hex(e.quality)&&new Set([e.development,e.quality,e.evidence]).size===3,
   '需两主管分别查因并提供联合结论')
  s.joint=e.id;break
 case 'fixed':
  note()
  ensure(s.joint&&s.returned&&tree(e.tree)&&e.tree!==s.tree&&exact(e.steps,steps),'需要联合查因、实际同批改动和新树')
  s.failures=set([...s.failures,...s.issues.map(i=>i.id)])
  s.matrix=null;s.help=[];s.measurement=null
  requireAssessment(s,e,'change')
  s.rounds.push({previous:s.tree,submitted:s.submitted,returned:s.returned,joint:s.joint,fixed:e.id,at:e.at,tree:e.tree})
  s.tree=e.tree;s.self=false;s.assembled=false;s.frozen=false;s.returned=null;s.submitted=false;s.joint=null
  s.issues=[]
  if(s.expanded&&!s.cases.includes('expanded'))s.cases.push('expanded')
  break
 case 'passed':
  same()
  ensure(s.frozen&&s.submitted&&!s.returned&&!missing(s).length&&
   Array.isArray(e.reviewer)&&digest(e.reviewer)===digest(reviewer)&&checkResults(s,e),
   '独立复核的配对、实测或当前状态不符')
  s.passed=true;break
 case 'pushed':case 'deployed':
  same()
  ensure(s.passed&&hex(e.authorization)&&e.authorization!==e.evidence&&!s.history.some(x=>x.type===kind&&x.revision===s.revision),
   '仅能记录另有核准和原始依据的已完成节点');break
 }
 ensure(s.cases.length+s.inherited.length<=caseLimit,'原单清单含归集项超过 1024，保全原单，禁止截断')
 commitEvidence();s.last=e.at;s.history.push(e)
}
