import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {worktree} from './layout-host.mjs'
import {localRequest} from './local-request.mjs'
import {sha,same,checked,ordinary,ensure,insideRoot,layouts,useEnvironment,approveLayout,bindingOf,standardRoots,keys} from './roots.mjs'

const projects=new Set(['综合','开发','质检','测试','杂活','调度'])
const field=(args,k)=>args.includes(k)?args[args.indexOf(k)+1]:null
function folderProof(workspace,w){
 return projects.has(w.name)&&same(w.dir,path.join(workspace,w.name))
}
function setup(command,args){
 const home=os.homedir(),selecting=['paths','init','recover'].includes(command)
 const parent=selecting?field(args,'--parent'):null
 if(selecting&&args.includes('--offline-codex')){
  ensure(parent&&!process.env.ORCA_AGENT_SESSION_ID&&!process.env.CODEX_THREAD_ID&&
   !args.some(k=>['--map','--associate','--rollback'].includes(k)),'仅限无宿主的显式 Codex 离线文件操作，不办理绑定')
 }else if(parent&&!process.env.ORCA_AGENT_SESSION_ID){
  throw Error('仅有父目录不能选择平台，当前身份与根待核。纯离线 Codex 文件准备需明确 --offline-codex')
 }
 const flag=k=>k==='workspace'?'--root':k==='backup'?'--backup-output':'--'+k
 const complete=selecting&&keys.every(k=>field(args,flag(k)))
 const explicit=!!parent||complete
 if(parent)checked(parent)
 // 缺少独立目录见证的旧版只接受与统一根完全相符或全部明示的映射。
 const explicitRoots=complete?Object.fromEntries(keys.map(k=>[k,checked(field(args,flag(k)))])):
  parent?standardRoots(parent):null
 const approved=(data,actor)=>{
  approveLayout(data,explicitRoots,actor)
  if(data&&!data.proof)ensure(command==='paths'&&process.env.ORCA_AGENT_SESSION_ID&&explicitRoots,
   '旧布局无目录身份，限当前项目在已核宿主中预演 paths 并明确选择完整根')
  return {selected:bindingOf(data),explicitRoots,confirmLayout:!!data&&!data.proof}
 }
 if(!process.env.ORCA_AGENT_SESSION_ID){
  if(!selecting){
   ensure(!process.env.OPENCODE_SESSION_ID,'OpenCode 不继承 CX 的身份、管理权限或历史绑定')
   const candidates=layouts(home)
   ensure(!candidates.length||(!process.env.CODEX_THREAD_ID&&candidates.length===1&&!candidates[0].scope),'缺少可核宿主或本机登记不唯一，禁止跨环境读取或更改')
   useEnvironment(approved(candidates[0]?.data))
   return
  }
  ensure(explicit||args.includes('--rollback'),'缺少当前会话宿主证据。候选为空，请明确 --parent 或完整分设，未使用其他环境配置')
  const all=layouts(home)
  if(!explicit){
   ensure(all.length===1&&!all[0].scope,'路径回退需唯一环境')
   useEnvironment({...approved(all[0].data),report:{basis:'本机配置回退'}})
   return
  }
  ensure(!all.some(x=>x.data.reconciled),'接续布局须从有宿主身份的原环境办理')
  const workspace=field(args,'--root')||path.join(parent,'codex')
  const options=all.filter(m=>same(m.data.roots.workspace,workspace)||parent&&m.data.anchor&&same(m.data.anchor,parent))
  ensure(options.length<=1,'显式根与多份配置重合，须核实位置')
  const selected=options[0]
  if(selected&&field(args,'--root'))ensure(same(workspace,selected.data.roots.workspace),'原环境与指定项目位置不一致，请按完整分设在独立环境预演')
  const scope=selected?.scope??(!selected&&all.length?sha('local\0'+workspace):null)
  const foreign=all.filter(m=>m!==selected).map(m=>m.data.roots)
  if(selected?.data.anchor&&parent)ensure(same(selected.data.anchor,parent),'当前环境总根不同，禁止覆盖')
  const fallback=scope&&!selected?(parent||path.dirname(workspace)):null
  useEnvironment({...approved(selected?.data),choice:parent||selected?.data.anchor,scope,foreign,privateScope:!!scope,fallback,report:{basis:'显式选择',parent,isolated:!!scope}})
  return
 }
 // 命令目录、Skill 位置和 worktree current 不能证明当前会话身份。
 const w=worktree()
 if(selecting&&field(args,'--root')&&same(field(args,'--root'),w.dir))throw Error('项目存放目录不可等于当前工作区。候选 '+w.dir+'，若是独立空白环境请选 --parent')
 const all=layouts(home)
 for(const {data} of all)if(data.reconciled){
  for(const dir of data.excluded)ensure(![w.dir,w.current,parent].some(x=>x&&insideRoot(dir,x)),'分裂历史中的其他工作区已隔离，禁止跨环境读取')
  if(Object.hasOwn(data.pins,w.name)&&!folderProof(data.roots.workspace,w))ensure(all.some(a=>!a.data.reconciled&&folderProof(a.data.roots.workspace,w)),'当前项目不在核准映射内')
 }
 const options=all.filter(({data:d,scope})=>folderProof(d.roots.workspace,w)||scope===w.owner||d.owner===w.owner||
   d.anchor&&same(d.anchor,w.dir))
 ensure(options.length<=1,'多份环境标记冲突，候选 '+options.map(x=>x.data.roots.workspace).join('、'))
 const chosen=options[0]
 const confirmed=approved(chosen?.data,w)
 let basis='当前会话与工作区登记',scope=chosen?.scope,choice=parent||chosen?.data.anchor,fallback
 if(chosen){
  const d=chosen.data
  if(d.owner)w.origin(d.anchor||d.roots.workspace,d.owner)
  if(confirmed.confirmLayout)ensure(folderProof(d.roots.workspace,w)&&
   [...Object.values(d.roots),...[...projects].map(n=>path.join(d.roots.workspace,n))].every(p=>fs.lstatSync(checked(p),{throwIfNoEntry:false})?.isDirectory()),
   '现有布局须由原项目独立核对且各目录在位，禁止根据名称重绑')
  // paths、tasks、安装和只读解析均先核对已登记的全部项目，不能只查当前项目。
  const rows=w.hierarchy(d.roots.workspace)
  for(const [name,pin] of Object.entries(d.pins??{}))ensure(pin&&rows.some(r=>r.name===name&&r.pin===pin),'已核项目缺失或已换实例 '+name)
  if(folderProof(d.roots.workspace,w)){
   ensure(rows.some(r=>r.pin===w.owner&&r.name===w.name),'当前项目与已登记实例冲突')
  }
  if(parent&&d.anchor&&!same(parent,d.anchor))throw Error('显式总根与当前项目绑定不同，已有入口冲突，候选 '+parent+'、'+d.anchor+'。请在目标环境单独预演')
  if(d.pins?.[w.name])ensure(d.pins[w.name]===w.owner,'项目设置或主工作区实例变化，保留原登记待核')
  if(parent&&folderProof(d.roots.workspace,w))ensure(!insideRoot(w.current,parent)&&!insideRoot(w.dir,parent),'禁止在子工作区或项目内套建项目')
  if(selecting&&field(args,'--root'))ensure(same(d.roots.workspace,field(args,'--root')),'不可单改在用项目根，须在目标环境重新预演')
  if(d.owner&&same(d.anchor||d.roots.workspace,w.dir))ensure(d.owner===w.owner,'工作区已换实例，须独立重核')
  if(d.owner===w.owner&&!folderProof(d.roots.workspace,w))ensure(d.anchor&&same(d.anchor,w.dir),'既有登记路径与宿主冲突，候选 '+w.dir+'、'+d.roots.workspace)
 }else{
  const marker=path.join(home,'Desktop','注意事项','全局规则管理','state','transfer','project-root.json')
  let legacy=false
  if(!all.some(m=>!m.scope)&&projects.has(w.name)&&fs.existsSync(marker)){
   const d=JSON.parse(ordinary(marker))
   legacy=d.schema===1&&typeof d.root==='string'&&folderProof(checked(d.root),w)
  }
  if(legacy)basis='当前会话与旧项目根标记'
  else{
   const candidate=parent||w.dir
   if(parent&&!same(parent,w.dir))ensure(!insideRoot(w.dir,parent),'禁止在已绑定工作区内再嵌套父目录')
   if(w.child)throw Error('子工作区没有独立根登记，不能嵌套项目。候选 '+w.dir)
   if(!explicit){
    ensure(!w.child&&!projects.has(w.name)&&!fs.readdirSync(w.dir).length,
     '无匹配根标记或当前工作区非空，不能推断归属。候选 '+w.dir+'，请核对 --parent')
   }
   choice=candidate
   if(!explicit||all.length){
    scope=w.owner
    fallback=candidate
    for(const {data} of all)for(const dir of Object.values(data.roots)){
     ensure(!insideRoot(dir,candidate)&&!insideRoot(candidate,dir),'候选与其他已登记环境重叠 '+candidate)
    }
   }
   basis='当前会话唯一空白工作区'
  }
 }
 const checkedHierarchy=workspace=>{
  const rows=w.hierarchy(workspace)
  const pins=chosen?.data.pins
  for(const row of rows)if(pins?.[row.name])ensure(row.pin===pins[row.name],'已核项目缺失或已换实例 '+row.name)
  return rows
 }
 const report={basis:explicit?'显式选择':basis,workspace:w.dir,parent:choice||null,
  evidence:w.proof,isolated:!!scope,host:'local'}
 report.projectRoot=w.dir;report.workspace=w.current;report.subworkspace=w.child
 if(chosen?.data.reconciled)report.basis='独立签署的本机接续，重核六项目和综合主管，原配置历史保留'
 if(confirmed.confirmLayout)report.basis='当前项目与显式全套位置相符，确认后仅追加本机目录见证，不变更原配置或权限'
 const guard=(roots,expected)=>{
  const next=worktree()
  if(chosen?.data.owner)next.origin(chosen.data.anchor||chosen.data.roots.workspace,chosen.data.owner)
  ensure(next.proof===w.proof&&(!expected||JSON.stringify(next.hierarchy(roots.workspace))===JSON.stringify(expected)),'预演后宿主绑定变化，保全资料待核')
 }
 const foreign=all.filter(m=>m.scope!==scope&&!(m.scope==null&&scope==null)).map(m=>m.data.roots)
 useEnvironment({...confirmed,actor:w,excluded:all.flatMap(m=>m.data.excluded??[]),scope,choice,fallback,hierarchy:checkedHierarchy,privateScope:!!scope,foreign,report,guard,
  owner:choice&&same(choice,w.dir)?w.owner:null})
}

// 一次进程只选择一次环境。只读校验 ZIP 不依赖宿主或用户目录。
const entry=process.argv[1]?.endsWith('.mjs')&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])
const here=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const localRead=entry&&path.relative(here,entry)==='resolve-rules.mjs'&&localRequest(process.argv.slice(2),entry)
if(entry&&insideRoot(here,entry)){
 const name=path.relative(here,entry).split(path.sep).join('/')
 const keeper=name==='keeper.mjs',cmd=keeper?process.argv[2]:name
 try{
  if(keeper&&cmd==='platform')useEnvironment({verify:true})
  else if(process.env.OPENCODE_SESSION_ID||process.env.ANTIGRAVITY_SESSION_ID||process.env.ANTIGRAVITY_CONVERSATION_ID||
   process.argv.slice(2).some((x,i,a)=>/^--platform=(opencode|antigravity)$/i.test(x)||
    x==='--platform'&&/^(opencode|antigravity)$/i.test(a[i+1]))||
   (keeper&&process.argv.slice(3).some(x=>/^--platform(?:=|$)/.test(x))))
   throw Error('平台来源待核，缺少宿主证据，不办理 Codex 操作。请用 keeper.mjs platform status 核实当前接入')
  else if(cmd==='verify'||cmd==='prepare'&&process.argv.slice(3).includes('--from'))useEnvironment({verify:true})
  else if(!localRead&&(!['handover','plan','switch','stage','revert'].includes(cmd)||layouts(os.homedir()).length))setup(cmd,process.argv.slice(3))
 }catch(e){
  console.error('环境待核，未自动套用其他布局。'+e.message)
  process.exit(1)
 }
}
