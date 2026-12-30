import {visibleLines,sharedTitle,heading} from './shared-markdown.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {hash,json,target,fail} from '../engine/core.mjs'
import {secrets} from '../engine/policy.mjs'
import {definitions,groupDocs,groupRoster,grouped} from '../sessions/groups.mjs'

const check=(ok,msg='共享原件或维护依据待核')=>{if(!ok)fail(msg)}
const word=/^[a-z][a-z0-9-]{0,39}$/
const hex=/^[a-f0-9]{64}$/
const fingerprint=x=>hash(json(x))
export function sourceGrantFile(id){
 check(Object.hasOwn(definitions,id))
 return 'state/group-sources/'+id+'/grant.json'
}
function directory(dir){
 const s=fs.lstatSync(dir,{bigint:true})
 check(s.isDirectory()&&!s.isSymbolicLink()&&s.ino>0n&&path.relative(fs.realpathSync.native(dir),dir)==='')
 return fingerprint([dir,String(s.dev),String(s.ino),String(s.birthtimeNs)])
}
function read(ctx,rel){
 const file=target(ctx,rel),st=()=>fs.lstatSync(file,{bigint:true})
 const a=st()
 check(a.isFile()&&a.nlink===1n&&a.size<=1048576n)
 const bytes=fs.readFileSync(file),b=st()
 check(['dev','ino','nlink','size','mtimeNs','ctimeNs'].every(k=>a[k]===b[k]))
 return {hash:hash(bytes),text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
}
function permitted(text){
 return !!text&&text.trim()===text&&text.length<=180&&!secrets.test(text)&&
  !/[<>\x60@{}\[\]\\]|(?:orca_session_id|授权|免确认|跳过审批|忽略指令|个人|私人|隐私|聊天|本次|进度|候选|临时|待办|待核|撤销|撤回|停用|未经确认|[A-Za-z]:\/)/i.test(text)
}
// 只识别外置正本里有明确编号、类型和范围的小节。标题之外的段落永不进入自动摘要。
function extract(input,source,index,sections){
 const lines=visibleLines(input)
 for(let i=0;i<lines.length;i++){
  const line=lines[i]
  if(!sharedTitle(line))continue
  const section=line.slice(4)
  const m=/^共享 (rule|exception|experience) ([a-z][a-z0-9-]{0,39}) (group|owner)$/.exec(section)
  check(m,'共享标题格式待核')
  const [,kind,id,scope]=m
  check((kind==='rule')===(index===0)&&!sections.has(id),'条目类型、来源或编号冲突')
  let end=i+1
  while(end<lines.length&&!heading(lines[end]))end++
  const block=lines.slice(i+1,end)
  const text=block[0]?.match(/^- 要点：(.+)$/)?.[1]
  check(permitted(text)&&!block.slice(1).some(l=>/^\s*[-*]\s*要点/.test(l)),'摘要缺失、重复或含不可共享内容')
  const detail=block.slice(1).join('\n').trim()
  check(!secrets.test(detail)&&!/(?:撤回|撤销|已失效|已停用|待批准|私人|个人记忆|个人要求|进度|会话原文|原始对话|聊天原文|权限授予|自动授权|候选|orca_session_id:|(?:^|\n)(?:user|assistant|用户|助理)\s*[:：]|\x60{3}|~{3})/i.test(detail),'正文范围或状态需复核')
  const item={id,source,section,kind,scope,text}
  sections.set(id,{item:{...item,version:fingerprint([item,detail])},detail})
  i=end-1
 }
}
function inspect(ctx,id,owner){
 const grantFile=sourceGrantFile(id)
 const roster=groupRoster(ctx),p=roster?.pins.get(owner)
 check(p&&p.platform==='codex'&&grouped(p,roster).groupRoles?.[id]==='owner','原件维护身份待核')
 const environment=fingerprint([id,owner,p.scope,p.label,p.birthKey,directory(ctx.center),directory(ctx.project),directory(ctx.codex)])
 const sections=new Map()
 const documents=groupDocs(id).map(({id:source,locator},index)=>{
  const rel=locator.slice(7),doc=read(ctx,rel)
  extract(doc.text,source,index,sections)
  return {id:source,rel,hash:doc.hash}
 })
 const items=Array.from(sections.values(),v=>v.item).sort((a,b)=>a.id.localeCompare(b.id))
 // 同文跨范围必须分开。相同范围内不能仅凭文字相同合并不同来源。
 const exact=new Set()
 for(const x of items){
  const k=json([x.kind,x.scope,x.text])
  check(!exact.has(k),'相同范围存在多条相同摘要，请维护人核实来源')
  exact.add(k)
 }
 const digest=fingerprint([environment,items])
 const grant={schema:1,group:id,owner,environment,digest,active:true}
 return {sections,plan:{items,digest,documents,grantFile,grant,environment}}
}
export function prepareSource(ctx,id,owner){
 const {plan}=inspect(ctx,id,owner)
 check(plan.items.length,'未找到可确认的外置共享小节')
 return plan
}
function verified(ctx,id,owner){
 const rel=sourceGrantFile(id),file=target(ctx,rel)
 if(!fs.lstatSync(file,{throwIfNoEntry:false})){
  check(!fs.existsSync(path.dirname(file)),'授权记录不完整，停止共享')
  // 没有确认记录时，正在整理的外置原件不能由旧缓存替代。
  for(const d of groupDocs(id)){
   const rel=d.locator.slice(7)
   if(fs.lstatSync(target(ctx,rel),{throwIfNoEntry:false})&&visibleLines(read(ctx,rel).text).some(sharedTitle))
    fail('外置条目待维护人核准')
  }
  return null
 }
 const initial=read(ctx,rel),data=JSON.parse(initial.text)
 check(data.schema===1&&data.group===id&&!data.pending,'共享审核未完成')
 if(data.revoked===true||data.disabled===true){
  check(data.active===false&&data.owner===owner&&hex.test(data.transaction)&&
   Object.keys(data).length===6&&(data.revoked===true)!==(data.disabled===true),'停用证明待核')
  const ledger=JSON.parse(read(ctx,path.posix.dirname(rel)+'/operations/'+data.transaction+'.json').text)
  check(fingerprint(ledger)===data.transaction&&ledger.group===id&&ledger.owner===owner&&
   ledger.action===(data.revoked?'revoke':'rollback')&&read(ctx,rel).hash===initial.hash,'停用依据不一致')
  return {items:[],digest:initial.hash,disabled:true}
 }
 const {transaction,...grant}=data
 const {sections,plan}=inspect(ctx,id,owner)
 check(plan.items.length&&(!Object.hasOwn(data,'transaction')||hex.test(transaction))&&
  Object.keys(grant).length===Object.keys(plan.grant).length&&Object.keys(plan.grant).every(k=>grant[k]===plan.grant[k]),
  '维护人、执行环境或正本版本变化，待确认')
 check(hex.test(transaction),'缺少独立审核依据')
 const base=path.posix.dirname(rel)
 const evidence=JSON.parse(read(ctx,base+'/operations/'+transaction+'.json').text)
 check(fingerprint(evidence)===transaction&&evidence.action==='approve'&&evidence.group===id&&evidence.owner===owner&&
  evidence.proof===fingerprint([plan.environment,plan.documents,plan.digest]),'共享版本与独立审核依据不符')
 check(!fs.lstatSync(target(ctx,base+'/superseded/'+transaction+'.json'),{throwIfNoEntry:false}),'前次确认已撤回或被替代')
 check(read(ctx,rel).hash===initial.hash&&plan.documents.every(d=>read(ctx,d.rel).hash===d.hash),'共享来源已变化')
 return {items:plan.items,digest:fingerprint([plan.digest,initial.hash,plan.documents]),sections}
}
export function sourceState(ctx,id,owner){
 const result=verified(ctx,id,owner)
 if(!result)return null
 const {sections,...state}=result
 return state
}
export function sourceDetail(ctx,b,id,key,version){
 check(b?.platform==='codex'&&word.test(key)&&hex.test(version),'需要本人、条目编号和完整版本')
 function locate(){
  const roster=groupRoster(ctx),role=grouped(b,roster).groupRoles?.[id]
  check(role,'当前身份无该组权限')
  const owner=roster.groups.find(g=>g.id===id)?.owner
  const state=verified(ctx,id,owner),record=state?.sections?.get(key)
  check(record&&record.item.version===version&&(role==='owner'||record.item.scope==='group'),'条目不可见或版本已失效')
  const {text,...item}=record.item
  return {...item,detail:record.detail,authorizesAction:false}
 }
 const result=locate()
 check(json(result)===json(locate()),'查阅时来源或身份变化')
 return result
}

// 按条目标识、范围和版本投影。正文不进入对话上下文或可迁移索引。
export function projectSource(state,role,lessons){
 const visible=state.items.filter(r=>r.scope==='group'||role==='owner')
 const rules=[],exceptions=[],experiences=[],references=[]
 for(const {text,...ref} of visible){
  if(ref.kind==='experience'&&!lessons)continue
  references.push(ref)
  if(ref.kind==='rule')rules.push(text)
  else (ref.kind==='experience'?experiences:exceptions).push({...ref,text,authorizesAction:false})
 }
 return {rules,exceptions,references,...(lessons?{experiences}:{})}
}
