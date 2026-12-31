import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {checked,ordinary,sha,ensure,same,insideRoot,select,defaults,configFile,settings,sealConfig} from '../engine/roots.mjs'
import {home,desktop} from './snapshot.mjs'
import {current} from './offline-codex.mjs'
import {capture,inspect} from './portable.mjs'
import {unpack} from './offline-zip.mjs'
import {materialize} from './offline.mjs'
import {state,preflight,publish} from './offline-io.mjs'
import {ledgerInfo,readLedger} from '../automation/ledger.mjs'
import {materialSource} from './material-scope.mjs'

const product='global-rule-manager'
const stamp=f=>fs.lstatSync(f,{throwIfNoEntry:false,bigint:true})
const identity=f=>{const s=stamp(f);return s&&[s.dev,s.ino,s.birthtimeNs].join(':')}
const digest=v=>sha(JSON.stringify(v))
const equal=(a,b)=>digest(a)===digest(b)
function inventory(root){
 const list=[]
 function walk(dir){
  for(const name of fs.readdirSync(checked(dir)).sort()){
   const p=checked(path.join(dir,name))
   if(stamp(p).isDirectory())walk(p)
   else list.push([path.relative(root,p),state(p)])
  }
 }
 walk(root)
 return list
}
const blockers=['需综合独立核准权限与六工作区原生绑定、身份和可逆重绑',
 '需核全量数据与授权范围，旧资料和历史不自动删除或授权',
 '需核所有写方、自动重启与回退窗口、NTFS 与受限权限',
 '需验证计划旧绝对路径兼容及晨报，禁止重注册、启停或补跑']
function ledgerStamp(){
 const s=ledgerInfo(desktop)
 return {id:[s.dev,s.ino,s.birthtimeNs].join(':'),links:Number(s.nlink),hash:sha(readLedger(desktop))}
}
export function handover(file,parent){
 materialSource(file)
 ensure(parent&&path.isAbsolute(parent)&&file&&path.isAbsolute(file),'请提供新总根和已验证的本地备份')
 const actor=current()
 const prev=defaults(home),roots=select(home,{parent}),cfg=configFile(home,roots)
 const old=path.join(prev.skill,product),target=path.join(roots.skill,product)
 const entry=path.join(checked(path.join(home,'.codex/skills')),product)
 ensure(!stamp(checked(parent))&&cfg&&Object.values(prev).every(dir=>!insideRoot(dir,parent)&&!insideRoot(parent,dir)),'目标已占用或重叠')
 const owner=identity(entry)
 const linked=()=>owner&&identity(entry)===owner&&stamp(entry).isSymbolicLink()&&same(fs.realpathSync.native(entry),old)
 ensure(linked(),'原入口冲突')
 const version=inventory(old)
 ensure(version.some(([n])=>n===path.join('scripts','keeper.mjs'))&&version.every(([n])=>['README.md','SKILL.md','agents','adapters','scripts','references'].includes(n.split(path.sep)[0])),'存在未分类本机适配，保留待核')
 const zip=ordinary(file),s=unpack(zip)
 inspect(s)
 const ledger=ledgerStamp()
 ensure(ledger.hash===s.body.automation?.t01?.sha256,'未核准同一 T01')
 const content=({time,...data})=>digest(data)
 ensure(content(capture(prev,actor).body)===content(s.body),'备份与当前来源不符')
 const {entries,report}=materialize(s,roots)
 const backup=path.join(roots.backup,path.basename(file))
 entries.push([backup,zip])
 for(const [name,st] of version){
  const b=ordinary(path.join(old,name))
  ensure(sha(b)===st.at(-1),'程序变化')
  entries.push([path.join(target,name),b])
 }
 preflight([...entries,cfg])
 const epoch=settings(home)?.digest??null
 const references=[
  ['skill',entry,old,target],
  ['T01',ledger.id,ledger.links,path.join(roots.tasks,'定时任务清单.md')],
  ['memory','00:00','scripts/daily-memory.mjs'],
  ['summary','00:10','scripts/briefing/experience-summary.mjs'],
  ['briefing','08:30','scripts/briefing/collect.mjs']
 ]
 const boundary=actor.people.map(({project,key,manager,source})=>digest([project,key,manager,source])).sort()
 const snapshot={prev,roots,version,owner,epoch,references,boundary,zip:sha(zip),ledger,source:s.sha256,folders:report.folders,
  members:digest(actor.people),tasks:report.tasks.map(({id,endpoint,origin,target,time,timezone})=>({id,endpoint,origin,target,time,timezone}))}
 const token=digest(snapshot)
 const preview={...structuredClone(snapshot),token,allowed:false,blockers,missing:report.missing,skipped:report.skipped,
  cleanup:version.map(([n,st])=>({file:path.join(old,n),identity:st.slice(0,2),sha256:st.at(-1),replacement:path.join(target,n),use:'回退原版，保留'}))}
 function checkOld(){
  ensure(linked()&&equal(version,inventory(old))&&equal(ledgerStamp(),ledger)&&
   (settings(home)?.digest??null)===epoch&&ordinary(file).equals(zip),'交接来源或引用变化')
  actor.recheck()
 }
 // 仅向集成层提供事务。没有可信的写方屏障和可逆原生适配器时，公开 CLI 只预演。
 function transfer(expected,bridge){
  ensure(token===expected&&bridge?.exclusive&&bridge?.verify&&bridge?.bind&&bridge?.restore,'授权、互斥与回退能力未核')
  ensure(!snapshot.tasks.some(t=>t.target==='运行中'||t.origin==='运行中'),'已有任务运行中')
  return bridge.exclusive(snapshot,lease=>{
   const guard=()=>ensure(lease.check(token)===true&&digest(snapshot)===token,'独占失效')
   guard();checkOld()
   const journal=path.join(home,'.codex','keeper-handover-'+randomUUID())
   fs.mkdirSync(journal,{mode:0o700})
   const prior=path.join(journal,'previous'),next=path.join(journal,'next')
   const mark=name=>publish([[path.join(journal,name+'.json'),Buffer.from(JSON.stringify({token,entry,prior,cfg:cfg[0],parent,snapshot}))]],guard)
   ensure(lease.protected(journal,parent)===true,'未核保护目录')
   mark('intent')
   const copy=path.join(journal,'recovery.zip')
   publish([[copy,zip]],guard)
   inspect(unpack(ordinary(copy)))
   ensure(sha(ordinary(copy))===snapshot.zip,'试恢复失败')
   let changed=false,switched=false,moved=false,marker,newId,initial
   const valid=()=>identity(entry)===newId&&same(fs.realpathSync.native(entry),target)&&equal(marker,state(cfg[0]))&&equal(defaults(home),roots)
   const undo=()=>{
    guard()
    ensure(equal(version,inventory(old))&&identity(moved?prior:entry)===owner,'原版或回退入口变化')
    if(marker){
     ensure(equal(marker,state(cfg[0]))&&settings(home)?.digest===marker.at(-1),'保留外部路径变更')
     fs.renameSync(cfg[0],path.join(journal,'returned.json'));marker=null
    }
    if(switched){
     ensure(identity(entry)===newId&&same(fs.realpathSync.native(entry),target),'保留外改入口')
     fs.renameSync(entry,path.join(journal,'returned'));switched=false
    }
    if(moved){ensure(!stamp(entry),'入口已占用');fs.renameSync(prior,entry);moved=false}
    if(changed){ensure(bridge.restore(snapshot)===true,'原生绑定需恢复');changed=false}
    checkOld()
    // 新建的临时联接不能在试装树改名后继续指向下一次尝试；绝不解除用户原联接。
    for(const temp of [next,path.join(journal,'returned')]){
     if(!stamp(temp))continue
     guard()
     ensure(newId&&identity(temp)===newId&&stamp(temp).isSymbolicLink()&&same(fs.realpathSync.native(temp),target),'临时入口外改，保全')
     fs.unlinkSync(temp)
    }
    let retained=parent
    // 仅归档完整且文件身份与内容均未变化的试装树，保留整个目录。
    const versions=new Map(entries.map(([p,b])=>[p,sha(b)]))
    const files=fs.existsSync(parent)?inventory(parent):[]
    if(initial&&equal(files,initial)&&files.length===entries.length&&files.every(([n,st])=>versions.get(path.join(parent,n))===st.at(-1))){
     guard()
     retained=parent+'.retained-'+path.basename(journal)
     ensure(!stamp(retained),'保留目录冲突')
     fs.renameSync(parent,retained)
    }
    mark('rolled-back')
    return {journal,retained}
   }
   try{
    ensure(!stamp(parent),'目标变化')
    publish(entries,guard,()=>{},report.folders)
    initial=inventory(parent)
    ensure(equal(inventory(target).map(([n,v])=>[n,v.at(-1)]),version.map(([n,v])=>[n,v.at(-1)])),'程序副本不一致')
    inspect(unpack(ordinary(backup)))
    ensure(sha(ordinary(backup))===snapshot.zip,'备份变化')
    fs.symlinkSync(target,next,'junction');newId=identity(next)
    mark('staged')
    guard();checkOld()
    changed=true
    ensure(bridge.bind(snapshot)===true,'禁止无证接管')
    guard();ensure(linked(),'旧入口变化')
    fs.renameSync(entry,prior);moved=true
    guard();ensure(identity(prior)===owner&&!stamp(entry),'入口冲突')
    fs.renameSync(next,entry);switched=true
    guard()
    sealConfig(cfg,roots)
    publish([cfg],guard)
    marker=state(cfg[0])
    ensure(marker.at(-1)===sha(cfg[1])&&valid(),'配置读回失败')
    ensure(bridge.verify(snapshot,entry)===true,'新进程与原生绑定未核')
    guard()
    ensure(valid()&&entries.every(([p,b])=>ordinary(p).equals(b)),'保留外改，交接异常')
    mark('verified')
    return {journal,entry,token,rollback:()=>bridge.exclusive(snapshot,nextLease=>{lease=nextLease;return undo()})}
   }catch(e){
    try{undo()}catch(err){throw Error('保留交接记录，禁止继续 '+journal+' '+err.message)}
    throw e
   }
  })
 }
 return {preview,transfer}
}
