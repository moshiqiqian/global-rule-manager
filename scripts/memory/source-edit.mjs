import {legacySection,independent,listText,clauseContext,prunePolicy} from './shared-markdown.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {hash,json,target,fail,withLock} from '../engine/core.mjs'
import {claim,sha} from '../engine/claim.mjs'
import {binding,identify} from '../init-session.mjs'
import {hostThread,resolveBinding,requireManager} from '../catalog/access.mjs'
import {definitions,grouped,groupRoster} from '../sessions/groups.mjs'
import {prepareSource,sourceGrantFile,sourceState} from './group-source.mjs'
import {intent} from '../engine/intent.mjs'
import {ordinary} from '../engine/roots.mjs'

const check=(ok,message='请重新核对维护身份与原件')=>{if(!ok)fail(message)}
const hex=/^[a-f0-9]{64}$/
const tag=value=>hash(json(value))
const key=b=>b===null?null:hash(b)
const signature=b=>b===null?null:sha(b)
const read=file=>{
 const stat=()=>fs.lstatSync(file,{throwIfNoEntry:false,bigint:true})
 const a=stat()
 if(!a)return null
 check(a.isFile()&&a.nlink===1n&&a.size<=1048576n&&path.relative(fs.realpathSync.native(file),file)==='','非独立文件，保留原件')
 const b=fs.readFileSync(file),end=stat()
 check(['dev','ino','nlink','mtimeNs','ctimeNs','size'].every(k=>a[k]===end?.[k]),'核对期间原件变化')
 return b
}
const text=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)
function authority(ctx,id){
 const session=hostThread(ctx)
 check(Object.hasOwn(definitions,id)&&session,'需要指定业务组及当前维护人')
 // 先核现有绑定。未建档者不得经预演触发首次登记。
 const old=binding(ctx,identify(ctx,{session}))
 check(old,'当前维护人未绑定')
 const b=resolveBinding(ctx),roster=groupRoster(ctx)
 check(b?.platform==='codex'&&b.key===old.key&&b.folder===old.folder&&
  grouped(b,roster).groupRoles?.[id]==='owner','仅限已核实组维护人')
 if(id==='coordination')requireManager(ctx)
 const group=roster.groups.find(g=>g.id===id)
 return {owner:b.key,scope:b.scope,rules:target(ctx,b.folder+'/RULES.md'),
  stamp:tag([ctx.center,ctx.project,ctx.codex,b.folder,b.scope,roster.pins.get(b.key),group])}
}
const parts=s=>s.match(/[^\n]*\n|[^\n]+$/g)??[]
function review(bytes,items,prune){
 if(bytes===null){check(!prune,'缺少原规则文件，不能清理');return {lines:[],removed:[],after:null}}
 // 仅按原文逐行比较。拒绝近似、同文异范围、注释、围栏和带续行的条目。
 const original=text(bytes),rows=parts(original),lines=[],removed=[]
 let section
 try{section=legacySection(original)}catch{
  return {lines:[{kind:'人工',prune:false,reason:'注释或围栏不明确，保留整份原件'}],removed,after:bytes}
 }
 const byText=new Map(),counts=new Map(),whole=new Set()
 for(const item of items){
  if(!byText.has(item.text))byText.set(item.text,[])
  byText.get(item.text).push(item)
 }
 // 先在未删一行的原文上核全节，保留重复、异范围及所有未匹配项参与判断。
 const matches=section.rows.map(([i,s])=>{
  const body=listText(s),hits=byText.get(body)??[]
  if(hits.some(x=>x.kind==='rule'&&x.scope==='group'))whole.add(i)
  counts.set(body,(counts.get(body)??0)+1)
  return {i,s,body,hits}
 })
 const dual=new Set(matches.filter(({hits})=>hits.length===2&&hits.every(x=>x.kind==='rule')&&
  hits.some(x=>x.scope==='owner')&&hits.some(x=>x.scope==='group')).map(x=>x.i))
 const context=clauseContext(section.lines,whole,dual)
 for(const {i,s,body,hits} of matches){
  const item=hits[0]
  const why=!body?'人工段落':!section.unique?'标题或分隔范围不明':
   !hits.length?'无完全相同的有效全组规则':hits.length!==1?'同文出处或范围不唯一':
   item.kind!=='rule'||item.scope!=='group'?'非全组规则':
   counts.get(body)!==1?'旧文有多条同文':
   !independent(section.lines,i,context)?'第'+context.line+'行'+context.reason+'，保留整节':''
  const take=!!prune&&!why
  lines.push({line:i+1,digest:hash(s),kind:hits.length===1?item.kind:body?'未匹配':'人工',prune:take,
   reason:why||(take?'同组规则逐字一致，拟清理':'同组规则逐字一致，未选择清理')})
  if(take)removed.push([i,rows[i]])
 }
 for(const [i] of removed)rows[i]=''
 return {lines,removed,after:Buffer.from(rows.join(''))}
}
function restore(bytes,audit){
 check(key(bytes)===audit.after,'规则已有外改，请保留原件')
 if(!audit.removed.length&&audit.before===audit.after)return bytes
 const rows=parts(text(bytes))
 for(const [index,line] of audit.removed)rows.splice(index,0,line)
 const result=Buffer.from(rows.join(''))
 check(key(result)===audit.before,'保全依据有变化')
 return result
}
function execute(ctx,o,write){
 const id=o.group,who=authority(ctx,id),owner=who.owner
 const grant=target(ctx,sourceGrantFile(id)),base=path.dirname(grant)
 const local=(dir,t)=>target(ctx,path.relative(ctx.center,path.join(base,dir,t+'.json')))
 const auditFile=t=>local('operations',t)
 const grantBytes=read(grant),current=grantBytes&&JSON.parse(grantBytes)
 const action=o.revoke?'revoke':o.rollback?'rollback':'approve'
 if(current)check(current.schema===1&&current.group===id&&(!current.transaction||hex.test(current.transaction)),'登记范围不符')
 const stored=t=>{
  check(hex.test(t),'需要完整操作编号')
  const raw=read(auditFile(t))
  check(raw,'缺少本次操作依据')
  const a=JSON.parse(raw)
  check(tag(a)===t&&a.group===id&&a.owner===owner&&a.authority===who.stamp,'操作、权限或原件已变化')
  return a
 }
 const source=()=>action==='approve'?prepareSource(ctx,id,owner):null
 const prepared=source()
 const sourceProof=p=>p?tag([p.environment,p.documents,p.digest]):null
 const proof=sourceProof(prepared)
 const interpretation=()=>{
  if(!o.analysis)return null
  check(action==='approve','分析只用于原件维护')
  return intent(JSON.parse(ordinary(o.analysis)),'memory',proof)
 }
 const assessment=interpretation()
 check(!assessment?.uncertain,'例外或范围待核，保留原文，不核准或清退')
 let prior=action==='revoke'?null:read(who.rules)
 if(o.prune)check(prior,'缺少原规则文件，不能清理')
 const retry=current?.transaction&&current.transaction===o.expect
 const recovering=!!current?.pending&&action!=='revoke'
 let audit
 if(retry||recovering){
  audit=stored(current.transaction)
  check(audit.action===action&&audit.rollback===(o.rollback||null)&&audit.prune===!!o.prune&&audit.proof===proof,'操作已失效，重新预演')
  if(o.prune)check(audit.prunePolicy===prunePolicy,'旧清退依据需重新核对，保留现场及回退记录')
  // 已完成的清退只允许按已提交的实值重读。有人另行放回旧文也属于外改。
  if(o.prune&&retry&&!recovering)check(key(prior)===audit.after,'清退后的原文已变化，请先核对')
  if(key(prior)!==audit.before){
   if(o.rollback){
    check(key(prior)===audit.after,'已回退规则出现外改')
    const changes=new Map(stored(o.rollback).removed)
    const rows=parts(text(prior))
    for(const [i,line] of changes){check(rows[i]===line);rows[i]=''}
    prior=Buffer.from(rows.join(''))
    check(key(prior)===audit.before)
   }else prior=restore(prior,audit)
  }
 }else{
  check(action==='revoke'||grantBytes||!fs.lstatSync(base,{throwIfNoEntry:false}),'缺少维护登记，请先核实并停用')
  const original=o.rollback?stored(o.rollback):null
  if(original)check(original.action==='approve'&&current?.transaction===o.rollback&&current.active===true,'仅能回退当前维护操作')
  const result=action==='approve'?review(prior,prepared.items,o.prune):null
  audit={schema:1,group:id,owner,scope:who.scope,environment:prepared?.environment??null,
   authority:who.stamp,action,rollback:o.rollback||null,prune:!!o.prune,
   ...(o.prune?{prunePolicy}:{}),
   ...(assessment?{assessment}:{}),
   proof,previous:key(grantBytes),previousToken:current?.transaction??null,before:key(prior),after:key(original?restore(prior,original):result?.after??null),
   removed:result?.removed??[]}
 }
 check(json(audit.assessment??null)===json(assessment),'维护依据已变，请重新核对')
 const token=tag(audit)
 check(action==='revoke'||!fs.lstatSync(local('superseded',token),{throwIfNoEntry:false}),'原操作已撤回，请核对现状并重新确认')
 const rows=prepared?review(prior,prepared.items,o.prune):null
 if(o.prune)check(json(rows.removed)===json(audit.removed),'清退行号或原文已变化，请重新预演')
 const after=o.rollback?restore(prior,stored(o.rollback)):rows?.after??null
 check(key(after)===audit.after,'原件已改变')
 const grantData=prepared?prepared.grant:{schema:1,group:id,owner,active:false,...(o.revoke?{revoked:true}:{disabled:true})}
 const final=Buffer.from(json({...grantData,transaction:token}))
 const report={group:id,action,token,digest:prepared?.digest??null,sourceProof:proof,assessment,
  items:prepared?.items.map(({text,...x})=>x)??[],lines:rows?.lines??[],pruneCount:audit.removed.length,
  applied:false,changed:false}
 const guard=()=>{
  check(json(interpretation())===json(assessment),'维护计划已变')
  check(authority(ctx,id).stamp===who.stamp&&sourceProof(source())===proof,'原件或维护权限已变，保留现场')
 }
 guard()
 if(o.expect)check(o.expect===token,'预演已失效，请重新核对')
 if(!write)return report
 const same=!current?.pending&&current?.transaction&&Object.entries(grantData).every(([k,v])=>current[k]===v)
 if(same&&(retry||!audit.removed.length)&&stored(current.transaction).proof===proof){
  if(prepared)check(sourceState(ctx,id,owner)?.items?.length)
  return {...report,token:current.transaction,applied:true,changed:false}
 }
 const file=auditFile(token),plan=Buffer.from(json(audit))
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
 if(!read(file))fs.writeFileSync(file,plan,{flag:'wx',mode:0o600,flush:true})
 check(read(file)?.equals(plan),'已有不同审计，停止写入')
 // 旧授权一经替代便独立保留停用证据。移走或回填 grant 不能使旧审批复活。
 guard()
 check(key(read(grant))===key(grantBytes),'维护登记已变化')
 const supersede=new Set(audit.previousToken?[audit.previousToken]:[])
 if(o.revoke){
  for(const n of fs.readdirSync(path.dirname(file)))
   if(/^[a-f0-9]{64}\.json$/.test(n)&&n!==token+'.json')supersede.add(n.slice(0,-5))
 }
 for(const previous of supersede){
  const stop=local('superseded',previous)
  fs.mkdirSync(path.dirname(stop),{recursive:true,mode:0o700})
  if(!read(stop))fs.writeFileSync(stop,json({schema:1,group:id,previous,transaction:token}),{flag:'wx',mode:0o600,flush:true})
  check(read(stop),'旧登记停用依据缺失')
 }
 const pending=Buffer.from(json({schema:1,group:id,owner,pending:true,transaction:token,active:false}))
 const changedRules=audit.before!==audit.after
 let touched=false
 const assertPending=()=>check(read(grant)?.equals(pending),'审核状态已有外改')
 try{
  guard()
  if(!grantBytes?.equals(pending))claim(grant,signature(grantBytes),pending)
  assertPending()
  if(changedRules&&!(current?.pending&&key(read(who.rules))===audit.after)){
   check(key(read(who.rules))===audit.before,'个人规则原文已变化')
   touched=true
   claim(who.rules,signature(prior),after)
  }
  guard()
  assertPending()
  if(after)check(key(read(who.rules))===audit.after,'个人规则已变化')
  claim(grant,sha(pending),final)
  guard()
  check(read(grant)?.equals(final)&&read(file)?.equals(plan),'授权或保全依据未能回读')
  if(prepared)check(sourceState(ctx,id,owner)?.items?.length)
  if(after)check(key(read(who.rules))===audit.after,'提交后个人规则有外改')
  return {...report,applied:true,changed:true}
 }catch(e){
  // 已撤销的条目绝不在失败恢复中复活。仅恢复本次改动且仍一致的行。
  if(action!=='revoke'&&read(grant)?.equals(final))claim(grant,sha(final),pending)
  if(touched&&read(who.rules)?.equals(after))claim(who.rules,sha(after),prior)
  throw e
 }
}
export function editSource(ctx,o){
 check([o.revoke,o.rollback,o.prune].filter(Boolean).length<=1,'请只指定一种维护动作')
 check(!o.rollback||hex.test(o.rollback),'回退需要完整操作编号')
 check(!o.apply||o.expect,'请先预演并确认摘要')
 check(!o.expect||hex.test(o.expect)&&o.apply,'核准参数不完整')
 const p=execute(ctx,o,false)
 if(!o.expect)return p
 const result=withLock(ctx,'maintenance',()=>execute(ctx,o,true))
 check(!result?.busy,'已有维护操作进行中，请保留现场')
 return result
}
