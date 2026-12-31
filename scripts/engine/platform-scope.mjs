import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {checked,ensure,insideRoot,same} from './roots.mjs'
import {pair,current,digest,load} from './codex-local.mjs'

export const platforms=Object.freeze(['codex','opencode','antigravity'])
const text=x=>typeof x==='string'&&x.length>0&&x.trim()===x&&!/[\x00-\x1f]/.test(x)
const directory=p=>{
 const s=fs.lstatSync(checked(p),{bigint:true})
 ensure(s.isDirectory()&&s.ino>0n,'目录身份待核')
 return [p,String(s.dev),String(s.ino),String(s.birthtimeNs)]
}
export function relative(value){
 ensure(text(value)&&value.length<=300&&value===value.normalize('NFC')&&value.split('/').every(
  p=>/^[\p{L}\p{N}_ -][\p{L}\p{N}_ .-]*$/u.test(p)&&!/[. ]$/.test(p)&&
  !/^(?:aux|prn|con|nul|lpt\d|com\d)(?:\.|$)/i.test(p)),'相对路径不安全')
 return value
}
export function under(root,name){
 const p=path.join(root,relative(name))
 ensure(insideRoot(root,p)&&!same(root,p),'路径不在本域')
 return checked(p)
}
export function platformHint(p,env=process.env){
 if(p!==undefined)ensure(platforms.includes(p),'未知平台')
 // Unverified environment hints can only narrow capabilities. They never select a root.
 const marks=[env.ORCA_AGENT_SESSION_ID||env.CODEX_THREAD_ID,env.OPENCODE_SESSION_ID,env.ANTIGRAVITY_SESSION_ID]
 const seen=platforms.filter((_,i)=>marks[i])
 const chosen=p??(seen.length===1?seen[0]:null)
 const reason=seen.length>1||seen.some(k=>k!==chosen)?'平台信号冲突':
  chosen!=='codex'?'缺可信原生身份和工作区证明':
  !env.ORCA_AGENT_SESSION_ID||!env.CODEX_THREAD_ID?'缺当前会话或主线程':''
 return {platform:chosen,reason}
}

// Called by the installed host adapter only. Never deserialize a principal from a request or package.
export function bindScope(proof){
 const {platform,manager,workspace,project,instance,session,thread,grant,sandbox}=proof
 const copy=a=>Object.freeze(a.map(v=>Object.freeze({...v})))
 const groups=copy(proof.groups)
 ensure(platforms.includes(platform)&&[project,instance,session,thread,grant].every(text)&&
  Array.isArray(groups)&&groups.every(g=>text(g.id)&&text(g.version)&&text(g.owner))&&
  new Set(groups.map(g=>g.id)).size===groups.length,'身份、组或根未核')
 ensure(!insideRoot(manager,workspace)&&!insideRoot(workspace,manager),'工作区与管家根重叠')
 const roots=[directory(manager),directory(workspace)]
 const owner=digest(['keeper-person',platform,session,thread])
 const binding=digest([platform,project,instance,owner,roots,!!sandbox])
 const references=copy(proof.references??[])
 ensure(Array.isArray(references)&&new Set(references.map(r=>r.id)).size===references.length,'外部引用范围冲突')
 // Keep the version of scopes without grants stable across the optional reference extension.
 const version=digest(references.length?[binding,grant,groups,references]:[binding,grant,groups])
 const center=path.join(manager,'全局规则管理')
 const domain=path.join(center,'platforms',platform)
 const personal=path.join(domain,'members',owner)
 const records=path.join(manager,'对话完整记录',platform,owner)
 const tasks=path.join(manager,'自动任务','platforms',platform)
 const backup=path.join(manager,'迁移备份',platform,owner)
 const dispatch=path.join(domain,'dispatch'),shared=path.join(domain,'groups')
 return Object.freeze({platform,owner,binding,version,manager,workspace,center,domain,personal,records,dispatch,shared,
  tasks,backup,groups,references,sandbox:!!sandbox,project,common:path.join(manager,'自动任务','common')})
}
export function anchor(scope){
 const file=under(scope.personal,'binding.json')
 const bytes=Buffer.from(JSON.stringify({schema:1,platform:scope.platform,owner:scope.owner,binding:scope.binding}))
 const present=!!fs.lstatSync(file,{throwIfNoEntry:false})
 if(present)ensure(load(file).equals(bytes),'平台、会话或根已变化，须重新核对并按新位置接续')
 return {file,bytes,present}
}
export function demand(scope){
 ensure(anchor(scope).present,'请先对当前会话预演并确认平台初始化')
}
export function verifiedScope(observe){
 const scope=bindScope(observe())
 const recheck=()=>{
  const again=bindScope(observe())
  ensure(again.version===scope.version,'授权、身份或目录变化，停止本次操作')
 }
 return {scope,recheck}
}

export async function codexAdapter(options){
 const {localMembership}=await import('../memory/local-lessons.mjs')
 const root=fileURLToPath(new URL('../../../..',import.meta.url))
 const installed=path.basename(root)==='AI管家'&&
  path.basename(fileURLToPath(new URL('../../..',import.meta.url)))==='Skill'
 const manager=options.manager??(installed?path.resolve(root):null)
 ensure(!!options.workspace===!!options.manager&&manager,'需明确宿主工作区存放根与管家根')
 const roots=pair(options.workspace??path.join(path.dirname(root),'codex'),manager)
 ensure(!installed||same(root,manager),'现装入口不能改用其他管家根')
 return ()=>{
  const who=current(roots),a=who.actor
  const member=localMembership(roots,who)
  let target=manager
  if(options.sandbox){
   const base=options.sandbox
   ensure(path.isAbsolute(base)&&path.normalize(base)===base&&insideRoot(a.dir,base)&&
    /^\.grm-[A-Za-z0-9_-]+$/.test(path.relative(a.dir,base).split(path.sep)[0]),'隔离目录须在当前已核项目的 .grm- 专用目录内')
   directory(base)
   target=path.join(base,'AI管家')
  }
  return {platform:'codex',project:a.project,instance:a.owner,session:who.id,thread:who.key,workspace:options.sandbox?path.join(options.sandbox,'工作区'):a.dir,
   manager:target,grant:member.version,groups:member.groups,sandbox:!!options.sandbox}
 }
}
export function describe(scope){
 return {platform:scope.platform,sandbox:scope.sandbox,identity:'verified',version:scope.version,owner:scope.owner,
  initialized:anchor(scope).present,workspace:scope.workspace,manager:scope.manager,
  paths:Object.fromEntries(['personal','shared','dispatch','records','tasks','backup'].map(k=>[k,path.relative(scope.manager,scope[k]).split(path.sep).join('/')])),
  groups:scope.groups.map(g=>g.id),createdSessions:0,permissionsGranted:false,scheduled:false}
}
