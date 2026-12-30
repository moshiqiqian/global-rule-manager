import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {hash} from '../engine/core.mjs'
import {check,work,ledger} from '../transfer/snapshot.mjs'
import {ledgerPath,readLedger} from './ledger.mjs'
import {tasks,verifiedAction} from './tasks.mjs'
import {scheduledArgs} from './windows-schedule.mjs'

const windows=Object.keys(tasks).filter(id=>id!=='summary') // 原四项切换模板不接管总结
const limits={daily:'daily',weekly:'weekly',memory:'memory'}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const ps=(script,params)=>{
 const code="$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;$p=$env:KEEPER_ACTION|ConvertFrom-Json;"+script
 return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,env:{...process.env,KEEPER_ACTION:JSON.stringify(params)}}).trim()
}
export const scheduler={
 read(id){
  check(windows.includes(id),'unknown task')
  return JSON.parse(ps(String.raw`
$t=Get-ScheduledTask -TaskPath '\' -TaskName $p.name
if($t.Actions.Count -ne 1 -or $t.Settings.MultipleInstances -ne 'IgnoreNew'){throw 'unsafe action'}
$a=$t.Actions[0]
[ordered]@{exe=$a.Execute;args=$a.Arguments;cwd=$a.WorkingDirectory;state=[string]$t.State;zone=[TimeZoneInfo]::Local.Id;triggers=($t.Triggers|ConvertTo-Json -Depth 5 -Compress)}|ConvertTo-Json -Compress`,{name:tasks[id][0]}))
 },
 write(id,action){
  check(windows.includes(id),'not a local scheduled task')
  ps(String.raw`
$t=Get-ScheduledTask -TaskPath '\' -TaskName $p.name
if($t.State -eq 'Running'){throw 'busy'}
$a=New-ScheduledTaskAction -Execute $p.exe -Argument $p.args -WorkingDirectory $p.cwd
Set-ScheduledTask -TaskPath '\' -TaskName $p.name -Action $a|Out-Null`,{name:tasks[id][0],...action})
 }
}
export function actionPlan(root,adapter=scheduler){
 const skill=path.join(root,'工作积累/skill/global-rule-manager'),daily=path.join(root,work)
 return windows.map(id=>{
  const old=adapter.read(id),mail=id==='thesis'
  check(old.zone==='China Standard Time'&&['Ready','Disabled'].includes(old.state)&&verifiedAction(id,old,path.dirname(root)),'未核实启动器 '+id)
  const entry=mail?path.join(root,'任务/毕设提醒/reminder.py'):id==='memory'?path.join(skill,'scripts/daily-memory.mjs'):path.join(daily,'run.mjs')
  check(fs.existsSync(entry),'缺执行代码 '+id)
  if(mail&&adapter===scheduler){
   const code=fs.readFileSync(entry,'utf8'),ref=code.match(/^HERE = Path\((".*")\)$/m)
   check(ref&&['sent.json','secret.env'].every(f=>fs.statSync(path.join(JSON.parse(ref[1]),f)).isFile()),'提醒历史或原端配置未核实')
  }
  const args=mail?'-B "'+entry+'"':scheduledArgs(entry,limits[id])
  return {id,old,entry,hash:hash(fs.readFileSync(entry)),next:{...old,args,cwd:path.dirname(entry)}}
 })
}
export function rollback(plan,adapter){
 for(const x of [...plan].reverse()){
  const actual=adapter.read(x.id)
  if(same(actual,x.old))continue
  check(same(actual,x.next),'回滚时计划已被其他人修改')
  adapter.write(x.id,x.old)
  check(same(adapter.read(x.id),x.old),'回滚核对失败')
 }
}
export function activate(root,plan,adapter,approval){
 check(typeof approval?.independentReview==='string'&&approval.independentReview.trim()&&['dependencies','idle','serverVerified','briefingVerified'].every(k=>approval[k]===true),'缺少独立通过或依赖核验')
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'备份/迁移校验.json')))
 check(manifest.length&&manifest.every(x=>x.rel===ledger?x.external&&x.src===ledgerPath(root)&&hash(readLedger(root))===x.original:hash(fs.readFileSync(x.src))===x.original&&hash(fs.readFileSync(path.join(root,x.rel)))===x.sha256),'迁移后原件或副本变化，重新核验')
 check(same(plan,actionPlan(root,adapter)),'计划已变更')
 const marker=path.join(root,'生效.json'),journal=path.join(root,'备份/调度切换.json')
 check(!fs.existsSync(marker)&&manifest.some(x=>x.rel===ledger),'已切换或缺 T01')
 fs.mkdirSync(path.dirname(journal),{recursive:true})
 fs.writeFileSync(journal,JSON.stringify(plan),{flag:'wx',mode:0o600})
 const done=[]
 try{
  for(const x of plan){
   check(same(adapter.read(x.id),x.old)&&x.hash===hash(fs.readFileSync(x.entry)),'执行前状态变化')
   done.push(x)
   adapter.write(x.id,x.next)
   check(same(adapter.read(x.id),x.next),'启动器回读失败')
  }
  fs.writeFileSync(marker,JSON.stringify({schema:1,at:new Date().toISOString(),review:approval.independentReview}),{flag:'wx'})
 }catch(e){
  rollback(done,adapter)
  fs.renameSync(journal,journal+'.failed-'+crypto.randomUUID())
  throw e
 }
}
export function revert(root,adapter){
 const plan=JSON.parse(fs.readFileSync(path.join(root,'备份/调度切换.json')))
 rollback(plan,adapter)
 const journal=path.join(root,'备份/调度切换.json')
 if(fs.existsSync(path.join(root,'生效.json')))fs.unlinkSync(path.join(root,'生效.json'))
 fs.renameSync(journal,journal+'.reverted-'+crypto.randomUUID())
}
