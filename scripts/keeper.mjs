import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
const [command,...args]=process.argv.slice(2)
const main=process.argv[1]&&fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url)
// Choose the native boundary before loading any module that resolves a saved layout.
const hostedInit=command==='init'&&!args.includes('--offline-codex')&&
 (args.includes('--roles')||args.includes('--native')||args.includes('--binding-only')||
  args.includes('--manager')||args.includes('--workspace')||args.includes('--platform')||
  !args.includes('--parent')&&!!(process.env.ORCA_AGENT_SESSION_ID||process.env.ANTIGRAVITY_CONVERSATION_ID||
   process.env.ANTIGRAVITY_SESSION_ID||process.env.OPENCODE_SESSION_ID))
if(main&&(command==='platform'||hostedInit)){
 try{
  const {platformCommand}=await import('./transfer/platform-command.mjs')
  console.log(JSON.stringify(await platformCommand(hostedInit?['init','--hosted',...args]:args),null,2))
 }catch(e){console.error(e.message);process.exitCode=1}
}else if(main){
const {sourceOptions}=await import('./transfer/material-scope.mjs')
let input
try{input=sourceOptions(command,args)}catch(e){console.error(e.message);process.exit(1)}
await import('./engine/entry-scope.mjs')
const {configured,checked,ordinary}=await import('./engine/roots.mjs')
const {desktop,product,verify,check,home,inventory}=await import('./transfer/snapshot.mjs')
const {actionPlan,scheduler,activate,revert}=await import('./automation/cutover.mjs')
const {resume,linkRecords,stage}=await import('./transfer/archive.mjs')
const {context}=await import('./transfer/restore.mjs')
const {update,lookup,trainingPlan,record,readRows}=await import('./transfer/dispatch.mjs')
const {introduce}=await import('./transfer/brief.mjs')
const {linkLedger}=await import('./automation/ledger.mjs')
const {register}=await import('./automation/register.mjs')
const {report,manage}=await import('./automation/tasks.mjs')
const option=k=>{const i=args.indexOf('--'+k);if(i>=0){check(args[i+1]&&!args[i+1].startsWith('--'),'缺少 '+k);return args[i+1]}}
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const evidence=()=>option('evidence')?read(option('evidence')):{}
const print=x=>console.log(JSON.stringify(x,null,2))
try{
 check(!args.includes('--owner')&&!args.includes('--recover')&&(!args.includes('--version')||command==='brief'),'参数不适用')
 if(['init','prepare','local-backup','recover','paths','offline-revoke'].includes(command)||command==='verify'&&
  (/\.zip$/i.test(input)||fs.lstatSync(checked(path.resolve(input)),{throwIfNoEntry:false})?.isDirectory())){
  const {offline}=await import('./transfer/offline.mjs')
  print(offline(command,option,args))
 }else switch(command){
 case 'handover':{
  check(args.length===4&&option('file')&&option('parent'),'同机交接仅支持 --file 与 --parent 预演')
  const {handover}=await import('./transfer/handover.mjs')
  print(handover(input,option('parent')).preview)
  break
 }
 case 'stage':case 'plan':case 'switch':case 'revert':{
  const root=path.join(home,'Desktop',product)
  if(command==='plan'){print(actionPlan(root));break}
  check(args.includes('--approved-cutover'),'未确认独立通过及切换授权')
  if(command==='stage')print(stage({sessionRows:inventory(),reminder:option('reminder')}))
  if(command==='switch'){
   const approval=read(option('approval'))
   check(approval.archivesVerified===true&&approval.backupVerified===true&&approval.referencesVerified===true,'归档、备份或引用未通过')
   activate(root,read(option('plan')),scheduler,approval)
   print({active:root})
  }
  if(command==='revert'){revert(root,scheduler);print({restored:true})}
  break
 }
 case 'records':print((await import('./transfer/records.mjs')).records(args));break
 case 'resume':{
  if(configured(home)){
   const {records}=await import('./transfer/records.mjs')
   const view=records()
   if(!view.bound||!view.desktopCandidates){
    print({...view,mode:'unavailable',reason:'本端无已绑定截断包，静态记录不能原生导入，旧档须另核映射'})
    break
   }
   const data=resume(option('choice'),view.folder)
   check(records().token===view.token,'恢复期间记录来源变化，保留独立副本待核')
   print(data)
  }else print(resume(option('choice')))
  break
 }
 case 'link-archives':{
  check(args.includes('--approved-cutover'),'仅独立通过后按授权关联归档')
  print(linkRecords(path.join(home,'Desktop',product),option('storage')??configured(home)?.history,option('copy-to')));break
 }
 case 'coordinate':{
  if(!args.length)print((await import('./transfer/coordination.mjs')).coordinationPlan())
  else if(args[0]==='--helpers')print((await import('./transfer/helper-plan.mjs')).helperPreview(args))
  else print((await import('./transfer/coordination-ledger.mjs')).coordinateLocal(args))
  break
 }
 case 'find':print(lookup(readRows(),args[0],args[1],option('project')));break
 case 'roster':check(args.includes('--confirmed'),'请核对名册维护范围');print(update());break
 case 'training':{
  const actor=process.env.ORCA_AGENT_SESSION_ID
  if(!readRows().length){print('待初始化，请核实后执行 roster --confirmed');break}
  let plan
  update(rows=>{plan=trainingPlan(rows,actor,args[0])})
  print(plan);break
 }
 case 'evidence':{
  check(args.includes('--confirmed')&&args.slice(0,4).every(a=>!a.startsWith('--')),'只登记已核实的证据')
  print(update(rows=>record(rows,process.env.ORCA_AGENT_SESSION_ID,...args.slice(0,3),['已通过','待补训'].includes(args[2])?read(args[3]):args[3])));break
 }
 case 'brief':{
  const change=option('changes')
  print(introduce(args[0],{version:option('version'),deliver:args.includes('--send')&&args.includes('--confirmed'),adopt:args.includes('--adopt')&&args.includes('--confirmed'),change:change?read(change):{}}));break
 }
 case 'ledger-link':
  check(args.includes('--confirmed'),'须确认仅修复已核验的 T01 兼容入口')
  check(linkLedger(desktop),'缺 T01 正本')
  print({linked:true});break
 case 'register':print(register(args[0],args.includes('--apply'),args.includes('--confirmed')));break
 case 'tasks':{
  const r=await report(evidence()),id=args[0]?.startsWith('--')?null:args[0],end=option('endpoint')
  if(id||end)r.list=r.list.filter(d=>(!id||id===d.id)&&(!end||end===d.endpoint))
  print(r);break
 }
 case 'task':print(manage(args[0],args[1],args.includes('--confirmed')));break
 case 'context':print((await import('./transfer/offline.mjs')).offlineContext()??context());break
 case 'verify':{
  check(!option('include'),'附加根不适用于普通快照')
  const s=JSON.parse(ordinary(path.resolve(input)));print({files:verify(s).size,sha256:s.sha256,sessions:s.body.sessions.length,missing:s.body.missing,skipped:s.body.skipped});break
 }
 default:throw Error('paths | prepare [--from DIR --output DIR] | local-backup | verify FILE_OR_DIR | init --blank | recover --file FILE_OR_DIR [--include ROOTS] [--plan FILE] [--associate FILE | --map FILE | --undo RECEIPT] | offline-revoke | coordinate [--helpers [--file FILE] | --file FILE | --resume ORDER [--project PROJECT] [--event FILE | --amend FILE]] | context | records | resume | tasks | task ID run/enable/disable/sync --confirmed')
 }
}catch(e){console.error(e.message);process.exitCode=1}
}
