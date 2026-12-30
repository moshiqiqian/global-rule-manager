// 独立管理入口。判根尚未完成，不能先导入会自动读取现行环境的 keeper 和业务模块。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {sessionId} from './engine/host-response.mjs'
import {worktree} from './engine/layout-host.mjs'
import {candidate,requestFor,manager,approval,journal,ledger,number} from './engine/layout-proof.mjs'
import {checked,ordinary,layoutHistory,same,sha,ensure,insideRoot} from './engine/roots.mjs'

const home=os.homedir()
function parse(args){
 const opts={}
 for(let i=0;i<args.length;i++){
  const k=args[i]
  ensure(['--version','--parent','--apply','--expect','--revoke'].includes(k)&&!Object.hasOwn(opts,k),'未知或重复参数')
  opts[k]=['--apply','--revoke'].includes(k)?true:args[++i]
  ensure(opts[k],'参数缺失')
 }
 ensure(!!opts['--apply']===!!opts['--expect'],'应用须提供预演摘要')
 if(opts['--revoke'])ensure(!opts['--parent']&&!opts['--version'],'撤回以在用凭据为准')
 else ensure(opts['--parent']&&/^[1-9]\d*$/.test(opts['--version']),'须明确 --parent 和分裂前 --version')
 return opts
}
function inspect(opts,own=false,staging=null){
 const {n,head}=ledger(home,own,staging)
 const stop=!!opts['--revoke'],decision=stop?'revoke':'activate'
 let current
 try{current=approval(home)}catch(e){
  // 失效时仍可展示撤回对象，不能凭失效文件执行操作。
  if(!stop||opts['--apply']||head?.event.decision!=='activate')throw e
 }
 const applied=!!current&&head?.digest===current.digest&&current.event.decision===decision
 const previous=applied?head.event.request.previous:head?.digest??null
 let request,view
 if(stop){
  ensure(applied||head?.event.decision==='activate','没有可撤回的接续映射')
  request={purpose:'codex-layout/v1',previous,stop:previous}
  view={restore:'停止接续，原分裂链保持待核，不会改回旧错根'}
 }else{
  const mapping=candidate(home,layoutHistory(home))
  ensure(same(checked(opts['--parent']),mapping.parent)&&Number(opts['--version'])===mapping.base,'目标不符，不得从旧错根、新追加版本或其他环境认领')
  const env=checked(path.join(home,'.codex','keeper-layout','environments'))
  if(fs.existsSync(env))for(const scope of fs.readdirSync(env)){
   ensure(/^[0-9a-f]{64}$/.test(scope),'其他环境登记待核')
   const other=layoutHistory(home,scope).at(-1)
   if(other)for(const dir of Object.values(other.roots))for(const local of Object.values(mapping.roots))
    ensure(!insideRoot(dir,local)&&!insideRoot(local,dir),'受管目录与其他环境重叠')
  }
  const actor=worktree()
  request=requestFor(mapping,actor,sessionId(process.env.ORCA_AGENT_SESSION_ID),process.env.CODEX_THREAD_ID,previous)
  view={roots:mapping.roots,proof:mapping.proof,excluded:mapping.excluded,historyPreserved:true}
 }
 const allowed=current?.event.decision===decision&&JSON.stringify(request)===JSON.stringify(current.event.request)
 if(allowed&&!stop)manager(home,view.roots,request,current.event.management,current.event.registration)
 const token=allowed?sha(decision+'|'+current.digest):null
 return {n,current,summary:{...view,decision,request,allowed,token,applied,changed:false,
  status:!allowed?'等待管理方逐项独立验签，未授权':applied?'已记录':'核准与当前依据一致，须确认后应用'}}
}

// 仅追加，不覆盖或回写历史。事务进行中所有消费入口停读；任何外改都保留待核。
function execute(opts){
 const initial=inspect(opts),{summary:s,current,n}=initial
 if(!opts['--apply'])return s
 ensure(s.allowed&&s.token===opts['--expect'],'审批或环境不符，请重新预演')
 if(s.applied)return s
 const dir=checked(journal(home)),file=path.join(dir,number(n+1)),pending=dir+'.pending'
 const fd=fs.openSync(pending,'wx',0o600),id=fs.fstatSync(fd,{bigint:true})
 const ours=(f,links)=>{
  const stat=fs.lstatSync(checked(f),{bigint:true,throwIfNoEntry:false})
  return stat&&stat.dev===id.dev&&stat.ino===id.ino&&stat.nlink===links&&fs.readFileSync(f).equals(current.bytes)
 }
 try{
  try{fs.writeFileSync(fd,current.bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  const before=inspect(opts,true)
  ensure(ours(pending,1n)&&before.n===n&&before.summary.token===s.token,'接续依据已改变')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  checked(dir)
  fs.linkSync(pending,file)
  const staged=inspect(opts,true,number(n+1))
  ensure(staged.n===n&&staged.summary.token===s.token&&ours(file,2n)&&ours(pending,2n),'待核记录或绑定有外改')
  fs.unlinkSync(pending)
  const end=inspect(opts)
  ensure(end.n===n+1&&end.summary.applied&&end.summary.token===s.token&&ordinary(file).equals(current.bytes),'接续后复核不一致')
  return {...end.summary,changed:true}
 }catch(error){
  // 撤回原件已经由独立管理方签发，绝不删除已落地的撤回。
  const held=ours(pending,2n)
  if(ours(file,held?2n:1n)&&s.decision==='activate')fs.unlinkSync(file)
  if(ours(pending,1n))fs.unlinkSync(pending)
  throw error
 }
}
try{console.log(JSON.stringify(execute(parse(process.argv.slice(2))),null,2))}
catch(e){console.error('接续待核，请保全原件。'+(e.code||e.message));process.exitCode=1}
