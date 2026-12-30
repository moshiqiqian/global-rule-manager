import {hash,json} from '../engine/core.mjs'

const digest=value=>hash(json(value))
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const object=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)
// A policy 5 seal cannot attest to facts first seen in an incomplete item.
export const policy=6

// Inventory is deliberately independent of acceptance. Never short-circuit
// at the first bad helper or failed check. Keep fingerprints, not payloads.
function inventory(r){
 const claims=[],issues=new Set(),failed=[]
 const flag=reason=>issues.add(reason)
 const claim=(value,role)=>{
  if(hex(value))claims.push([value,role])
  else flag('malformed-claim')
 }
 const rowKey=id=>hex(id)?id:'unknown'
 for(const k of ['receipt','repair','selftest','independent','release']){
  if(r[k]!=null)claim(r[k],k)
  if(r.review?.[k]!=null&&r.review[k]!==r[k]){
   claim(r.review[k],k)
   if(r[k]!=null)flag('envelope')
  }
 }
 for(const [side,source] of [['receipt',r],['review',r.review]]){
  if(!object(source))continue
  for(const k of ['accepted','returned'])if(k in source)claim(source[k],side+'/'+k)
  if(!('helpers'in source))continue
  if(!Array.isArray(source.helpers)){flag('helpers');continue}
  for(const m of source.helpers){
   if(!object(m)){flag('helper-pair');continue}
   const pair=digest([m.op,m.identity,m.supervisor,m.returned,m.accepted])
   for(const k of ['returned','accepted']){
    if(!hex(m[k]))flag('helper-pair')
    if(k in m)claim(m[k],side+'/'+pair+'/'+k)
   }
  }
 }
 const checks=r.review?.checks
 if(checks!==undefined&&!Array.isArray(checks))flag('checks')
 const ids=new Set()
 const adverse=row=>row.passed===false||row.independent===false||
  row.result!==undefined&&row.result!=='pass'||row.role!==undefined&&row.role!=='independent'
 for(const c of Array.isArray(checks)?checks:[]){
  if(!object(c)){flag('check-shape');continue}
  const key=rowKey(c.id)
  if(key==='unknown'||ids.has(key))flag('check-identity')
  ids.add(key)
  if('evidence'in c)claim(c.evidence,'check/'+key)
  if('receipt'in c)claim(c.receipt,'receipt/'+key)
  for(const field of ['accepted','returned']){
   for(const [kind,src] of [['check',c],['prior',c.prior]]){
    if(object(src)&&field in src){
     claim(src[field],kind+'/'+key+'/'+field)
     flag('check-role')
    }
   }
  }
  if(object(c.prior)){
   const prior=rowKey(c.prior.id)
   if('evidence'in c.prior&&(prior!==key||c.prior.evidence!==c.evidence))claim(c.prior.evidence,'check/'+prior)
   if('receipt'in c.prior)claim(c.prior.receipt,'prior/'+prior)
   if(prior!==key||c.prior.evidence!==c.evidence)flag('prior-identity')
   if(adverse(c.prior)){
    if(hex(c.prior.evidence))failed.push(c.prior.evidence)
    flag('prior-result')
   }
   if(c.basis!=='carried')flag('prior-basis')
  }
  if(c.role!==undefined&&c.role!=='independent')flag('check-role')
  if(adverse(c)){
   if(hex(c.evidence))failed.push(c.evidence)
   flag('check-result')
  }
 }
 if('followup'in r){
  if(typeof r.recurred!=='boolean')flag('followup')
  claim(r.followup,'followup/'+(r.recurred===true?'yes':r.recurred===false?'no':'unknown'))
 }
 if(r.paired===false||r.passed===false||r.review?.passed===false||r.review?.paired===false)flag('verdict')
 return {claims,issues,failed}
}

// Store only facts that were actually observed or are fixed by this operation.
// Absence may be filled later. It cannot erase an earlier claim. The reviewer
// of a release/independent report is not the issuer of the original request.
function sourcesOf(x,r,issues){
 const entries=[],blocked=new Set()
 const a=object(r.review)?r.review:{}
 const checks=Array.isArray(a.checks)?a.checks.filter(object):[]
 const declared=[r.reviewer,a.reviewer,...checks.flatMap(c=>[c.reviewer,c.prior?.reviewer])]
 const reviewer=declared.find(hex)
 const tree=r.tree??a.tree
 const scope={id:x.id,version:x.version,domain:x.domain,platform:x.platform,subject:x.subject,origin:x.origin,
  project:x.subject,scope:x.id,operation:x.operation,owner:x.owner,reviewer,tree}
 const {id,tree:currentTree,...detail}=scope
 const mismatches=(obj,expected)=>object(obj)?Object.keys(expected).filter(k=>
  expected[k]!==undefined&&k in obj&&expected[k]!==obj[k]):[]
 const envelope=mismatches(a,scope)
 if(envelope.length)issues.add('review-binding')
 const negative=v=>v.passed===false||v.independent===false||
  'role'in v&&v.role!=='independent'||'result'in v&&v.result!=='pass'
 const remember=(values,fields,bad,complete)=>{
  const keys=[...new Set(values.filter(hex))]
  if(!keys.length)return
  const facts=Object.fromEntries(Object.entries(fields).filter(([,v])=>v!==undefined)
   .map(([k,v])=>[k,digest(v)]))
  entries.push({source:digest(facts),keys,bad,complete,facts})
  if(bad.length)for(const h of keys)blocked.add(h)
 }
 // Summary credentials are independently reusable only by the same issuer
 // for the same subject and tree. A change of issuer needs new credentials.
 const summary={scope:digest([id,x.operation,x.owner,x.subject,x.origin,x.domain,x.platform,x.version]),
  reviewer,tree:currentTree}
 const reportFaults=[...envelope]
 if(r.reviewer!==undefined)summary.issuer=r.reviewer
 if(a.reviewer!==undefined)summary.reviewIssuer=a.reviewer
 if(envelope.length)summary.contested=envelope.map(k=>[k,a[k]])
 if(reviewer===x.owner)reportFaults.push('reviewer')
 if(r.paired===false||a.paired===false||r.passed===false||a.passed===false)reportFaults.push('verdict')
 remember([r.independent,a.independent,r.release,a.release],summary,reportFaults,
  !!(reviewer&&tree&&hex(r.independent)&&hex(a.release)))
 for(const c of checks){
  const p=object(c.prior)?c.prior:null
  const bad=[...mismatches(c,detail),...mismatches(p,detail).map(k=>'prior.'+k)]
  if(bad.length)issues.add('check-binding')
  if(c.basis==='observed'&&mismatches(c,{tree}).length||
    p&&('tree'in c&&c.tree!==p.tree||p.tree===tree)){
   bad.push('tree');issues.add('check-tree')
  }
  if(p&&(!hex(p.reviewer)||!hex(p.version)||!hex(p.subject)||!hex(p.receipt)||
    !hex(p.evidence)||!hex(p.id)||p.independent!==true||p.passed!==true||
    typeof p.tree!=='string'||!/^[0-9a-f]{40}$/.test(p.tree))){
   bad.push('prior-proof');issues.add('prior-proof')
  }
  if(p&&(p.id!==c.id||p.evidence!==c.evidence))bad.push('prior-identity')
  if(negative(c)||p&&negative(p))bad.push('verdict')
  if(p&&c.basis==='carried'&&c.change===true){bad.push('changed');issues.add('changed-prior')}
  if(reviewer===x.owner)bad.push('reviewer')
  if(envelope.length)bad.push(...envelope.map(k=>'review.'+k))
  const facts={...summary,item:c.id,basis:c.basis??(p?'carried':undefined),change:c.change,
   sourceTree:c.tree??p?.tree??(c.basis==='observed'?tree:undefined),
   evidence:c.evidence,receipt:c.receipt,passed:c.passed,independent:c.independent,role:c.role,result:c.result}
  if(bad.length)facts.contestedItem=bad.map(k=>[k,k.startsWith('prior.')?p?.[k.slice(6)]:c[k]])
  if(p)Object.assign(facts,{prior:p.id,priorReviewer:p.reviewer,priorSubject:p.subject,
   priorVersion:p.version,priorTree:p.tree,priorEvidence:p.evidence,priorReceipt:p.receipt,
   priorPassed:p.passed,priorIndependent:p.independent,priorRole:p.role,priorResult:p.result})
  const complete=hex(r.reviewer)&&hex(c.id)&&hex(c.evidence)&&c.passed===true&&
   (c.basis==='observed'||!!p&&hex(p.id)&&hex(p.subject)&&hex(p.reviewer)&&hex(p.version))
  remember([c.evidence,c.receipt,p?.evidence,p?.receipt],facts,bad,complete)
 }
 return {entries,blocked}
}

// Preserve each identified source before validation. A rejected report can
// reserve a use but cannot establish that a check passed.
export function inspect(x,r,items){
 const {claims,issues,failed}=inventory(r)
 const {entries,blocked}=sourcesOf(x,r,issues)
 // A partial observation constrains later reads without granting a pass.
 const past=[x.refusal,...x.rejections??[],...x.disputes??[]].filter(Boolean)
 const invalid=new Set(past.flatMap(entry=>entry.blocked??[]))
 const sources={...x.sources}
 for(const {keys,facts} of entries){
  for(const h of keys){
   if(invalid.has(h))issues.add('disputed-source')
   const known=sources[h]??{}
   if(Object.entries(facts).some(([k,v])=>Object.hasOwn(known,k)&&known[k]!==v)){
    // Conflicting claims are preserved with the rejection, not spliced
    // into an earlier, compatible set of observations.
    issues.add('different-source')
   }else sources[h]={...known,...facts}
  }
 }
 if(Object.keys(sources).length)x.sources=sources
 const bindings={...x.reserved,...x.audit?.bindings}
 const markers=op=>[op.refusal?.material,op.correction?.replacement,op.archive?.source,
  ...op.rejections?.map(row=>row.material)??[]]
 const seen=new Set([x.operation,x.evidence,x.id,x.owner,r.reviewer,x.authority,...x.negative??[],...markers(x)])
 const denied=new Set(past.flatMap(item=>item.failed??[]))
 for(const item of Object.values(items)){
  for(const prev of [...item.history??[],item]){
   if(prev.operation===x.operation)continue
   for(const h of [prev.receipt,prev.evidence,prev.followup,prev.correction?.approval,...markers(prev),
    ...prev.audit?.uses??[],...Object.keys(prev.reserved??{})])if(h)seen.add(h)
  }
 }
 if(x.correction)claims.push([x.correction.approval,'correction'])
 for(const [h,role] of claims){
  if(seen.has(h))issues.add('duplicate')
  if(denied.has(h)&&role.startsWith('check/'))issues.add('rejected-check')
  seen.add(h)
  if(Object.hasOwn(bindings,h)&&bindings[h]!==role)issues.add('role-conflict')
  else bindings[h]=role
 }
 // Do not alias the caller’s mutable decision object.
 const extra=Object.entries(bindings).filter(([h])=>!Object.hasOwn(x.audit?.bindings??{},h))
 if(extra.length)x.reserved=Object.fromEntries(extra)
 return {bindings,claims,issues,failed,entries,blocked:[...blocked]}
}

export function refused(x,r,observation,reason){
 const {cycle,receipt}=r
 const original={cycle,receipt,reason,material:material(r),claims:observation.claims,failed:observation.failed,
  blocked:observation.blocked,items:observation.entries,observation:digest(r)}
 if(x.audit){
  // The accepted audit is immutable on rejection. Keep later observations
  // independently, including follow-up claims not in the core document.
  x.disputes??=[]
  if(!x.disputes.some(v=>v.audit?.seal===x.audit.seal))original.audit=structuredClone(x.audit)
  if(!x.disputes.some(v=>v.observation===original.observation))x.disputes.push(original)
  return
 }
 x.refusal??=original
 // Preserve the identity of further conflicting submissions without
 // replacing the initial rejection that the reviewer must address.
 if(original.observation!==x.refusal.observation){
  x.rejections??=[]
  if(!x.rejections.some(v=>v.observation===original.observation))x.rejections.push(original)
 }
}

export function material(r){
 const {cycle,followup,recurred,...record}=r
 return digest(record)
}

export function attributed(x,r){
 return ['id','domain','subject','platform','origin','operation','owner','version'].every(k=>
  !(k in r)||r[k]===x[k])&&(!('scope'in r)||r.scope===x.id)&&(!('project'in r)||r.project===x.subject)
}
