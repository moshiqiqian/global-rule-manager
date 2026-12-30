import {ensure} from '../engine/roots.mjs'
import {orderId} from './coordination-plan.mjs'
import {digest} from './review-flow.mjs'

// 字段顺序不属于需求变化。步骤按稳定号比较，不把重新排列或回执换号当作新范围。
function normalize(value){
 if(Array.isArray(value))return value.map(normalize)
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalize(value[k])]))
 return typeof value==='string'?value.trim().replace(/\s+/g,' '):value
}
function scope(q){
 const {at,id,evidence,revision,...rest}=q
 return normalize({...rest,backlog:[...(q.backlog??[])].sort(),steps:q.steps.map(step=>({...step,
  after:[...step.after].sort()})).sort((a,b)=>a.id<b.id?-1:1)})
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
export function changeProof(old,next,ledger,message){
 ensure(orderId(message)&&/^msg_[a-z0-9]+$/.test(message),'缺授权原消息编号')
 const before=scope(old.request),after=scope(next.request)
 const keys=[...new Set([...Object.keys(before),...Object.keys(after)])].sort()
 const changed=keys.filter(k=>!same(before[k],after[k]))
 if(!same(old.inherited,next.inherited))changed.push('carry')
 ensure(changed.length,'没有实际范围变更，沿用原单')
 const direct=after.steps.filter(t=>!same(t,before.steps.find(o=>o.id===t.id))).map(t=>t.id)
 const affected=new Set(changed.every(k=>k==='steps')?direct:after.steps.map(t=>t.id))
 for(const id of affected)for(const t of after.steps)if(t.after.includes(id))affected.add(t.id)
 const prior=old.amendment?.preserved??[]
 const preserved=old.history.filter(e=>e.type==='completed'&&old.progress.includes(e.step)&&!affected.has(e.step)&&
   (e.revision===old.revision||prior.some(p=>p.id===e.id)))
  .filter((e,i,a)=>!a.slice(i+1).some(x=>x.step===e.step)).map(e=>({step:e.step,id:e.id,evidence:e.evidence}))
 const diff=changed.map(k=>[k,k==='carry'?old.inherited:before[k],k==='carry'?next.inherited:after[k]])
 return {project:after.project,order:after.order,message,id:next.request.id,at:next.request.at,
  fromRevision:old.revision,fromScope:old.version,ledger,changed,delta:digest(diff),toScope:next.version,
  affected:[...affected],preserved}
}
export function amendScope(old,next,proof){
 next.amendment=proof
 next.progress=proof.preserved.map(x=>x.step)
 next.questions=old.questions.map(q=>{
  const targets=new Set(q.affects)
  for(const id of targets)for(const s of next.request.steps)if(s.after.includes(id))targets.add(s.id)
  return {...q,affects:[...targets]}
 })
 // 保留旧实测来源供追溯。新范围确认、场景、当树自测和冻结必须分别重核。
 next.priorChecks=old.designs.map(e=>({office:e.office,id:e.id,evidence:e.evidence,cases:e.cases}))
}
