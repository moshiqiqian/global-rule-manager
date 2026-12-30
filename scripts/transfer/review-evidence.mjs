import {ensure} from '../engine/roots.mjs'

// Rebuilt from the original project events on every read. A new label cannot
// detach a digest from the role and subject for which it was first recorded.
const key=p=>JSON.stringify([p.project,p.order,p.id,p.owner,p.version,p.scope,
 p.receipt,p.evidence,p.independent,p.result])
const conflict='证据来源、事项或用途冲突，保留原记录待核'
export function ledgerSources(){
 return {digests:new Map(),receipts:new Map()}
}
export function recordedDetail(s,prior){
 const entry=s.sources.digests.get(prior.evidence)
 return ['returned-detail','passed-detail'].includes(entry?.role)&&
  entry.proof===key({...prior,order:s.request.order})
}
export function traceEvidence(s,e){
 const book=s.sources
 const digests=new Map(),receipts=new Map()
 const known=h=>digests.get(h)??book.digests.get(h)
 const named=id=>receipts.get(id)??book.receipts.get(id)
 const claim=(h,role,proof)=>{
  if(h===undefined)return
  ensure(!known(h),conflict)
  digests.set(h,{role,proof})
 }
 ensure(!named(e.id),conflict)
 receipts.set(e.id,{role:e.type})
 claim(e.evidence,e.type)
 for(const role of ['release','returned','accepted','authorization','development','quality','lookup'])
  claim(e[role],role)
 const project=s.request.project,order=s.request.order
 const independent=e.type==='passed'||e.type==='returned'
 const byId=new Map(s.matrix?.rows.map(x=>[x.id,x]))
 for(const [rows,included] of [[e.results,false],[e.included,true]]){
  for(const r of rows??[]){
   const id=included?'order/'+r.order:r.id
   const item=byId.get(id)
   const proof=independent&&r.basis==='observed'&&item?key({project,order,id,owner:item.owner,
    scope:item.scope,version:e.tree,receipt:e.id,evidence:r.evidence,independent:true,result:r.result}):null
   claim(r.evidence,e.type+'-detail',proof)
  }
 }
 for(const {id,prior} of e.rows??[]){
  if(!prior)continue
  const binding=key({...prior,order})
  const source=known(prior.evidence),receipt=named(prior.receipt)
  if(source||receipt){
   // Only an exact reference to an independent detail (or an unchanged
   // external reference) is repeatable. A whole report is not a case.
   ensure(source?.proof===binding&&receipt&&
    ['prior','returned','passed'].includes(receipt.role),conflict)
  }else{
   ensure(prior.id===id&&prior.project===project,conflict)
   claim(prior.evidence,'prior',binding)
   receipts.set(prior.receipt,{role:'prior'})
  }
 }
 return ()=>{
  for(const [k,v] of digests)book.digests.set(k,v)
  for(const [k,v] of receipts)book.receipts.set(k,v)
 }
}
