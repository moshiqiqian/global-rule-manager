import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {checked,ensure,insideRoot,same,sha} from './roots.mjs'
import {pair,current,digest,load} from './codex-local.mjs'
import {currentPlace} from './host-response.mjs'
import {currentNative,nativeHint} from './platform-native.mjs'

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
 const seen=platforms.filter(k=>nativeHint(k,env)===null||!!nativeHint(k,env))
 const chosen=p??(seen.length===1?seen[0]:null)
 const reason=seen.length>1||seen.some(k=>k!==chosen||nativeHint(k,env)===null)?'平台信号冲突，请返回发起会话':
  !env.ORCA_AGENT_SESSION_ID?'请在本机 Orca 的当前工具对话中运行，不能用候选编号建立绑定':''
 return {platform:chosen,reason}
}
export function detect(p){
 const hint=platformHint(p)
 if(hint.reason)return hint
 if(!nativeHint(hint.platform,process.env)){
  const {agent}=currentPlace(),tool=agent==='opencode2'?'opencode':agent
  return {platform:tool,reason:p&&p!==tool?'所选平台与当前工具冲突':'请由当前工具在原生会话中启动命令，缺少可核对的原生号'}
 }
 return hint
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
 // Use the verified project and stable native principal for new documents.
 // The per-install binding, inbox and historical content stay at their original paths.
 const profile=path.join(center,'个人记忆','platforms',platform,digest([platform,project]),digest([platform,thread]))
 const summaries=path.join(center,'共享记忆','platforms',platform)
 const records=path.join(manager,'对话完整记录',platform,owner)
 const tasks=path.join(manager,'自动任务','platforms',platform)
 const backup=path.join(manager,'迁移备份',platform,owner)
 const dispatch=path.join(domain,'dispatch'),shared=path.join(domain,'groups')
 return Object.freeze({platform,owner,binding,version,manager,workspace,center,domain,personal,records,dispatch,shared,
  tasks,backup,groups,references,profile,summaries,sandbox:!!sandbox,project,common:path.join(manager,'自动任务','common'),
  groupReason:proof.groupReason,principal:proof.principal})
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

export async function platformAdapter(platform,options,action){
 ensure(platforms.includes(platform),'当前工具待核')
 const root=fileURLToPath(new URL('../../../..',import.meta.url))
 const installed=path.basename(root)==='AI管家'&&
  path.basename(fileURLToPath(new URL('../../..',import.meta.url)))==='Skill'
 const manager=options.manager??(installed?path.resolve(root):null)
 ensure(!!options.workspace===!!options.manager&&manager,'需明确宿主工作区存放根与管家根')
 ensure(!installed||same(root,manager),'现装入口不能改用其他管家根')
 const workspace=options.workspace??path.join(path.dirname(manager),platform)
 ensure([workspace,manager].every(p=>path.isAbsolute(p)&&path.normalize(p)===p)&&
  path.basename(manager)==='AI管家'&&path.basename(workspace)===platform&&
  same(path.dirname(workspace),path.dirname(manager)),'工具、工作区存放根与管家根不一致')
 const codex=platform==='codex'
 const roots=codex?pair(workspace,manager):null
 const local=codex?await import('../memory/local-lessons.mjs'):null
 const roles=!codex&&!options.sandbox&&(action==='read'||options.native)&&
  !['personal','preference','memory','rules'].includes(options.item)?await import('../memory/platform-roles.mjs'):null
 return ()=>{
  const hint=platformHint(platform)
  ensure(!hint.reason&&nativeHint(platform,process.env),'当前工具或原生会话变化')
  const who=codex?current(roots):currentNative(platform,workspace),a=who.actor
  const member=codex?local.localMembership(roots,who):
   {groups:[],version:digest(['binding-only',platform,a.proof,who.key,directory(manager)])}
  let target=manager
  if(options.sandbox){
   const base=options.sandbox
   ensure(path.isAbsolute(base)&&path.normalize(base)===base&&insideRoot(a.dir,base)&&
    /^\.grm-[A-Za-z0-9_-]+$/.test(path.relative(a.dir,base).split(path.sep)[0]),'隔离目录须在当前已核项目的 .grm- 专用目录内')
   directory(base)
   target=path.join(base,'AI管家')
  }
  const proof={platform,project:a.project,instance:a.owner,session:who.id,thread:who.key,workspace:options.sandbox?path.join(options.sandbox,'工作区'):a.dir,
   manager:target,grant:member.version,groups:member.groups,sandbox:!!options.sandbox}
  if(action==='find'){
   proof.principal=Object.freeze({provider:a.provider??platform,name:a.name,root:a.root,project:a.project,
    instance:a.instance,dir:a.dir,id:who.id,key:codex?who.key:sha(a.provider+'\0'+nativeHint(platform,process.env)).slice(0,20),
    ...(codex?{manager:member.groups.some(g=>g.id==='coordination'&&g.owner===who.key)}:{})})
   proof.grant=digest([proof.grant,proof.principal])
  }
  if(options.native){
   proof.principal=Object.freeze({provider:a.provider??platform,root:a.root,instance:a.instance,
    manager:codex&&member.groups.some(g=>g.id==='coordination'&&g.owner===who.key)})
   proof.grant=digest([proof.grant,proof.principal])
  }
  if(!roles)return proof
  const scope=bindScope(proof)
  if(!anchor(scope).present)return {...proof,groupReason:'缺本端本人及项目实例绑定'}
  const access=roles.membership(scope,who,nativeHint(platform,process.env),options.native?'native':'groups')
  if(options.native)proof.principal=Object.freeze({...proof.principal,
   manager:access.groups.some(g=>g.id==='coordination'&&g.role==='owner')})
  return {...proof,groups:access.groups,groupReason:access.reason,grant:digest([proof.grant,access])}
 }
}
export const codexAdapter=options=>platformAdapter('codex',options)
export function describe(scope){
 return {platform:scope.platform,sandbox:scope.sandbox,identity:'verified',version:scope.version,owner:scope.owner,
  readScope:'per-item',bindingOnly:false,
  initialized:anchor(scope).present,workspace:scope.workspace,manager:scope.manager,
  paths:Object.fromEntries(['profile','summaries','personal','shared','dispatch','records','tasks','backup'].map(k=>[k,path.relative(scope.manager,scope[k]).split(path.sep).join('/')])),
  groups:scope.groups.map(g=>g.id),createdSessions:0,permissionsGranted:false,scheduled:false}
}
