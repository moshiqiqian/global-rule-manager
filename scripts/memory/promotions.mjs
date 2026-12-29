import fs from 'node:fs'
import {withdraw} from '../briefing/night-area.mjs'
import {claim,sha} from '../engine/claim.mjs'
import {createPublicKey,verify} from 'node:crypto'
import {set,hash,json,target,fail,withLock} from '../engine/core.mjs'
import {describeFact} from '../engine/experience.mjs'
import {definitions} from '../sessions/groups.mjs'

const groups=['coordination','development','testing']
const check=(ok,msg)=>{if(!ok)fail(msg)}
const audit='state/rule-decisions/'
const fileOf=item=>'外置记忆/'+definitions[item.group].name+'/逐项确认/'+item.version+'.md'
const body=item=>'# 逐项确认的组内规则\n\n'+item.text+'\n\n适用范围 '+item.scope+'。不授予操作权限。\n'
const allowed=f=>/^(?:lesson|flow) /.test(f)||f==='project modules'
// 只处理已由经验管道核实、无冲突的有限词表。来源索引不携带对话名或正文。
export function proposals(page){
 if(!page||!groups.includes(page.group)||!page.owner)return []
 return (page.rows||[]).flatMap(({fact,status,sources})=>{
  const text=describeFact(fact)
  if(!text||!allowed(fact)||!['approved','verified'].includes(status)||!sources?.length)return []
  const item={group:page.group,scope:'Codex / '+definitions[page.group].name+' / 当前已核实名册',
   text,sources,basis:status==='approved'?'指定记忆文件中的已核实事实':'反馈核验有效且无待处理分歧',
   sourceVersion:page.digest,authorizesAction:false}
  return [{...item,version:hash(json(item))}]
 })
}
function plain(ctx,rel){
 const f=target(ctx,rel),s=fs.lstatSync(f,{throwIfNoEntry:false})
 if(!s)return null
 check(s.isFile()&&s.nlink===1&&s.size<=1048576,'审批资料异常')
 return fs.readFileSync(f,'utf8')
}
function authenticated(ctx,event){
 const pem=plain(ctx,'global/rule-confirmation.pub')
 check(pem&&event&&typeof event.signature==='string','缺少用户验签依据')
 const key=createPublicKey(pem)
 const {signature,...data}=event
 check(key.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(JSON.stringify(data)),key,Buffer.from(signature,'base64')),'用户逐项签名不符')
 const {item,decision,until}=data
 check(Object.keys(data).join(',')==='item,decision,until'&&['approve','reject','revoke'].includes(decision)&&
  typeof until==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(until)&&Number.isFinite(Date.parse(until))&&
  groups.includes(item.group)&&/^[a-f0-9]{64}$/.test(item.version),'无效决定')
 return data
}
function history(ctx,version){
 const raw=plain(ctx,audit+version+'.json')
 if(raw===null)return []
 const events=JSON.parse(raw.replace(/^\uFEFF/,''))
 check(Array.isArray(events)&&events.length>=1&&events.length<=2,'逐项决定记录待核')
 return events
}
// 只有已核实的不生效状态才返回 false。读取、验签或正文比对失败由调用者报告待核。
function active(ctx,item,events){
 if(!events.length){
  check(!fs.lstatSync(target(ctx,fileOf(item)),{throwIfNoEntry:false}),'逐项确认原件缺少决定依据')
  return false
 }
 const {item:approved,decision,until}=authenticated(ctx,events[0])
 check(json(item)===json(approved)&&decision!=='revoke','逐项决定范围或版本待核')
 if(events.length===2){
  const last=authenticated(ctx,events[1])
  check(decision==='approve'&&last.decision==='revoke'&&json(item)===json(last.item),'撤销依据待核')
  return false
 }
 if(decision==='reject'||Date.parse(until)<=Date.now())return false
 check(plain(ctx,fileOf(item))===body(item),'逐项确认原件缺失或内容待核')
 return true
}
export class DecisionUnavailable extends Error{}
export function effective(ctx,page){
 try{return proposals(page).filter(item=>active(ctx,item,history(ctx,item.version)))}
 catch{throw new DecisionUnavailable('逐项确认依据待核')}
}
export function decide(ctx,owner,group,load,event){
 check(groups.includes(group)&&owner?.platform==='codex'&&owner.scope==='general','仅限对应业务组维护人')
 return withLock(ctx,'maintenance',()=>{
  const {page,valid}=load()
  check(page?.owner===owner.key&&page.group===group,'组维护身份不符')
  const list=valid?proposals(page):[]
  if(!event)return list.map(item=>{
   const events=history(ctx,item.version)
   return {item,stage:active(ctx,item,events)?'正式':events.length?'已决定或已失效':'候选',experience:'仅供参考'}
  })
  const {item,decision,until}=authenticated(ctx,event)
  check(item.group===group&&Date.parse(until)>Date.now(),'范围或时效不符')
  const rel=audit+item.version+'.json',events=history(ctx,item.version)
  const prior=events.at(-1)
  const repeat=prior&&json(prior)===json(event)
  if(decision==='revoke'){
   const initial=authenticated(ctx,events[0])
   check(initial.decision==='approve'&&json(initial.item)===json(item)&&(events.length===1||repeat),'撤销对象不符')
  }else{
   check(list.some(x=>json(x)===json(item))&&(!events.length||repeat),'需重新逐项核验当前版本')
  }
  const file=fileOf(item)
  let before=decision==='approve'?plain(ctx,file):null
  if(decision==='approve'&&before!==null&&!repeat)fail('同名原件已存在，拒绝接管')
  if(!repeat)set(ctx,rel,[...events,event])
  if(decision==='revoke'){
   // 已验签的撤销先落审计并停发。原件不可读时保留现场，重复同一撤销可续清理。
   withdraw(ctx,definitions[group].name,item.version)
   before=plain(ctx,file)
  }
  if(decision==='approve'){
   if(before===null&&!repeat)check(set(ctx,file,body(item),true),'原件有变化')
   check(active(ctx,item,history(ctx,item.version)),'原件不一致，保留现场')
  }else if(decision==='revoke'&&before!==null){
   check(before===body(item)&&plain(ctx,file)===before,'已停止分发，保留人工改动')
   claim(target(ctx,file),sha(before),null)
  }
  return {decision,version:item.version,repeat:!!repeat,authorizesAction:false}
 })
}
