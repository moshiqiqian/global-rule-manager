import {ensure,sha} from '../engine/roots.mjs'
import {secrets} from '../engine/policy.mjs'
import {orderId} from './coordination-plan.mjs'
import {recordedDetail} from './review-evidence.mjs'

const hash=v=>sha(JSON.stringify(v))
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const note=x=>typeof x==='string'&&x.trim()===x&&x.length>1&&x.length<=200&&!secrets.test(x)&&
 !/[\x00-\x1f]|orca_session_id:|[a-z]:[\\/]/i.test(x)
const exact=(row,names)=>row&&Object.keys(row).sort().join(' ')===names.split(' ').sort().join(' ')
import {caseLimit} from './coordination.mjs'
export {caseLimit}
export const eventBytes=4*1024*1024
export const ledgerBytes=32*1024*1024
const set=(a,valid=orderId)=>Array.isArray(a)&&a.length<=caseLimit&&new Set(a).size===a.length&&a.every(valid)
const full=(a,b)=>set(a,x=>b.includes(x))&&a.length===b.length
const taskId=k=>'order/'+k
export function checklist(s){
 const tests=s.designs.flatMap(e=>e.cases)
 return [...s.cases.map(id=>({id,scope:hash([s.request.project,id,tests.find(c=>c.id===id)??s.request.criteria])})),
  ...s.inherited.map(r=>({id:taskId(r.order),scope:r.head}))]
}
// A reference identifies an independently reviewed case and an exact baseline.
// Local attestation is an index to the original evidence, never an approval.
export function matrix(s,e){
 const list=checklist(s),ids=list.map(c=>c.id)
 ensure(ids.length<=caseLimit,'清单超过 1024 项，保全原单，核扩容前不截断或拆号')
 ensure(e.scope===s.version&&s.tree===e.tree&&s.tree&&set(e.changed)&&e.changed.length&&
  Array.isArray(e.rows)&&full(e.rows.map(r=>r.id),ids),'差异、交付树与完整清单必须一致')
 const impacted=new Set(['expanded',...s.risks,...s.failures])
 const invalid=new Set(s.history.filter(x=>x.type==='early'||x.type==='risk').map(x=>x.id))
 const previous=s.rounds.at(-1)?.previous??s.request.baseline
 const claims=new Set(),receipts=new Set()
 const rows=e.rows.map(r=>{
  const {id,owner,modules,depends,reason,prior}=r
  const {scope}=list.find(v=>v.id===id)
  ensure(exact(r,'id owner modules depends reason prior')&&s.reviewers.includes(owner)&&
   set(modules)&&modules.length&&set(depends,x=>x!==id&&ids.includes(x))&&note(reason),'逐项核固定负责人、变更依赖及判断依据')
  if(prior!==null){
   ensure(exact(prior,'id project owner scope version evidence receipt independent result')&&prior.id===id&&
    prior.project===s.request.project&&prior.owner===owner&&hex(prior.scope)&&hex(prior.evidence)&&
    orderId(prior.receipt)&&['pass','fail','pending'].includes(prior.result)&&typeof prior.independent==='boolean'&&
    /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(prior.version)&&
    !claims.has(prior.evidence),'独检前证缺失或串项')
   ensure(!receipts.has(prior.receipt)||recordedDetail(s,prior),'不能跨项挪用独检回执')
   receipts.add(prior.receipt);claims.add(prior.evidence)
  }
  const inherited=s.inherited.find(x=>taskId(x.order)===id)
  if(!prior||!prior.independent||prior.result!=='pass'||prior.scope!==scope||prior.version!==previous||
    inherited&&(!inherited.passed||!recordedDetail(s,prior))||
    invalid.has(id)||modules.some(k=>e.changed.includes(k)||s.amendment?.affected.includes(k)))impacted.add(id)
  return {...r,scope}
 })
 // Propagate both direct changes and gaps through the dependency graph.
 const done=new Set()
 while(done.size<ids.length){
  const before=done.size
  for(const r of rows)if(!done.has(r.id)&&r.depends.every(k=>done.has(k))){
   if(r.depends.some(k=>impacted.has(k)))impacted.add(r.id)
   done.add(r.id)
  }
  ensure(done.size>before,'依赖成环，不能断言不受影响')
 }
 return {id:e.id,tree:e.tree,scope:e.scope,changed:e.changed,rows:rows.map(r=>({...r,
  decision:!r.prior||!r.prior.independent||r.prior.result==='pending'?'未覆盖':impacted.has(r.id)?'需复测':'已过沿用'}))}
}
// Each trigger opens a separate window. A later assessment cannot fill a missed one.
// Ledger order breaks ties at the same Beijing second. Once work completes,
// a later report can explain a missed window, but cannot count as prior review.
export function closeWindow(s,event){
 const open=s.assessments.at(-1)
 if(open&&!open.receipt&&!open.cutoff)
  open.cutoff={id:event.id,type:event.type??'scope',at:event.at}
}
export function requireAssessment(s,event,stage){
 closeWindow(s,event)
 if(stage==='change')s.parallel=[]
 s.assessments.push({stage,trigger:event.id,at:event.at,scope:s.version,revision:s.revision,
  tree:event.tree??s.tree,receipt:null})
}
export function assessmentsComplete(s){
 return s.assessments[0]?.stage==='intake'&&s.assessments.every(x=>x.receipt)
}
export function parallel(s,e){
 const obligation=s.assessments.at(-1)
 const {stage}=obligation
 ensure(!obligation.receipt&&!obligation.late&&obligation.scope===s.version&&obligation.at<=e.at,'评估时点或范围待核')
 const {jobs,reason,independent,benefit,available}=e
 ensure(e.stage===stage&&e.scope===s.version&&s.reviewers.includes(e.reviewer)&&!s.returned&&
  !s.parallel.some(x=>x.stage===stage)&&[independent,benefit,available].every(x=>typeof x==='boolean')&&
  Array.isArray(jobs)&&jobs.length<=64&&hex(e.lookup)&&e.evidence!==e.lookup&&note(reason)&&
  (jobs.length>0)===(independent&&benefit&&available),'质检须按当前阶段查复用和剩余名额，记录分工或不拆依据')
 const assigned=new Set(s.parallel.flatMap(p=>p.jobs.flatMap(j=>j.cases)))
 const pending=pendingJobs(s)
 for(const j of pending)for(const c of j.cases)assigned.add(c)
 for(const job of jobs){
  ensure(exact(job,'op identity supervisor mode cases boundary')&&orderId(job.op)&&
   !s.history.some(h=>h.type==='parallel'&&h.jobs.some(j=>j.op===job.op))&&
   hex(job.identity)&&hex(job.supervisor)&&job.identity!==job.supervisor&&hex(job.boundary)&&
   !pending.some(x=>x.identity===job.identity)&&['reuse','reserve'].includes(job.mode)&&
   set(job.cases,id=>s.cases.includes(id)&&!assigned.has(id))&&job.cases.length&&
   job.cases.every(id=>!s.matrix?.rows.some(r=>r.id===id&&r.decision==='已过沿用')),'仅记录同权验证原操作，禁止跨岗或重复派验')
  job.cases.forEach(id=>assigned.add(id))
 }
 ensure(new Set(jobs.map(j=>j.op)).size===jobs.length&&new Set(jobs.map(j=>j.identity)).size===jobs.length,'助手操作或原号重复')
 const receipt={id:e.id,at:e.at,reviewer:e.reviewer,evidence:e.evidence,lookup:e.lookup}
 if(obligation.cutoff){
  ensure(!jobs.length,'已错过事前评估，不得据迟报新增辅助分工')
  obligation.late=receipt
  return
 }
 obligation.receipt=receipt
 s.parallel.push(e)
}
// Scope changes invalidate readiness, but never discharge a helper's outstanding receipt.
function pendingJobs(s){
 const received=new Set(s.history.filter(e=>e.type==='helperReceipt').map(e=>e.op))
 return s.history.filter(e=>e.type==='parallel').flatMap(e=>e.jobs).filter(j=>!received.has(j.op))
}
export function helperReceipt(s,e){
 const job=pendingJobs(s).find(x=>x.op===e.op)
 ensure(job&&job.identity===e.identity&&job.supervisor===e.supervisor&&e.scope===s.version&&
  hex(e.returned)&&hex(e.accepted)&&new Set([e.returned,e.accepted,e.evidence]).size===3&&
  !s.history.some(x=>[e.returned,e.accepted].includes(x.evidence)||x.type==='helperReceipt'&&
   [x.returned,x.accepted].some(k=>[e.returned,e.accepted].includes(k))),'需原身份交回和直属独立验收')
 s.help.push(e)
}
export function assessment(s){
 const checklistRows=checklist(s)
 const rows=s.matrix?.rows??[]
 const after=s.matrix?s.history.findLastIndex(e=>e.type==='matrix'&&e.id===s.matrix.id):-1
 const phases=s.history.slice(after<0?s.history.length:after+1).filter(e=>['selftest','passed','returned'].includes(e.type)&&
  e.revision===s.revision&&e.tree===s.tree&&e.results)
 const report=which=>{
  const e=phases.findLast(x=>which==='development'?x.type==='selftest':x.type!=='selftest')
  const rows=e&&[...e.results,...e.included]||[]
  const observed=rows.filter(r=>r.basis==='observed')
  return {receipt:e?.id??null,tree:e?.tree??null,rows,observed:observed.length,
   remaining:required.filter(id=>!observed.some(r=>(r.id??taskId(r.order))===id&&r.result==='pass'))}
 }
 const carried=rows.filter(r=>r.decision==='已过沿用').map(r=>r.id)
 const pending=pendingJobs(s).map(j=>j.op)
 const required=checklistRows.map(x=>x.id).filter(k=>!carried.includes(k))
 const development=report('development'),independent=report('independent')
 const advisory=s.designs.flatMap(e=>e.cases.filter(c=>!s.cases.includes(c.id))
  .map(c=>({id:c.id,office:e.office,receipt:e.id,basis:c.basis,expected:c.expected})))
 return {limit:caseLimit,stages:s.assessments,stageGaps:s.assessments.filter(x=>!x.receipt),checklist:checklistRows,plan:s.matrix,parallel:s.parallel,receipts:s.help,pending,
  ...(advisory.length?{advisory}:{}),
  required,carried,development,independent,newObserved:development.observed,remaining:development.remaining}
}
