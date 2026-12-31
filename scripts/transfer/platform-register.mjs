// The dispatch log records an authorised manager's work. Never consult it
// for management rights, group membership, duty assignment or client identity.
import fs from 'node:fs'
import path from 'node:path'
import {ensure,sha,insideRoot} from '../engine/roots.mjs'
import {under} from '../engine/platform-scope.mjs'
import {digest,load,decode,read} from '../engine/codex-local.mjs'
import {inspectTrail,scope,ready} from './training-proof.mjs'
import {publish} from './offline-io.mjs'

const check=b=>ensure(b,'原登记、版本、直属、直接回执或凭据不符，保留待核')
const message=x=>typeof x==='string'&&/^msg_[a-zA-Z0-9_-]{1,120}$/.test(x)
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x&&Date.parse(x)<=Date.now()
const keys=(o,list)=>o&&typeof o==='object'&&Object.keys(o).sort().join(' ')===list.split(' ').sort().join(' ')
const ids=e=>[e.proof,e.review?.reply,e.review?.approval,e.review?.delivery].filter(Boolean)
const valid=x=>typeof x==='string'&&x.trim()===x&&!!x&&!/[|\x00-\x1f]/.test(x)
const textHash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)

function append(r,status,proof,at,review){
 const e={actor:r.managerId,id:r.id,workspace:r.workspace,scope:scope(r),version:r.required,status,proof,at}
 if(review)e.review=review
 r.history.push(e)
 Object.assign(r,{status,version:r.required,proof,checked:at})
}

// A handed-off file or an accepted send is not a delivery receipt. Only
// register an existing direct exchange and the supervisor's distinct verdict.
function advance(r,state,op){
 const {kind,version}=op
 if(kind==='roster'){
  check(!state.registered&&keys(op,'kind'))
  state.registered=true
  return []
 }
 check(state.registered&&valid(version)&&version===r.required&&version!=='待核'&&!ready(r))
 if(kind==='brief'){
  check(keys(op,'kind version handoff bodySha256')&&message(op.handoff)&&textHash(op.bodySha256))
  check(!state.brief&&r.status!=='停用')
  const waiting=['待处理','已送达待复述'].includes(r.status)
  if(waiting)check(r.version===version&&r.history.at(-1)?.scope===scope(r)&&r.proof===op.handoff&&r.history.at(-1).proof===r.proof)
  state.brief=op
  return waiting?[]:[op.handoff]
 }
 const {delivery:d,reply:p,approval:v}=op
 check(kind==='evidence'&&state.brief&&keys(op,'kind version delivery reply approval'))
 check(keys(d,'id from_handle to_handle bodySha256 at status')&&d.status==='delivered'&&d.id===state.brief.handoff&&
  d.bodySha256===state.brief.bodySha256&&d.from_handle==='orca_session_id:'+r.managerId&&d.to_handle===r.address&&stamp(d.at))
 check(keys(p,'id from_handle to_handle replyTo at')&&p.replyTo===d.id&&message(p.id)&&
  p.from_handle===r.address&&p.to_handle===d.from_handle&&stamp(p.at)&&p.at>=d.at)
 check(keys(v,'id actor target delivery reply verdict at')&&message(v.id)&&v.actor===d.from_handle&&
  v.target===r.address&&v.delivery===d.id&&v.reply===p.id&&['通过','未通过'].includes(v.verdict)&&stamp(v.at)&&v.at>=p.at)
 check(new Set([d.id,p.id,v.id]).size===3)
 if(r.status==='已送达待复述')check(r.history.at(-1)?.proof===d.id&&Date.parse(r.history.at(-1).at)===Date.parse(d.at))
 else append(r,'已送达待复述',d.id,d.at)
 append(r,v.verdict==='通过'?'已通过':'待补训',v.id,v.at,{delivery:d.id,reply:p.id,approval:v.id,verdict:v.verdict})
 state.brief=null
 return [p.id,v.id]
}

export function ledger(s,manager,master,target,rows){
 const a=s.principal,base=target.row,row=structuredClone(base)
 const source=digest([s.binding,manager,master.pin,master.link,master.row.key,master.row.generation,
  target.pin,target.link,scope(base),base.path,base.instanceId??base.instance,base.duty])
 const origin=digest([base.status,base.version,base.proof,base.history])
 const dir=under(s.dispatch,'register/'+a.provider)
 const names=fs.lstatSync(dir,{throwIfNoEntry:false})?fs.readdirSync(dir).filter(n=>!n.endsWith('.part')).sort():[]
 const file=i=>under(dir,String(i+1).padStart(8,'0')+'.json')
 const used=new Set(rows.flatMap(r=>(r.history??[]).flatMap(ids)))
 const state={registered:false,brief:null}
 let head=digest([1,a.provider])
 const relevant=[]
 function record(entry){
  const {before,authority,original,role,operation,refs,hash}=entry
  check(before===head&&hash===digest([before,authority,original,role,operation,refs])&&Array.isArray(refs))
  if(role===row.project){
   check(authority===source&&original===origin)
   // A new requirement cannot certify an older receipt or discard an
   // outstanding handoff. Check each completed cycle at its own version.
   if(operation.kind!=='roster'){
    check(!state.brief||state.brief.version===operation.version)
    row.required=operation.version
   }
   check(digest(advance(row,state,operation))===digest(refs))
   check(!inspectTrail(row,rows.filter(x=>x!==base)))
   relevant.push(digest(operation))
  }
  for(const id of refs){check(message(id)&&!used.has(id));used.add(id)}
  head=hash
 }
 for(const [i,name] of names.entries()){
  check(name===path.basename(file(i)))
  record(read(file(i)))
 }
 row.required=base.required
 function plan(operation){
  if(operation.kind==='roster'&&state.registered)return null
  check(operation.kind==='roster'||operation.version===base.required)
  if(relevant.at(-1)===digest(operation))return null
  check(operation.kind!=='brief'||!row.history.some(e=>e.scope===scope(row)&&e.version===operation.version&&e.version!==row.version))
  const refs=advance(structuredClone(row),structuredClone(state),operation)
  const hash=digest([head,source,origin,row.project,operation,refs])
  const entry={before:head,authority:source,original:origin,role:row.project,operation,refs,hash}
  record(entry)
  return entry
 }
 return {row,registered:state.registered,pending:!!state.brief,head,file:file(names.length),plan}
}

function input(s,o,action,r){
 if(action==='roster')return {kind:action}
 if(action==='training')return null
 const f=o.file
 ensure(f&&path.isAbsolute(f)&&path.normalize(f)===f&&insideRoot(s.workspace,f)&&
  (action==='brief'?/\.(txt|md)$/i:/\.json$/i).test(f),'仅接受当前综合项目内的原件绝对路径')
 let bytes,text
 try{bytes=load(f,131072);text=decode(bytes)}catch{throw Error('原件不可用，请核实独立文件和 UTF-8 编码')}
 if(action==='brief'){
  ensure(text.trim()&&!text.includes('\0')&&message(o.handoff),'需要原交代消息号及非空 UTF-8 正文')
  return {kind:action,version:r.required,handoff:o.handoff,bodySha256:sha(bytes)}
 }
 let e
 try{e=JSON.parse(text)}catch{throw Error('回执原件格式待核')}
 check(keys(e,'platform role generation instanceId version delivery reply approval')&&
  e.platform===r.platform&&e.role===r.project&&e.version===r.required&&e.generation===r.generation&&e.instanceId===(r.instanceId??r.instance))
 return {kind:action,version:e.version,delivery:e.delivery,reply:e.reply,approval:e.approval}
}

export function maintain(s,o,action,inspect){
 function prepare(){
  const {view,book,version}=inspect()
  if(!book){
   ensure(!o.apply,'缺本端有效管理和职责依据，不登记')
   return {result:{...view,registryChanged:false,applied:0}}
  }
  const {row,registered,pending,head,file}=book
  const status=pending?'原交代待核回执':row.status??'待核'
  const result={...view,registered,status,applied:0,requirement:row.required??null,registryChanged:false}
  if(!valid(row.required)||row.required==='待核')view.missing.push('缺本端主管核准的当期培训版本')
  if(!['roster','training'].includes(action)&&(!registered||!valid(row.required)||row.required==='待核')){
   ensure(!o.apply,'请先登记已有直属主岗')
   if(!registered)result.missing.push('请由本端直属先用 platform roster 登记已有主岗')
   return {result}
  }
  const op=input(s,o,action,row)
  const entry=op&&book.plan(op)
  const token=digest([version,head,action,op,entry])
  return {result:{...result,token,wouldWrite:!!entry,...(op?.bodySha256?{bodySha256:op.bodySha256}:{})},
   op,entry,file}
 }
 const p=prepare()
 if(!o.apply)return p.result
 ensure(p.result.token&&p.result.token===o.expect,'请重新预演，身份、名册或材料已变化')
 if(!p.entry)return p.result
 const guard=made=>{
  if(!made.length)check(prepare().result.token===o.expect)
  else{
   const after=inspect()
   check(after.book?.head===p.entry.hash&&after.book.registered&&
    digest(input(s,o,action,after.book.row))===digest(p.op))
  }
 }
 let result
 publish([[p.file,Buffer.from(JSON.stringify(p.entry)+'\n')]],guard,undefined,[],undefined,()=>{
  const {view,book}=inspect()
  check(book?.head===p.entry.hash)
  result={...view,registryChanged:false,status:book.pending?'原交代待核回执':book.row.status??'待核',applied:1}
 },{sharedParents:true})
 return result
}
