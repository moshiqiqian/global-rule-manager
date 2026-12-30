import {inspect,material,policy,refused} from './night-uses.mjs'
import {hash,json} from '../engine/core.mjs'

const digest=value=>hash(json(value))
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const tree=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v)
const check=ok=>{if(!ok)throw Error('原操作的独验来源或用途待核')}
const binds=(obj,fields)=>Object.entries(fields).every(([k,v])=>!(k in obj)||obj[k]===v)
const seal=(x,bindings,sources)=>digest([policy,x.id,x.version,x.operation,x.owner,x.authority,x.receipt,
 x.verification,x.parent,x.refusal,x.rejections,x.correction,x.archive,bindings,sources,x.approvals])

export function certified(x){
 if(x.action!=='defect')return true
 const a=x.audit
 return !!(x.proofPolicy===policy&&a?.policy===policy&&a.bindings&&Array.isArray(a.uses)&&
  digest(a.uses)===digest(Object.keys(a.bindings))&&a.sources&&a.seal===seal(x,a.bindings,a.sources)&&
  Object.entries(a.sources).every(([h,facts])=>Object.entries(facts).every(([k,v])=>x.sources?.[h]?.[k]===v))&&
  (!x.followup||a.bindings[x.followup]==='followup/'+(x.recurrence||x.reason==='recurrence'?'yes':'no')))
}

// A returned approval is evidence of receipt only. Its observed use must
// survive a lost lease, even if the caller is working on a detached probe.
export function observeApproval(x,r,a,cycle,checkpoint){
 const replacement=material(r)
 check(x.refusal&&replacement!==x.refusal.material)
 check(a?.current===true&&a.approved===true&&a.cycle===cycle&&a.id===x.id&&a.operation===x.operation&&
  a.owner===x.owner&&a.version===x.version&&a.receipt===x.receipt&&a.domain===x.domain&&
  a.reviewer===r.reviewer&&a.rejected===x.refusal.material&&a.replacement===replacement&&
  hex(a.approval)&&![x.receipt,x.owner,x.authority,x.refusal.material,replacement].includes(a.approval))
 const key=a.approval
 const binding=digest([a.id,a.operation,a.owner,a.domain,a.receipt,a.version,a.reviewer,a.rejected,replacement])
 const known=x.approvals?.find(e=>e.approval===key)
 const used=x.reserved?.[key]??x.audit?.bindings?.[key]
 if(known)check(known.binding===binding&&used==='correction')
 else{
  check(used===undefined)
  x.approvals??=[]
  x.approvals.push({approval:key,cycle,binding,rejected:a.rejected,replacement,reviewer:a.reviewer})
  x.reserved={...x.reserved,[key]:'correction'}
  checkpoint()
 }
 return {rejected:a.rejected,replacement,approval:key,cycle}
}

// Attribution must already have been checked by the authenticated reader.
// Inspect every item before making an all-or-nothing decision on the report.
export function assess(x,r,items){
 const observation=inspect(x,r,items)
 const bad=reason=>{
  refused(x,r,observation,reason)
  return {status:'rejected',reason}
 }
 const {issues,bindings}=observation
 if(issues.size)return bad([...issues].join('/'))
 if(r.reviewer===x.owner)return bad('reviewer')
 if(r.delivered!==true||![r.repair,r.selftest,r.independent].every(hex)||r.review==null)
  return {status:'incomplete'}
 try{
  const verification=validate(x,r)
  return {status:'valid',verification,bindings,items,claims:observation.claims}
 }catch{return bad('invalid-review')}
}

// Only a trusted correction can promote a new, valid replacement. No
// fields of the original or replacement are removed on a failed approval.
export function acceptReview(x,r,result,host,cycle,checkpoint,originalDecision){
 check(result.status==='valid')
 const {verification}=result
 const bindings={...result.bindings}
 let approved
 if(!x.correction&&x.refusal){
  const replacement=material(r)
  check(replacement!==x.refusal.material&&typeof host.confirmCorrection==='function')
  const a=host.confirmCorrection(structuredClone(x),cycle,replacement)
  approved=observeApproval(x,r,a,cycle,checkpoint)
  if(originalDecision){
   check(['approval','rejected','replacement'].every(k=>approved[k]===originalDecision[k]))
   approved.cycle=originalDecision.cycle
  }
  bindings[approved.approval]='correction'
 }
 const candidate=structuredClone(x)
 if(approved){
  candidate.correction=approved
  check(!inspect(candidate,r,result.items).issues.size)
 }
 delete candidate.reserved
 // New claims from a later rejected packet remain reserved separately.
 // Only admitted claims may extend an existing audit.
 if(x.audit){
  const current=new Set(result.claims.map(([h])=>h))
  for(const [h,role] of Object.entries(bindings)){
   if(!Object.hasOwn(x.audit.bindings,h)&&!current.has(h)){
    candidate.reserved??={}
    candidate.reserved[h]=role
    delete bindings[h]
   }
  }
 }
 candidate.verification=verification
 const sources=Object.fromEntries(Object.entries(candidate.sources??{}).filter(([h])=>Object.hasOwn(bindings,h)))
 candidate.audit={policy,uses:Object.keys(bindings),bindings,sources,seal:seal(candidate,bindings,sources)}
 return candidate
}

function validate(x,r){
 const a=r.review,steps=[r.repair,r.selftest,r.independent]
 const scope={domain:x.domain,platform:x.platform,subject:x.subject,origin:x.origin,project:x.subject,scope:x.id,
  version:x.version,operation:x.operation,owner:x.owner}
 check(r.status==='recorded'&&r.delivered===true&&r.passed===true&&r.paired===true&&
  r.coverageComplete===true&&hex(r.reviewer)&&r.reviewer!==x.owner&&tree(r.tree)&&
  binds(r,{...scope,id:x.id,release:a?.release})&&a?.id===x.id&&a.version===x.version&&a.tree===r.tree&&
  a.reviewer===r.reviewer&&a.selftest===r.selftest&&a.independent===r.independent&&
  binds(a,{...scope,receipt:r.receipt,repair:r.repair,passed:true,paired:true,coverageComplete:true})&&
  Array.isArray(a.checks)&&a.checks.length&&new Set(a.checks.map(c=>c.id)).size===a.checks.length)
 if(x.audit)check(certified(x))
 for(const c of a.checks){
  check(hex(c.id)&&c.passed===true&&typeof c.change==='boolean'&&
   binds(c,{...scope,reviewer:r.reviewer,independent:true,role:'independent',result:'pass'})&&
   !('accepted'in c||'returned'in c))
  check(hex(c.evidence))
  if(c.basis==='observed'){
   check(c.tree===r.tree&&!('prior'in c))
  }else{
   const p=c.prior
   check(c.basis==='carried'&&!c.change&&c.independent===true&&p?.id===c.id&&
    p.evidence===c.evidence&&p.reviewer===r.reviewer&&p.subject===x.subject&&
    binds(p,{...scope,role:'independent',result:'pass'})&&!('accepted'in p||'returned'in p)&&
    p.version===x.version&&tree(p.tree)&&p.tree!==r.tree&&p.passed===true&&p.independent===true&&
    binds(c,{tree:p.tree})&&hex(p.receipt))
  }
 }
 check(hex(a.release))
 const {helpers,accepted,returned,...core}=a
 // Scope and evidence still bind each row. A list permutation cannot
 // change the identity of an otherwise identical set of checks.
 core.checks=[...core.checks].sort((l,r)=>l.id===r.id?0:l.id<r.id?-1:1)
 const version=digest([...steps,digest(core)])
 check(!x.verification||x.verification===version)
 return version
}
