import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {checked,ordinary,sha,ensure,same,insideRoot,configFile,defaults,settings,route,separateEntry,hierarchyOf,recheckAnchor,packRoots,sealConfig,directoryProof} from '../engine/roots.mjs'

// 只陈述当前程序的能力，环境变量不参与选人，也不传入报告或当作缺席证明。
function openCodePreview(){
 const candidate=!!process.env.OPENCODE_SESSION_ID
 return {platform:'OpenCode',interfaceVersion:'2.3.2',mode:'文件可独立恢复，原生动作另核',initiator:candidate?'仅发起者候选，待核':'无可信发起者，待核',
  lookup:'需独立宿主适配与权限',reuse:'待核',absence:'未证缺席，不列待建',create:'本次未请求',role:'未绑定',authorization:'未授予',
  checked:false,created:false,permissionsInherited:false,
  required:['原生实例与来源','会话 ID、项目 ID、实际目录','顶层、未归档、无分叉冲突','完整分页与唯一性','直属、角色、当前权限']}
}
export function state(file){
 const st=fs.lstatSync(checked(file),{throwIfNoEntry:false,bigint:true})
 if(!st)return null
 return [String(st.dev),String(st.ino),String(st.mtimeNs),sha(ordinary(file))]
}
export function preflight(entries,api=fs){
 const usage=new Map()
 for(const [file,bytes] of entries){
  checked(file)
  let dir=path.dirname(file)
  while(!fs.existsSync(dir)){
   const next=path.dirname(dir)
   ensure(next!==dir,'磁盘不可用')
   dir=next
  }
  const st=fs.statSync(dir)
  ensure(st.isDirectory(),'父级不是目录')
  api.accessSync(dir,fs.constants.W_OK)
  const space=api.statfsSync(dir),used=(usage.get(st.dev)||0)+bytes.length+8192
  ensure(space.bavail*space.bsize>=used,'空间不足')
  usage.set(st.dev,used)
 }
}
// Publish complete files exclusively. Only remove a file we created and still own.
export function publish(entries,guard=()=>{},hook=()=>{},folders=[],seal=()=>{},receipt=()=>{},{sharedParents=false}={}){
 const made=[],dirs=[],owned=[],retained=[]
 function identity(dir){
  const st=fs.lstatSync(checked(dir),{bigint:true})
  ensure(st.isDirectory()&&st.ino>0n,'目录冲突或身份待核')
  return [st.dev,st.ino,st.birthtimeNs].join('/')
 }
 function prepare(dir){
  const missing=[]
  let base=checked(dir)
  while(!fs.lstatSync(base,{throwIfNoEntry:false})){
   ensure(path.dirname(base)!==base,'磁盘不可用')
   missing.unshift(base)
   base=path.dirname(base)
  }
  let prior=identity(base)
  for(const p of missing){
   let created=false
   try{fs.mkdirSync(p,{mode:0o700});created=true}
   catch(e){if(e.code!=='EEXIST')throw e}
   // A peer may have won only this directory. Revalidate both levels, never
   // take ownership of its directory or turn any file collision into success.
   const current=identity(p)
   ensure(identity(base)===prior,'建立目录时父级发生变化')
   if(created&&!sharedParents)dirs.push([p,current])
   base=p;prior=current
  }
  ensure(identity(dir)===prior,'建立目录时目标发生变化')
 }
 function rollback(){
  for(const [p,ino,digest] of [...owned].reverse()){
   try{
    const st=fs.lstatSync(p,{bigint:true})
    if(st.ino===ino&&st.nlink===1n&&sha(ordinary(p))===digest)fs.unlinkSync(p)
    else retained.push(p)
   }catch(e){if(e.code!=='ENOENT')retained.push(p)}
  }
  for(const [d,id] of [...dirs].reverse())try{
   if(identity(d)===id)fs.rmdirSync(d)
  }catch{/* 目录已变或有其他使用方，保留 */}
 }
 try{
  preflight(entries)
  guard(made)
  for(const dir of folders)prepare(dir)
  seal()
  for(const [file,bytes] of entries){
   checked(file)
   prepare(path.dirname(file))
   const tmp=file+'.'+randomUUID()+'.part'
   const fd=fs.openSync(tmp,'wx',0o600)
   const ino=fs.fstatSync(fd,{bigint:true}).ino
   try{
    try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    const digest=sha(bytes)
    ensure(sha(ordinary(tmp))===digest,'暂存回读失败')
    guard(made);hook('before',file)
    checked(file)
    try{fs.linkSync(tmp,file)}catch(e){
     const own=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
     if(own?.ino===ino&&own.dev===fs.lstatSync(tmp,{bigint:true}).dev)owned.push([file,ino,digest])
     throw e
    }
    owned.push([file,ino,digest])
   }finally{
    if(fs.lstatSync(tmp,{bigint:true,throwIfNoEntry:false})?.ino===ino)fs.unlinkSync(tmp)
   }
   made.push(file)
   hook('after',file)
   ensure(ordinary(file).equals(bytes),'写后内容变化')
  }
  guard(made)
  for(const [p,ino,digest] of owned)ensure(fs.lstatSync(p,{bigint:true}).ino===ino&&sha(ordinary(p))===digest,'目标已改变')
  receipt(made)
  return made
 }catch(e){
  rollback()
  if(retained.length)throw Error('保留外改或待核文件 '+retained.join(', ')+' '+e.message)
  throw e
 }
}
export function planFiles(home,roots,entries,source,extra={}){
 const entry=path.join(home,'.codex/skills/global-rule-manager')
 const linkStamp=()=>{
  const st=fs.lstatSync(entry,{bigint:true,throwIfNoEntry:false})
  return st?[String(st.dev),String(st.ino),fs.realpathSync.native(entry)]:null
 }
 const original=JSON.stringify(linkStamp())
 const checkEntry=()=>{
  ensure(JSON.stringify(linkStamp())===original,'安装链接发生变化')
  if(fs.lstatSync(entry,{throwIfNoEntry:false})&&!separateEntry(fs.realpathSync.native(entry)))ensure(path.relative(fs.realpathSync.native(entry),path.join(roots.skill,'global-rule-manager'))===''&&fs.existsSync(path.join(entry,'scripts/keeper.mjs')),'已安装入口冲突，请保留现有 --skill 或在冷装前选定目标')
 }
 checkEntry()
 const config=configFile(home,roots,extra.folders??[])
 const conflicts=[],sameFiles=[],change=[],signatures=new Map()
 const prev=defaults(home),current=settings(home)?.digest
 const inventory=[...entries,...(config?[config]:[])]
 for(const [file,bytes] of inventory){
  ensure(![...signatures.keys()].some(p=>same(p,file)),'重复目标')
  const stamp=state(file)
  signatures.set(file,stamp)
  if(!stamp)change.push(config?.[0]===file?config:[file,bytes])
  else if(stamp.at(-1)===sha(bytes))sameFiles.push(file)
  else conflicts.push(file)
 }
 const folders=extra.folders||[]
 const stamps=folders.map(p=>{
  const s=fs.lstatSync(checked(p),{bigint:true,throwIfNoEntry:false})
  ensure(!s||s.isDirectory(),'目录冲突')
  return s?String(s.ino):null
 })
 preflight([...change,...folders.map(p=>[path.join(p,'probe'),Buffer.alloc(0)])])
 const mounts=directoryProof(roots)
 const anchor=route()
 const proof=hierarchyOf(roots)
 const projects=(extra.workspaceStatus??proof??['综合','开发','质检','测试','杂活','调度'].map(name=>({name}))).map(({name})=>{
  const candidate=proof?.find(p=>p.name===name)
  const folder=path.join(roots.workspace,name),present=fs.existsSync(folder)
  const guide=path.join(folder,'AGENTS.md')
  const action=conflicts.includes(guide)?'冲突保全':sameFiles.includes(guide)?'复用':change.some(([p])=>p===guide)?'拟建':'不写'
  const requested=folders.some(p=>insideRoot(folder,p))
  return {name,folder,location:'{{workspace}}/'+name,directory:present?'复用':requested?'拟建':'未请求',guide:action,binding:candidate?.binding??null,
   openCode:{template:action,session:'待核',reuseVerified:false,creation:'待独立核准',roleBound:false,authorized:false},
   host:candidate?.binding?'已核宿主项目与工作区，仍需逐对话核权':'未核注册，须由宿主确认项目和默认工作区',
   workspaces:candidate?.workspaces?.length?candidate.workspaces:[{name,path:folder,main:true,registered:false}],
   conversations:'按完整身份逐一核实，未自动建聊或授权'}
 })
 const ledger=path.join(roots.tasks,'定时任务清单.md')
 const provisioning={templates:change.filter(([f])=>f.includes(path.sep+'offline'+path.sep)).length,
  t01:conflicts.includes(ledger)?'冲突保全':change.some(([p])=>p===ledger)?'拟建':fs.existsSync(ledger)?'保留已有':'缺清单或未指定',
  taskRegistration:'本次未登记、未启用、未执行。现有计划状态须独立查询',hostChanges:false}
 const report={hierarchy:'项目 → 工作区 → 对话',anchor,roots,projects,provisioning,openCode:openCodePreview(),
  native:{entry:'restoreSession',codex:'1.4.318',openCode:'2.3.2',scheduled:false,connected:false,
   needs:['独立核身和职责名册','完整清单与按号回读','补建另需授权、排他和关联回执'],status:'文件操作不启动宿主或登记角色'},
  programEntry:original==='null'?'未安装':separateEntry(JSON.parse(original)[2])?'其他环境入口已保留，本环境未安装':'已核程序入口',
  locations:packRoots(home,roots,anchor?.parent),
  ...extra,source,previous:prev,existing:sameFiles,conflicts,write:change.map(([p])=>p)}
 if(report.workspaceStatus)report.workspaceStatus=projects
 const token=sha(JSON.stringify([report,original,stamps,mounts,current,[...signatures],change.map(([,b])=>sha(b))]))
 return {...report,token,apply(expected,check=()=>{},hook,receipt){
  ensure(!conflicts.length&&token===expected,'冲突或预演失效，请重新预演')
  let captured
  return publish(change,made=>{
   if(!made.length||made.length===change.length){
    const now=directoryProof(roots)
    ensure(JSON.stringify(now)===JSON.stringify(captured??mounts),'预演后项目或资料目录已变化')
   }
   if(!made.length||made.length===change.length){checkEntry();recheckAnchor(roots,proof);check()}
   if(!config||!made.includes(config[0]))ensure(current===settings(home)?.digest,'配置已改变')
   else ensure(settings(home)?.digest===sha(config[1]),'配置读回不一致')
   if(!made.length||made.length===change.length)for(const [p,stamp] of signatures)if(!made.includes(p))
    ensure(JSON.stringify(state(p))===JSON.stringify(stamp),'预演后目标变化')
  },hook,folders,()=>{
   captured=directoryProof(roots)
   for(const k of ['directories','projects'])ensure(mounts[k].every((v,i)=>!v||v===captured[k][i]),'原目录身份变化')
   if(config)sealConfig(config,roots)
  },receipt)
 }}
}
