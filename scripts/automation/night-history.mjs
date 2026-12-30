import {hash,json} from '../engine/core.mjs'
import {assess,acceptReview,certified,observeApproval} from './night-proof.mjs'
import {policy,attributed} from './night-uses.mjs'

const digest=value=>hash(json(value))
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const check=x=>{if(!x)throw Error('缺权威原回执或前链不符，保留原号待核')}
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&
 new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v
const parentOf=h=>h.length?digest(h):null

// Previous seals can establish which bytes must be preserved, never the
// absence of an earlier refusal or a right to reuse its evidence.
function originalSeal(x){
 const a=x.audit
 if(!a)return
 const fields=[x.id,x.version,x.operation,x.owner,x.authority,x.receipt,x.verification]
 if(a.policy===2)check(a.seal===digest([...fields,a.uses]))
 else check([3,4,5].includes(a.policy)&&x.proofPolicy===a.policy&&a.bindings&&
  digest(a.uses)===digest(Object.keys(a.bindings))&&
  a.seal===digest([a.policy,...fields,x.parent,x.refusal,...a.policy>=4?[x.rejections]:[],x.correction,x.archive,
   a.bindings,...a.policy===5?[a.sources,x.approvals]:[]]))
}

function rebuild(x,parent,ctx){
 const {host,cycle,authorize,continuity,items,current}=ctx
 const pending=x.state==='requested'&&!x.verified&&!x.audit&&!x.followup&&!x.recurrence
 check(host?.readHistory&&(pending||day(x.verified)&&hex(x.verification)&&hex(x.receipt)))
 originalSeal(x)
 const grant=()=>check(authorize(host,structuredClone(x),cycle)===x.authority)
 grant()
 const chain=host.readHistory(structuredClone(x),cycle)
 grant();current()
 check(chain?.complete===true&&chain.original===true&&hex(chain.source)&&chain.cycle===cycle&&
  ['id','operation','version','owner','domain'].every(k=>chain[k]===x[k])&&
  hex(chain.receipt)&&(!x.receipt||chain.receipt===x.receipt)&&
  Array.isArray(chain.records)&&chain.records.length)
 const {history,...original}=x
 let proof={...original,parent,archive:{original,source:chain.source},proofPolicy:policy,
  receipt:chain.receipt,stage:'observed'}
 for(const k of ['audit','verification','recurrence','followup','refusal','rejections','correction','reserved',
  'disputes','approvals','sources'])delete proof[k]
 // Strategy 4 could lose an approval between the callback and the final
 // permission check. A response page alone cannot prove its absence.
 const indexed=[4,5].includes(x.proofPolicy)
 // Policy 5 tracked rejections but could omit the issuer until a result
 // appeared. Match the original observations before rebuilding from records.
 if(x.proofPolicy===5){
  const observations=new Set(chain.records.map(digest))
  for(const prior of [x.refusal,...x.rejections??[],...x.disputes??[]]){
   if(prior)check(hex(prior.observation)&&observations.has(prior.observation))
  }
 }
 const decisions=new Map()
 if(indexed&&chain.decisions!==undefined){
  check(Array.isArray(chain.decisions))
  for(const decision of chain.decisions){
   const n=decision.index
   check(Number.isSafeInteger(n)&&n>=0&&n<chain.records.length&&!decisions.has(n)&&
    typeof decision.effective==='boolean')
   decisions.set(n,decision)
  }
 }
 let date,follow,firstVerified
 for(const [index,r] of chain.records.entries()){
  check(day(r.cycle)&&r.cycle<=cycle&&(!date||r.cycle>=date)&&
   r.status==='recorded'&&r.operation===x.operation&&r.receipt===chain.receipt&&
   r.owner===x.owner&&r.version===x.version&&attributed(x,r))
  if(!date){
   const first=indexed||x.proofPolicy===3?x.requested:(x.verified??x.requested)
   check(day(first)&&r.cycle===first)
  }
  date=r.cycle
  const result=assess(proof,r,items)
  const decision=decisions.get(index)
  if(decision){
   check(!firstVerified&&proof.refusal&&result.status==='valid')
   const a=observeApproval(proof,r,decision.response,date,()=>{})
   if(!decision.effective)continue
   check(x.correction&&a.approval===x.correction.approval&&a.cycle===x.correction.cycle)
  }
  if(result.status!=='valid'){
   if(firstVerified)check(indexed&&!follow)
   continue
  }
  if(indexed&&proof.refusal&&!firstVerified&&!decision){
   // A valid packet is not itself an approval. Keep every observed use.
   check(!x.correction||date<=x.correction.cycle)
   continue
  }
  check(!pending)
  if(!firstVerified){
   firstVerified=date
   check(date===x.verified)
   if(proof.refusal){
    check(x.refusal?.material===proof.refusal.material&&x.refusal.cycle===proof.refusal.cycle&&
     x.refusal.receipt===proof.receipt&&x.correction?.cycle===date)
   }else check(!x.refusal&&!x.correction)
  }
  proof=acceptReview(proof,r,result,host,cycle,()=>{},x.correction)
  if(proof.correction){
   grant();current()
   for(const k of ['approval','rejected','replacement'])check(proof.correction[k]===x.correction[k])
  }
  const steps=[r.repair,r.selftest,r.independent]
  const {helpers,accepted,returned,...core}=r.review
  check(indexed?x.verification===proof.verification:
   x.verification===digest([...steps,digest(x.audit?.policy===3?core:r.review)])||
    !x.audit&&x.verification===digest(steps))
  if(date>x.verified&&r.followup!==undefined){
   check(!follow||follow.followup===r.followup&&follow.recurred===r.recurred)
   follow??=r
  }
 }
 if(indexed&&(proof.refusal||x.refusal||x.correction))check(Array.isArray(chain.decisions))
 if(x.proofPolicy===5){
  for(const issued of x.approvals??[])check(proof.approvals?.some(v=>v.binding===issued.binding&&
   v.approval===issued.approval&&v.cycle===issued.cycle))
  for(const key of Object.keys(x.sources??{}))check(proof.sources?.[key])
 }
 const bindings={...proof.audit?.bindings,...proof.reserved}
 check(Object.keys(bindings).length&&!Object.hasOwn(bindings,chain.source))
 for(const h of x.audit?.uses??[])check(Object.hasOwn(bindings,h))
 for(const [h,role] of Object.entries({...x.reserved,...x.audit?.bindings}))check(bindings[h]===role)
 if(x.refusal)check(proof.refusal?.material===x.refusal.material&&proof.refusal.cycle===x.refusal.cycle)
 if(pending){
  check(!x.correction&&!proof.audit)
  check(proof.refusal?chain.rejected===true:chain.rejected===false)
  proof.reason=proof.refusal?'refusal':'verification'
  return proof
 }
 check(firstVerified&&proof.audit&&(!chain.rejected||proof.refusal))
 if(x.followup){
  const recurrent=!!x.recurrence||x.state==='pending'&&!x.suspended
  check(follow?.followup===x.followup&&follow.recurred===recurrent)
  if(x.recurrence)check(x.recurrence.cycle===follow.cycle&&
   x.recurrence.anchor===continuity(x,follow.cycle))
  proof.followup=x.followup
  if(recurrent)proof.recurrence={cycle:follow.cycle,anchor:continuity(proof,follow.cycle)}
 }else check(!x.recurrence&&!follow&&x.state!=='closed'&&x.suspended!=='closed')
 check(certified(proof))
 return proof
}

export function startChain(x){
 x.parent=parentOf(x.history??[])
 x.proofPolicy=policy
}

// Validate ancestors in order before any derived operation is considered.
// Commit a reconstructed chain as a unit. Retain the old audit, including
// its incomplete use list, separately from the active claim set.
export function guardChain(row,ctx){
 const past=row.history??[]
 if(!past.length&&row.action!=='defect')return row
 const history=[]
 let changed=false
 for(const entry of [...past,row]){
  let x=entry
  check(x.id===row.id&&x.domain===row.domain&&x.attempt===history.length+1)
  if(x.operation){
   check(ctx.request(x)===x.operation)
   if(x.action==='defect'){
    const parent=parentOf(history)
    if(x.proofPolicy===policy){
     check(x.parent===parent)
     if(x.audit||x.verified||x.followup||x.recurrence||['closed','verified'].includes(x.state)){
      check(day(x.verified)&&certified(x))
      if(x.recurrence)check(x.recurrence.anchor===ctx.continuity(x,x.recurrence.cycle))
     }else check(x===row&&x.state==='requested')
    }else if([3,4,5].includes(x.proofPolicy)||x.receipt||x.verified||x.audit||x.followup||x.recurrence){
     if([3,4,5].includes(x.proofPolicy))check(x.parent===parentOf(past.slice(0,history.length)))
     // Check each descendant against the reconstructed ancestors, including
     // evidence missing from the previously shortened archive.
     const chain={...row,history:[...history,...past.slice(history.length)]}
     x=rebuild(x,parent,{...ctx,items:{...ctx.items,[row.id]:chain}})
     changed=true
    }else{
     check(x===row&&x.state==='requested'&&!x.history?.length)
     x={...x,parent,proofPolicy:policy}
     changed=true
    }
   }
  }
  if(entry===row)return changed?{...x,...history.length?{history}:{}}:row
  history.push(x)
 }
}
