import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import {collect} from './transfer/collect.mjs'
import {cloud,gh} from './transfer/cloud.mjs'
import {desktop,product,verify,check,home} from './transfer/snapshot.mjs'
import {actionPlan,scheduler,activate,revert} from './automation/cutover.mjs'
import {inventory} from './transfer/snapshot.mjs'
import {resume,linkRecords,stage} from './transfer/archive.mjs'
import {chooseSource} from './transfer/bootstrap.mjs'
import {restore,context} from './transfer/restore.mjs'
import {update,lookup,trainingPlan,record,readRows} from './transfer/dispatch.mjs'
import {introduce} from './transfer/brief.mjs'
import {linkLedger} from './automation/ledger.mjs'
import {register} from './automation/register.mjs'
import {report,manage,status,schedule} from './automation/tasks.mjs'
const [command,...args]=process.argv.slice(2)
const option=k=>{const i=args.indexOf('--'+k);if(i>=0){check(args[i+1]&&!args[i+1].startsWith('--'),'缺少 '+k);return args[i+1]}}
const vault=path.join(desktop,'本地资料库',product)
const remote=()=>cloud(option('owner')||gh('user')?.login)
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const evidence=()=>option('evidence')?read(option('evidence')):{}
const print=x=>console.log(JSON.stringify(x,null,2))
if(process.argv[1]&&fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url))try{
 switch(command){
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
 case 'resume':print(resume(option('choice')));break
 case 'link-archives':{
  check(args.includes('--approved-cutover'),'仅独立通过后按授权关联归档')
  print(linkRecords(path.join(home,'Desktop',product),option('storage'),option('copy-to')));break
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
 case 'tasks':print(await report(evidence()));break
 case 'task':print(manage(args[0],args[1],args.includes('--confirmed')));break
 case 'context':print(context());break
 case 'verify':{
  const s=read(args[0]);print({files:verify(s).size,sha256:s.sha256,sessions:s.body.sessions.length,missing:s.body.missing,skipped:s.body.skipped});break
 }
 case 'export':case 'backup':{
  if(command==='backup')check(args.includes('--confirmed'),'仅在用户明确要求备份时上传')
  const s=collect(schedule(status().map(r=>({...r,checked:new Date().toISOString()})),evidence()),path.join(vault,'自动任务/运行端快照'))
  const file=option('out')||path.join(vault,'versions',s.body.time.replace(/[.:]/g,'')+'.json')
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,JSON.stringify(s),{flag:'wx',mode:0o600})
  const files=verify(read(file)).size
  print({file,files,sha256:s.sha256,sessions:s.body.sessions.length,missing:s.body.missing,skipped:s.body.skipped})
  if(command==='backup')print(remote().put(s))
  break
 }
 case 'init':{
  const file=option('file'),recover=option('recover')
  const s=chooseSource({blank:args.includes('--blank'),file,read,remote,version:option('version')})
  print(restore(s,{apply:args.includes('--apply'),root:option('root'),recover:recover?read(recover):{}}));break
 }
 default:throw Error('tasks | task ID run/enable/disable/sync --confirmed | export | backup --confirmed | verify FILE | resume [--choice NAME] | init [--blank | --file FILE | --version NAME] [--root DIR] [--apply] | context')
 }
}catch(e){console.error(e.message);process.exitCode=1}
