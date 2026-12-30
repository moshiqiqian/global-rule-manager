import {withWitnessHandles} from './witness-handles.mjs'
import {pinWitnesses} from './continuity.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {check} from './snapshot.mjs'
export const paths=base=>{
 const dir=path.join(base,'management'),json=path.join(dir,'从对话派单表.json')
 return {dir,json,lock:json+'.lock',journal:json+'.pending',files:[path.join(dir,'从对话派单表.md'),path.join(dir,'派单入口.md'),path.join(dir,'主从对话.md'),json]}
}
const marker='<!-- dispatch-v2 -->'
export function section(rows,allowed){
 return [marker,'## 当前直属关系','',...rows.filter(r=>r.active).map(r=>'- '+r.manager+' → '+r.project+'/'+r.name+' '+(allowed(r)?r.address:'待核，暂不可派')),'',marker].join('\n')
}
const inactive=(s,part='')=>{
 const allowed=new Set(part.match(/orca_session_id:[\w-]+/g)||[])
 return s.replace(/orca_session_id:[\w-]+/gi,x=>allowed.has(x)?x:'【地址停用，待核】')
}
export function merge(text,part){
 const pieces=text.split(marker)
 check([1,3].includes(pieces.length),'派单区块不完整')
 if(pieces.length===3)return inactive(pieces[0],part)+part+inactive(pieces[2],part)
 return inactive(text)+'\n\n'+part+'\n'
}
export function refreshIndex(old,summary,part){
 const end='<!-- teams-end -->'
 const split=old.split(marker)
 check([1,3].includes(split.length),'索引派单区块异常')
 const previous=split[0]
 const footer='个人记忆、原始会话、报价维护权及操作授权不会随分组转移。'
 check(previous.split(end).length<=2,'主从页边界不明确')
 const before=previous.split(end)[0]
 const after=previous.includes(end)?previous.slice(before.length+end.length):''
 // 只消去已知模板行。旧版关系可能在结束标记两侧，普通批注不属于模板。
 const stripRelations=s=>s.replace(/^## 开发与质检直属关系\r?\n|^- 综合\/(开发|质检) → \1\/[^\r\n]+\r?(?:\n|$)/gm,'')
 const generated=new Set(summary.split('\n').filter(s=>!s.startsWith('- ')||!s.includes(' → ')))
 const notes=stripRelations(before).split(/\r?\n/).filter(line=>line&&
  !generated.has(line)&&line!=='- '+footer&&
  !/^\| [^|]+ \| [^|]+ \| [^|]+ \| .* \| \[\d+ 条\]\(\.\.\/[^)]+\) \| \[\d+ 条\]\(\.\.\/[^)]+\) \|$/.test(line))
 const suffix=notes.length?'\n'+notes.join('\n')+'\n':''
 const prior=split.length===3?marker+split[1]+marker+split[2]:''
 const head=summary+end+suffix+stripRelations(after)
 if(part===null)return inactive(head+split.slice(2).join(''))
 return merge(head+prior,part)
}
export function renderTable(text,body,previous){
 const block=marker+'\n'+body+marker
 if(text?.includes(marker))return merge(text,block)
 if(!text)return block+'\n'
 if(previous&&text.startsWith(previous))return block+'\n'+inactive(text.slice(previous.length))
 return block+'\n'+inactive(text)
}
export function validView(text,part){
 const pieces=text.split(marker)
 return pieces.length===3&&marker+pieces[1]+marker===part&&
  [pieces[0],pieces[2]].every(x=>inactive(x,part)===x)
}
export function validTable(text,body){
 return text===body||validView(text,marker+'\n'+body+marker)
}
const read=f=>fs.existsSync(f)?fs.readFileSync(f,'utf8'):null
function rollback(p,attempted){
 const journal=read(p.journal)
 const {before,after}=JSON.parse(journal)
 check(Array.isArray(before)&&Array.isArray(after)&&before.length===4&&after.length===4,'旧事务需人工核对')
 const conflicts=[]
 p.files.forEach((f,i)=>{
  const value=read(f)
  if(value===before[i])return
  if(value!==after[i]||attempted&&!(attempted.has(i))) {conflicts.push(i);return}
  if(before[i]===null)fs.rmSync(f,{force:true})
  else fs.writeFileSync(f,before[i],{mode:0o600})
 })
 check(!conflicts.length,'派单事务有外部修改，保留现场待核 '+conflicts.join(','))
 check(p.files.every((f,i)=>read(f)===before[i])&&read(p.journal)===journal,'回退后核验失败，保留日志')
 fs.unlinkSync(p.journal)
}
export function recoverTransaction(base){
 const p=paths(base)
 fs.writeFileSync(p.lock,String(process.pid),{flag:'wx'})
 try{
  check(!fs.existsSync(p.json+'.witness.lock'),'成员见证写入中')
  if(fs.existsSync(p.journal))rollback(p)
 }
 finally{fs.unlinkSync(p.lock)}
}
export function transaction(base,fn,guard=pinWitnesses(base),recheck){
 guard()
 const p=paths(base)
 fs.mkdirSync(p.dir,{recursive:true})
 fs.writeFileSync(p.lock,String(process.pid),{flag:'wx'})
 const staged=[]
 try{
  check(!fs.existsSync(p.json+'.witness.lock'),'成员见证写入中')
  if(fs.existsSync(p.journal))rollback(p)
  guard()
  const before=p.files.map(read)
  const {data,result}=fn(before)
  guard()
  p.files.forEach((f,i)=>{
   const tmp=f+'.tmp'
   fs.writeFileSync(tmp,data[i],{flag:'wx',mode:0o600})
   staged.push(tmp)
   guard()
  })
  check(p.files.every((f,i)=>read(f)===before[i]),'派单文件被并发修改')
  guard()
  const attempted=new Set()
  const journal=JSON.stringify({before,after:data})
  fs.writeFileSync(p.journal,journal,{flag:'wx',mode:0o600})
  try{
   withWitnessHandles(guard.files,()=>{
    recheck?.()
    p.files.forEach((f,i)=>{
     check(read(f)===before[i],'派单文件被并发修改')
     guard()
     attempted.add(i)
     fs.renameSync(staged[i],f)
     guard()
    })
   })
   recheck?.()
   check(p.files.every((f,i)=>read(f)===data[i]),'派单写入核验失败')
   guard()
   check(read(p.journal)===journal,'事务依据已变化')
   fs.unlinkSync(p.journal)
   guard()
  }catch(e){
   // 持有本次锁时才可恢复本次日志；外部改动不能被当作本次写入。
   if(!fs.existsSync(p.journal))fs.writeFileSync(p.journal,journal,{flag:'wx',mode:0o600})
   check(read(p.journal)===journal,'事务依据已变化，保留现场')
   rollback(p,attempted)
   throw e
  }
  return result
 }finally{
  for(const tmp of staged)fs.rmSync(tmp,{force:true})
  fs.unlinkSync(p.lock)
 }
}
