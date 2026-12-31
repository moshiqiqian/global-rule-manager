import fs from 'node:fs'
import {under,demand} from '../engine/platform-scope.mjs'
import {digest,read} from '../engine/codex-local.mjs'
import {ensure} from '../engine/roots.mjs'
import {publish} from '../transfer/offline-io.mjs'

// This table describes scope, not registration, authority or a successful run.
export const taskClass=id=>id==='briefing'?'common':
 ['memory','summary'].includes(id)?'platform':'unassigned'
const validPeriod=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&s.length===10&&
 Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const exists=p=>fs.lstatSync(p,{throwIfNoEntry:false})!==undefined
const bytes=data=>Buffer.from(JSON.stringify(data))
// Concurrent operations share the task directories, never a claim or receipt.
// A failed publisher must not remove even an empty parent under another writer.
function publishOnce(file,data,guard){
 try{
  publish([[file,data]],guard,undefined,[],undefined,undefined,{sharedParents:true})
  return true
 }catch(e){
  if(e.code!=='EEXIST'||e.syscall!=='link'||e.dest!==file||!exists(file))throw e
  return false
 }
}
function names(s,job){
 const {id,kind,period}=job
 ensure(typeof id==='string'&&/^[a-zA-Z0-9_-]{1,75}$/.test(id)&&validPeriod(period)&&
  ['common','platform'].includes(kind),'任务或北京时间周期不明确')
 const assigned=taskClass(id)
 ensure(assigned==='unassigned'||assigned===kind,'任务范围与登记不符')
 const operation=digest(['local-task-v1',kind,kind==='common'?null:s.platform,id,period])
 // Only opaque claims are shared. The originating domain holds the actual receipt.
 const claim=under(kind==='common'?s.common:s.tasks,'once/'+operation+'.json')
 const done=under(s.tasks,'receipts/'+operation+'.json')
 return {operation,claim,done}
}
export function taskState(s,job){
 const {operation,claim,done}=names(s,job)
 if(!exists(claim)&&!exists(done))return {state:'unobserved',operation}
 ensure(exists(claim),'执行凭据与占位不一致')
 // The winning writer briefly has its staging link as well. Do not read an
 // unverified file or treat it as an absent claim. Reconcile on the next read.
 const pending={state:'pending',operation}
 if(fs.lstatSync(claim).nlink!==1)return pending
 const record=read(claim)
 ensure(record.schema===1&&record.operation===operation&&typeof record.source==='string'&&
  /^[a-f0-9]{64}$/.test(record.source),'任务占位冲突')
 if(record.source!==digest([s.platform,s.owner]))return {state:'held',operation}
 if(!exists(done))return {state:'held',operation}
 if(fs.lstatSync(done).nlink!==1)return pending
 const proof=read(done)
 ensure(proof.operation===operation&&proof.platform===s.platform&&record.source===digest([s.platform,s.owner])&&
  proof.state==='completed'&&typeof proof.receipt==='string'&&/^[0-9a-f]{64}$/.test(proof.receipt),'本端回执不一致')
 return {state:'completed',operation}
}
export function taskView(ctx,period=new Date(Date.now()+28800000).toISOString().slice(0,10)){
 const {scope:s,recheck}=ctx
 demand(s)
 const jobs=['briefing','memory','summary'].map(id=>{
  const kind=taskClass(id)
  return {id,kind,period,...taskState(s,{id,kind,period})}
 })
 recheck()
 return {platform:s.platform,jobs,scheduled:false,invoked:false,deliveryVerified:false}
}

// Trusted scheduler interface only. Never accept a callback, permission or
// command from an input file. The adapter owns the period and independent receipt.
export async function runScheduled(ctx,key,driver){
 ensure(['definition','authorize','execute','readBack'].every(k=>typeof driver?.[k]==='function'),
  '受信执行端不完整，未申请占位')
 const {scope:s,recheck}=ctx
 const guard=()=>{demand(s);recheck()}
 guard()
 const job=Object.freeze({...driver.definition(key)})
 const {id,kind,period}=job
 const {operation,claim,done}=names(s,job)
 const source=digest([s.platform,s.owner])
 const allow=()=>{
  guard()
  const expected=Object.freeze({operation,id,kind,period,owner:s.owner,platform:s.platform,version:s.version})
  const a=driver.authorize(expected)
  ensure(a?.allowed===true&&Object.keys(expected).every(k=>a[k]===expected[k])&&
   digest(job)===digest(driver.definition(key)),'任务执行人、当前周期或权限待核')
 }
 allow()
 let status=taskState(s,job),invoked=false
 if(status.state==='pending')return {...status,invoked}
 if(status.state==='unobserved'){
  // A new storage location cannot by itself establish absence of an earlier run.
  const prior=await driver.readBack(operation)
  if(prior?.operation!==operation||prior.state!=='not-run'||prior.period!==period||
    prior.kind!==kind||prior.platform!==s.platform||prior.complete!==true)
   return {state:'pending',operation,invoked:false}
  allow()
  const ticket=bytes({schema:1,operation,source})
  if(!publishOnce(claim,ticket,guard))return {...taskState(s,job),invoked:false}
  allow()
  ensure(digest(read(claim))===digest({schema:1,operation,source}),'任务占位变更')
  invoked=true
  try{await driver.execute(key,operation)}catch{/* Unknown outcome. Only reconcile the original operation. */}
 }
 if(status.state==='completed'||read(claim).source!==source)return {...taskState(s,job),invoked}
 allow()
 const receipt=await driver.readBack(operation)
 if(receipt?.operation!==operation||receipt?.state!=='completed'||receipt?.platform!==s.platform||
    receipt?.owner!==s.owner||typeof receipt.digest!=='string'||!/^[0-9a-f]{64}$/.test(receipt.digest))
  return {state:'held',operation,invoked}
 allow()
 ensure(digest(read(claim))===digest({schema:1,operation,source}),'任务占位变更')
 const proof={operation,platform:s.platform,state:'completed',receipt:receipt.digest}
 if(!publishOnce(done,bytes(proof),guard)){
  const current=taskState(s,job)
  if(current.state==='pending')return {...current,invoked}
  ensure(current.state==='completed'&&digest(read(done))===digest(proof),'本端回执冲突')
 }
 return {...taskState(s,job),invoked}
}
