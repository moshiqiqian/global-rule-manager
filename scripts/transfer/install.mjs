import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {skill} from '../engine/core.mjs'
import {checked,ordinary,sha,configured,settings,same,insideRoot,hierarchyOf,recheckAnchor} from '../engine/roots.mjs'
import {home,desktop,center,check} from './snapshot.mjs'
import {stamp,identity,signature,inventory,compatibility} from './install-check.mjs'

const args=process.argv.slice(2)
const roots=configured(home)
const release=args[0]==='--rollback'?inventory(skill,true):null
const hierarchy=roots&&hierarchyOf(roots)
const target=checked(path.join(roots?.skill??path.join(desktop,'工作积累/skill'),'global-rule-manager'))
const link=path.join(checked(path.join(home,'.codex/skills')),'global-rule-manager')
const archive=h=>checked(target+'.retained-'+h)
const pending=checked(target+'.install.json')
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const valid=d=>typeof d==='string'&&/^[a-f0-9]{64}$/.test(d)
const read=root=>stamp(root)?inventory(root):null
const actual=root=>signature(read(root))
const matches=(root,sig)=>equal(actual(root),sig)
const launcher=path.join(link,'scripts/keeper.mjs')
function guard(){
 check(equal(configured(home),roots),'环境变化，停止处理')
 recheckAnchor(roots,hierarchy)
}
function entry(){
 const s=stamp(link)
 if(!s)return null
 check(s.isSymbolicLink()&&same(fs.readlinkSync(link),target),'已有入口指向其他位置')
 if(stamp(target))check(same(fs.realpathSync.native(link),target),'入口联接与实际正本不符')
 return identity(link)
}
function inspect(current,incoming){
 try{return compatibility(center,current,incoming,release)}
 catch(e){return {registration:{state:'blocked'},issues:[e.code?'核对适配失败 '+e.code:e.name==='SyntaxError'?'本机登记或清单格式异常':e.message]}}
}
function checkProgram(previous,next,proof){
 const result=inspect(previous,next)
 check(!result.issues.length,result.issues.join('，'))
 check(result.registration.proof===proof,'来源、登记或加载依据变化')
}
function openIntent(){
 const b=ordinary(pending),op=JSON.parse(b)
 check(op.schema===1&&typeof op.uuid==='string'&&/^[a-f0-9-]{36}$/.test(op.uuid)&&
  Number.isSafeInteger(op.pid)&&op.pid>0&&[op.previous,op.incoming].every(x=>x===null||valid(x?.hash)&&valid(x?.id))&&
  op.incoming&&typeof op.rollback==='boolean'&&valid(op.registration)&&
  op.environment===sha(JSON.stringify([target,center,roots,hierarchy])),'安装记录不完整或环境变化，保全待核')
 const id=identity(pending)
 const owner=()=>check(identity(pending)===id&&ordinary(pending).equals(b),'中断依据已有外改')
 return {op,digest:sha(b),owner}
}
const staged=op=>op.rollback?archive(op.incoming.hash):checked(target+'.install-'+op.uuid)
function move(from,to,expected,intent){
 intent.owner()
 check(matches(from,expected)&&!stamp(to),'替换来源或目的已有外改')
 fs.renameSync(from,to)
 check(matches(to,expected)&&!stamp(from),'替换后版本或目录身份不符')
}
function finish(intent){
 intent.owner()
 fs.unlinkSync(pending)
}
// 即使 rename 抛错，也按目录身份与整棵摘要核实哪些步骤已落盘。外改不能视作本次写入。
function recover(intent){
 const {op}=intent,stage=staged(op)
 guard()
 intent.owner()
 const was=op.previous,old=was&&archive(was.hash)
 const current=actual(target)
 const linked=entry()
 if(!was&&linked&&equal(current,op.incoming)){
  checkProgram(null,{root:target,version:read(target)},op.registration)
  check(!stamp(stage)&&fs.existsSync(launcher),'首次安装状态不完整')
  finish(intent)
  return '已核实首次安装生效'
 }
 check(linked===op.entry,'入口已改变，保留现场')
 if(was&&!equal(current,was))check(matches(old,was),'原版备份变化，保留现场')
 if(equal(current,op.incoming))move(target,stage,op.incoming,intent)
 else check(equal(current,was)||!current,'生效目录外改，保留原件与备份')
 if(was&&!stamp(target))move(old,target,was,intent)
 check(matches(target,was)&&entry()===op.entry&&(!old||!stamp(old)),'旧程序或关联入口尚未复原')
 if(was){
  const restored={root:target,version:read(target)}
  checkProgram(restored,restored,op.registration)
 }
 guard()
 finish(intent)
 return was?'已核实原程序恢复':'已核实目标未安装'
}
function resume(){
 const intent=openIntent()
 check(args.length===2&&args[1]===intent.digest,'须先预演并逐项核对中断摘要')
 let exited=false
 try{process.kill(intent.op.pid,0)}catch(e){exited=e.code==='ESRCH'}
 check(exited,'原安装进程未确认退出')
 console.log(JSON.stringify({status:recover(intent),effective:actual(target)?.hash??null}))
}
function run(){
 const rollback=args[0]==='--rollback',preview=args[0]==='--preview'
 if(rollback)check(valid(args[1]),'回退摘要无效')
 const previous=read(target),initial=entry()
 const source=rollback?archive(args[1]):skill
 const incoming=inventory(source,!rollback)
 if(rollback)check(incoming.hash===args[1],'回退副本变化')
 if(rollback&&settings(home)?.reconciled)check(incoming.list.some(([file])=>file===path.join('scripts','engine','layout-proof.mjs')),'接续映射在用，不得回退至无法核验该映射的程序')
 const current=previous&&{root:target,version:previous}
 const {registration,issues}=inspect(current,{root:source,version:incoming})
 const intent=stamp(pending)?openIntent():null
 if(intent)issues.push('有未核实的安装记录，请保留现场并审查实际版本与备份')
 if(initial&&!previous)issues.push('原联接缺少程序，不能按空白用户安装')
 const old=previous&&archive(previous.hash)
 if(old&&previous.hash!==incoming.hash&&stamp(old))issues.push('原版备份已存在，停止覆盖')
 if(preview){
  guard()
  const a=new Map(previous?.list),b=new Map(incoming.list)
  const differences=[...new Set([...a.keys(),...b.keys()])].filter(n=>a.get(n)!==b.get(n)).map(name=>({
   name,previous:a.get(name),incoming:b.get(name),effect:!b.has(name)?'仅留回退，不生效':a.has(name)?'程序会变化，须复核定制':'新程序'
  }))
  const interrupted=intent&&{digest:intent.digest,expectedPrevious:intent.op.previous?.hash??null,
   expectedIncoming:intent.op.incoming.hash,effective:previous?.hash??null,
   backup:intent.op.previous&&actual(archive(intent.op.previous.hash))?.hash,staged:actual(staged(intent.op))?.hash}
  console.log(JSON.stringify({target,previous:previous?.hash,incoming:incoming.hash,differences,registration,
   pending:interrupted,allowed:!issues.length,issues,entry:initial?previous?'原联接已核':'原联接中断':'尚无联接',
   requires:['核对外部绝对路径、未声明的动态调用和运行中进程','确认同一环境与全部写入方停写','安装后新进程核实当前规则和任务入口'],
   references:['daily-memory.mjs','briefing/experience-summary.mjs','briefing/collect.mjs'].map(n=>path.join(target,'scripts',n)),
   runtimeVerified:false}))
  return
 }
 check(!issues.length,issues.join('，'))
 check(!args.length||args.length===(rollback?3:2)&&(rollback||args[0]==='--upgrade')&&previous?.hash===args.at(-1),'需要先预演并核准当前程序版本')
 guard()
 if(previous?.hash===incoming.hash){
  check(matches(target,signature(previous))&&entry()===initial,'原件或入口已变')
  if(!initial){
   fs.mkdirSync(path.dirname(link),{recursive:true})
   fs.symlinkSync(target,link,'junction')
  }
  check(entry()&&fs.existsSync(launcher),'入口核验失败')
  return console.log(launcher)
 }
 check(!previous||args.length>0,'旧程序已保留，先 --preview 核对再升级')
 check(!insideRoot(target,source)&&!incoming.list.some(([name])=>insideRoot(path.join(source,name.split(path.sep)[0]),target)),'安装目录重叠')
 const op={schema:1,uuid:randomUUID(),pid:process.pid,rollback,entry:initial,
  previous:signature(previous),registration:registration.proof,environment:sha(JSON.stringify([target,center,roots,hierarchy]))}
 const tmp=target+'.install-'+op.uuid
 if(!rollback){
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.mkdirSync(tmp)
  for(const [file,digest] of incoming.list){
   const dst=checked(path.join(tmp,file)),b=ordinary(path.join(source,file))
   check(sha(b)===digest,'安装来源改变')
   fs.mkdirSync(path.dirname(dst),{recursive:true})
   fs.writeFileSync(dst,b,{flag:'wx'})
  }
 }
 const stage=rollback?source:tmp
 const prepared=inventory(stage)
 op.incoming=signature(prepared)
 check(prepared.hash===incoming.hash,'安装暂存损坏')
 checkProgram(current,{root:stage,version:prepared},op.registration)
 guard()
 check(matches(target,op.previous)&&entry()===initial,'原程序或入口已有外改')
 fs.writeFileSync(pending,JSON.stringify(op),{flag:'wx',mode:0o600,flush:true})
 const tx=openIntent()
 check(equal(tx.op,op),'安装记录已改动')
 try{
  if(old)move(target,old,op.previous,tx)
  const previousCopy=old&&{root:old,version:read(old)}
  check(entry()===initial,'旧联接外改')
  checkProgram(previousCopy,{root:stage,version:prepared},op.registration)
  move(stage,target,op.incoming,tx)
  if(!initial){
   fs.mkdirSync(path.dirname(link),{recursive:true})
   fs.symlinkSync(target,link,'junction')
  }
  const active=entry()
  check(active&&(!initial||active===initial)&&fs.existsSync(launcher),'关联入口变化')
  checkProgram(previousCopy,{root:target,version:read(target)},op.registration)
  guard()
  check(matches(target,op.incoming)&&entry()===active&&(!old||matches(old,op.previous)),'新版、联接或备份已有外改')
  finish(tx)
 }catch(e){
  let status
  try{status=recover(tx)}catch(r){status='实际状态待核，保留现场与安装记录。'+r.message}
  throw Error((e.code||e.message)+'。'+status)
 }
 console.log(launcher)
}
try{
 if(args[0]==='--resume')resume()
 else run()
}catch(e){
 console.error(e.message)
 process.exitCode=1
}
