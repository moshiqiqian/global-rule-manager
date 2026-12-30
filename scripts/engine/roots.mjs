import {mappedLayout,verifyMapping} from './layout-proof.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {workspaceHome} from './layout.mjs'

export const keys=['workspace','center','history','output','skill','tasks','external','backup']
export const sha=b=>createHash('sha256').update(b).digest('hex')
export function ensure(value,message){if(!value)throw Error(message)}
export const same=(a,b)=>path.relative(a,b)===''
export function insideRoot(dir,file){
 const rel=path.relative(dir,file)
 return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)
}
export function checked(file){
 ensure(typeof file==='string'&&path.isAbsolute(file)&&!/^[/\\]{2}/.test(file)&&!file.split(/[\\/]/).some(x=>x==='..'||x==='.')&&path.normalize(file)===file,'需要本机绝对路径')
 const root=path.parse(file).root
 ensure(fs.existsSync(root),'磁盘不可用')
 let here=root
 for(const part of file.slice(root.length).split(path.sep)){
  if(!part)continue
  ensure(!/[<>:"|?*\x00-\x1f]|[. ]$/.test(part)&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part),'目录非法或越界')
  here=path.join(here,part)
  const st=fs.lstatSync(here,{throwIfNoEntry:false})
  ensure(!st||!st.isSymbolicLink()&&same(fs.realpathSync.native(here),here),'拒绝链接或目录重定向')
 }
 return file
}
export function ordinary(file){
 const st=fs.lstatSync(checked(file))
 ensure(st.isFile()&&st.nlink===1,'非独立文件')
 return fs.readFileSync(file)
}
export function validate(roots,home){
 ensure(keys.every(k=>roots[k]===checked(roots[k])),'根路径无效')
 for(const dir of Object.values(roots))ensure(!dir.split(path.sep).some(n=>n.toLowerCase()==='orca'),'范围外平台目录不可用')
 for(const e of context?.excluded??[])for(const p of Object.values(roots))ensure(!insideRoot(e,p)&&!insideRoot(p,e),'不得使用已隔离的错根')
 const paths=keys.filter(k=>k!=='backup'||!same(roots.output,roots.backup)).map(k=>roots[k])
 for(const p of paths){
  ensure(path.basename(p).toLowerCase()!==path.basename(path.dirname(p)).toLowerCase(),'目录重复套层')
  ensure(!insideRoot(p,home)&&!insideRoot(path.join(home,'.codex'),p),'根目录不可覆盖用户或原生配置')
  ensure(!fs.existsSync(p)||fs.statSync(p).isDirectory(),'根目录不是文件夹')
  ensure(paths.filter(other=>insideRoot(p,other)).length===1,'目录不能相同或嵌套')
 }
 return roots
}
// 仅本机入口解析挂载点，项目资料和引用不保存设备绝对路径。
const portable=p=>p.split(path.sep).join('/')
export function packRoots(home,roots,parent){
 const reference=p=>{
  const root=parent&&insideRoot(parent,p)?'parent':insideRoot(home,p)?'home':'volume'
  const base=root==='parent'?parent:root==='home'?home:path.parse(p).root
  return {root,...(root==='volume'?{drive:base.slice(0,-1)}:{}),relative:portable(path.relative(base,p))}
 }
 return Object.fromEntries(keys.map(k=>[k,reference(roots[k])]))
}
function unpack(home,map,parent){
 const read=r=>{
  if(r?.root==='home'&&r.relative==='')return home
  ensure(r&&['volume','home','parent'].includes(r.root)&&typeof r.relative==='string'&&
    !r.relative.includes('\\')&&!path.isAbsolute(r.relative)&&!r.relative.split('/').some(n=>!n||n==='.'||n==='..'||n.includes(':')),'布局引用越界')
  if(r.root==='volume')ensure(process.platform==='win32'?/^[A-Za-z]:$/.test(r.drive):r.drive==='','本机卷标无效')
  const base=r.root==='parent'?parent:r.root==='home'?home:r.drive+path.sep
  ensure(base&&path.isAbsolute(base),'缺少逻辑根映射')
  const value=path.join(base,r.relative)
  ensure(insideRoot(base,value),'位置超出所属根')
  return value
 }
 return Object.fromEntries(keys.map(k=>[k,read(map[k])]))
}
let context
export const route=()=>context?.report
export const verifyingPackage=()=>context?.verify===true
export function recheckAnchor(roots,expected){context?.guard?.(roots,expected)}
export const hierarchyOf=roots=>context?.hierarchy?.(roots.workspace)
export function separateEntry(entry){
 return context?.foreign?.some(r=>same(entry,path.join(r.skill,'global-rule-manager')))
}
export function checkScope(roots){
 for(const row of context?.foreign??[])for(const other of Object.values(row))for(const target of Object.values(roots))
  ensure(!insideRoot(other,target)&&!insideRoot(target,other),'目标与其他登记环境重叠 '+target)
}
export function useEnvironment(c){context=c}
// 只从本地配置取候选。哈希链只能证明版本连续，不赋予跨环境读取权。
export function bindingOf(record){
 return record?.digest??null
}
const projectNames=['综合','开发','质检','测试','杂活','调度']
function mount(dir){
 const stat=fs.lstatSync(checked(dir),{bigint:true,throwIfNoEntry:false})
 if(!stat)return null
 ensure(stat.isDirectory()&&stat.ino>0n,'目录身份无法核实')
 return sha([stat.dev,stat.ino,stat.birthtimeNs].join('/'))
}
export function directoryProof(roots){
 const projects=projectNames.map(n=>mount(path.join(roots.workspace,n)))
 return {directories:keys.map(k=>mount(roots[k])),projects}
}
function sameRoots(a,b){
 return keys.every(k=>a?.[k]&&b?.[k]&&same(a[k],b[k]))
}
export function approveLayout(record,explicit,actor=context?.actor){
 if(!record)return
 const {roots,split,proof}=record
 const reason='。候选项目目录 '+roots.workspace+'，候选资料中心 '+roots.center
 ensure(!split,'布局历史存在项目与资料分裂，禁止自动选根或回填'+reason)
 if(record.reconciled)verifyMapping(record,actor)
 if(proof){
  ensure(proof.directories?.length===keys.length&&
   proof.projects?.length===projectNames.length&&
   JSON.stringify(proof)===JSON.stringify(directoryProof(roots)),'已核项目或资料目录身份变化'+reason)
 }else{
  ensure(explicit&&sameRoots(roots,explicit),'旧配置缺少独立目录见证，请核对完整分设或统一总根，暂停自动读取'+reason)
 }
}
// 目录在写入前可能尚未存在。最后发布配置时才收集文件系统身份，不创建额外标记文件。
export function sealConfig(entry,roots){
 const body=JSON.parse(entry[1])
 delete body.hash
 body.proof=directoryProof(roots)
 body.hash=sha(JSON.stringify(body))
 entry[1]=Buffer.from(JSON.stringify(body))
}
const settingsRoot=(home,scope)=>path.join(home,'.codex','keeper-layout',...(scope?['environments',scope]:[]))
const filename=(home,n,scope=context?.scope)=>path.join(settingsRoot(home,scope),String(n).padStart(8,'0')+'.json')
export function layouts(home){
 const dir=path.join(settingsRoot(home),'environments')
 const scopes=fs.existsSync(checked(dir))?fs.readdirSync(dir):[]
 ensure(scopes.every(k=>/^[a-f0-9]{64}$/.test(k)),'环境登记含不明标记，暂停自动定位')
 return [null,...scopes].map(scope=>({scope,data:settings(home,scope)})).filter(x=>x.data)
}
export function settings(home,scope=context?.scope){
 const chain=layoutHistory(home,scope)
 return scope?chain.at(-1)??null:mappedLayout(home,chain)
}
export function layoutHistory(home,scope=null){
 const folder=settingsRoot(home,scope)
 if(!fs.existsSync(checked(folder)))return []
 const history=[]
 const list=fs.readdirSync(folder).filter(n=>/^\d{8}\.json$/.test(n)).sort()
 let last=null,split=false
 for(const [i,name] of list.entries()){
  const file=filename(home,i+1,scope)
  ensure(path.basename(file)===name,'路径配置序列不完整')
  const bytes=ordinary(file),r=JSON.parse(bytes)
  ensure(r.previous===(last?.digest??null),'布局版本不连续')
  let roots,before,anchor,owner
  if(r.schema===1){
   ensure(!scope&&r.hash===sha(JSON.stringify([r.previous,r.before,r.roots])),'旧路径配置校验失败')
   roots=r.roots;before=r.before
   const prior=last?.roots??before
   if(last&&(!sameRoots(last.roots,before)||last.schema!==1))split=true
   if(prior?.workspace&&!same(roots.workspace,prior.workspace)&&
     keys.some(k=>k!=='workspace'&&prior[k]&&same(roots[k],prior[k])))split=true
  }else{
   const {hash,...body}=r
   ensure(r.schema===2&&r.scope===(scope??null)&&hash===sha(JSON.stringify(body)),'环境标记或路径配置校验失败')
   if(last?.proof&&!r.proof)split=true
   owner=r.owner
   anchor=r.anchor&&unpack(home,Object.fromEntries(keys.map(k=>[k,r.anchor]))).workspace
   roots=unpack(home,r.roots,anchor)
   if(last&&!r.proof&&!same(roots.workspace,last.roots.workspace)&&
     keys.some(k=>k!=='workspace'&&same(roots[k],last.roots[k])))split=true
   if(last?.pins&&same(last.roots.workspace,roots.workspace)&&
     Object.entries(last.pins).some(([name,pin])=>pin!==r.pins?.[name]))split=true
   before=r.before&&unpack(home,r.before,anchor)
  }
  ensure(keys.every(k=>typeof roots?.[k]==='string'&&path.isAbsolute(roots[k])),'配置缺少完整根')
  const modern=r.schema===2
  last={roots,anchor,owner,split,schema:r.schema,pins:modern?r.pins:undefined,proof:modern?r.proof:undefined,
   digest:sha(bytes),previous:last?.roots??before,previousProof:last?.proof,n:i+1}
  history.push(last)
 }
 return history
}
export function standardRoots(parent){
 const base=path.join(parent,'AI管家')
 return Object.fromEntries(keys.map((k,i)=>[k,path.join(k==='workspace'?parent:base,names[i])]))
}
const names=['codex','全局规则管理','对话完整记录','迁移备份','Skill','自动任务','外部资料','迁移备份']
export function configured(home){
 if(context?.verify)return null
 const record=settings(home)
 if(context&&Object.hasOwn(context,'selected'))ensure(bindingOf(record)===context.selected,'所选布局在核验后变化，保留现场待核')
 if(record){
  approveLayout(record,context?.explicitRoots)
  checkScope(record.roots)
 }
 const r=record?.roots??(context?.fallback&&standardRoots(context.fallback))
 return r&&validate(r,home)
}
export function centerOf(home,desktop=workspaceHome(home)){
 return configured(home)?.center??path.join(desktop,'注意事项','全局规则管理')
}
export function defaults(home){
 const cfg=configured(home)
 if(cfg)return cfg
 const desktop=workspaceHome(home),center=centerOf(home,desktop)
 const marker=path.join(center,'state/transfer/project-root.json')
 let workspace=path.join(home,'Projects','codex')
 if(fs.existsSync(marker)){
  const old=JSON.parse(ordinary(marker))
  ensure(old.schema===1&&path.isAbsolute(old.root),'已登记工作区根无效')
  workspace=old.root
 }
 const output=path.join(desktop,'本地资料库','工作区与记忆管家')
 return {workspace,center,history:path.join(desktop,'对话完整记录'),output,skill:path.join(desktop,'工作积累/skill'),tasks:path.join(desktop,'工作积累/工作记录自动更新'),external:path.join(desktop,'外部资料'),backup:output}
}
export function select(home,opts={}){
 const current=defaults(home)
 const parent=opts.parent??(context?.fallback&&!settings(home)?context.fallback:null)
 if(parent!==null){
  checked(parent)
  ensure(![...names,'AI管家','orca','工作区'].some(n=>n.toLowerCase()===path.basename(parent).toLowerCase()),'请选择总根，禁止重复套层')
 }
 const base=parent&&path.join(parent,'AI管家')
 const reuse=parent&&settings(home)?.anchor&&same(settings(home).anchor,parent)
 const roots=Object.fromEntries(keys.map((k,i)=>[k,opts[k]??(parent&&!reuse?path.join(k==='workspace'?parent:base,names[i]):current[k])]))
 if(parent){
  const outside=path.join(parent,'orca')
  for(const dir of Object.values(roots))ensure(!insideRoot(outside,dir)&&!insideRoot(dir,outside),'范围外平台目录不可用')
  if(!opts.workspace&&!opts.center&&fs.existsSync(path.join(parent,'工作区'))&&fs.existsSync(path.join(parent,'全局规则管理'))&&
    !(same(current.workspace,roots.workspace)&&same(current.center,roots.center)))ensure(false,'发现旧布局，请先核对并分设原根，避免双正本')
 }
 if(!opts.rollback&&!parent&&!same(current.output,current.backup)){
  for(const [which,other] of [['output','backup'],['backup','output']]){
   if(opts[which])ensure(!insideRoot(current[other],roots[which])&&!insideRoot(roots[which],current[other]),'分设输出禁止相互覆盖或套层')
  }
 }
 if(opts.rollback)ensure(settings(home)?.previous,'无可回退配置')
 const result=validate(opts.rollback?settings(home).previous:roots,home)
 if(opts.rollback&&settings(home).previousProof)approveLayout({roots:result,proof:settings(home).previousProof})
 if(settings(home)?.reconciled)ensure(!opts.rollback&&sameRoots(result,current),'受控映射不允许隐式换根或回填旧链')
 checkScope(result)
 return result
}
export function configFile(home,roots,folders=[]){
 const last=settings(home),before=defaults(home)
 if(last?.reconciled)ensure(sameRoots(last.roots,roots),'受控映射不能修改历史链')
 const extending=last?.proof&&!last.reconciled&&
  [...keys.map(k=>roots[k]),...projectNames.map(n=>path.join(roots.workspace,n))].some(dir=>
   !fs.lstatSync(checked(dir),{throwIfNoEntry:false})&&folders.some(p=>insideRoot(dir,p)))
 if(!extending&&!context?.confirmLayout&&(last||!context?.fallback)&&sameRoots(roots,before))return null
 const parent=context?.choice??last?.anchor
 const anchor=parent?packRoots(home,Object.fromEntries(keys.map(k=>[k,parent]))).workspace:null
 const linked=last&&same(last.roots.workspace,roots.workspace)
 // 无宿主的显式分设只能保留已有实例见证，不能擦除后再认新实例。
 const pins={...(linked?last.pins:{}),...Object.fromEntries((hierarchyOf(roots)??[]).filter(x=>x.pin).map(x=>[x.name,x.pin]))}
 const data={schema:2,scope:context?.scope??null,owner:last?.owner??context?.owner??null,pins,
  previous:last?.digest??null,anchor:anchor||null,
  before:last||context?.fallback?null:packRoots(home,before,parent),roots:packRoots(home,roots,parent)}
 data.hash=sha(JSON.stringify(data))
 return [filename(home,(last?.n??0)+1),Buffer.from(JSON.stringify(data))]
}
