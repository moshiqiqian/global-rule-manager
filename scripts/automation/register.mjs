import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {taskRoot,ledgerPath,ledgerInfo,readLedger} from './ledger.mjs'
import {center,desktop,product,work,check} from '../transfer/snapshot.mjs'
import {ordinary,sha} from '../engine/roots.mjs'
import {requiredSchedule} from './dependencies.mjs'
import {matchesPeriod,tasks,status,note,uniqueLine} from './tasks.mjs'
import {scheduledArgs,taskSpec} from './windows-schedule.mjs'
export function registration(id,list,exists=fs.existsSync){
 check(Object.hasOwn(tasks,id),'只接受本机任务')
 const [name,defaultTime]=tasks[id]
 if(list.some(x=>x.id===id&&x.state))return {id,skip:'保留已有注册'}
 if(taskRoot(desktop)||id==='summary')return {id,skip:'需按当前任务根另核接入、依赖及权限，不自动注册'}
 const spec=taskSpec(),dir=path.join(desktop,work)
 const mem=id==='memory',mail=id==='thesis'
 const entry=mail?path.join(desktop,'本地资料库',product,'自动任务/运行端快照/reminder.py'):mem?path.join(spec.workingDirectory,'scripts/daily-memory.mjs'):path.join(dir,'run.mjs')
 const deps=mail?[entry,path.join(path.dirname(entry),'secret.env'),path.join(desktop,'smun/毕设时间表/毕设提醒表.csv')]:mem?[entry,path.join(center,'global/routes.json'),path.join(center,'global/management.json')]:['run','calendar','core','fixes','ledger','narrative','quotes','render'].map(n=>path.join(dir,n+'.mjs')).concat(path.join(dir,'tmc.py'))
 const missing=deps.filter(f=>!exists(f))
 const review=mail?'发信权限、Python、发信历史与邮箱配置':mem?'管理身份、范围和旧任务兼容':'工作网络、账号、日历、工作底稿、数据源和连接参数'
 return {id,name,time:exists===fs.existsSync?requiredSchedule(id,center)||defaultTime:defaultTime,entry,missing,review}
}
const q=s=>"'"+s.replaceAll("'","''")+"'"
function approved(id){
 const text=readLedger(desktop),st=ledgerInfo(desktop)
 const f=path.join(center,'state/transfer/tasks/schedule.json')
 const bytes=fs.existsSync(f)?ordinary(f):null
 const time=requiredSchedule(id,center)||tasks[id][1]
 const line=uniqueLine(text.toString(),id,tasks[id][0])
 check(matchesPeriod(id,line.period,time),'T01 周期或完整时刻与核准计划不一致')
 return JSON.stringify([st.dev.toString(),st.ino.toString(),sha(text),bytes&&sha(bytes),time])
}
export function register(id,apply,confirmed){
 check(Object.hasOwn(tasks,id),'未知任务')
 const marker=path.join(center,'state/register',id+'.pending')
 const before=apply&&confirmed&&id!=='summary'&&!taskRoot(desktop)?approved(id):null
 const first=status()
 if(fs.existsSync(marker))throw Error('已请求待核，须独立核查登记与回执，禁止重复请求')
 const plan=registration(id,first)
 if(!apply&&!plan.skip){
  try{approved(id);return {...plan,ledgerMatched:true,applied:false}}
  catch(e){return {...plan,ledgerMatched:false,applied:false,blocked:e.message}}
 }
 if(plan.skip)return plan
 check(confirmed&&!plan.missing.length&&ledgerInfo(desktop,true),'缺依赖、清单或授权')
 const {entry,name,time}=plan
 check(JSON.parse(before)[4]===time,'核验期间计划已变化')
 const spec=taskSpec(),mail=id==='thesis'
 if(!mail&&id!=='memory')check(!/app_token\s*:\s*['"]['"]/.test(fs.readFileSync(path.join(desktop,work,'ledger.mjs'),'utf8')),'业务连接待配置')
 const exe=mail?execFileSync('where.exe',['pythonw.exe'],{encoding:'utf8'}).split(/\r?\n/)[0]:spec.executable
 if(mail)check(process.env.KEEPER_PYTHONW&&path.isAbsolute(exe)&&path.relative(exe,process.env.KEEPER_PYTHONW)===''&&
  fs.realpathSync.native(exe)===fs.realpathSync.native(process.env.KEEPER_PYTHONW),'提醒解释器未核准')
 const args=mail?'-B "'+entry+'"':scheduledArgs(entry,id)
 const minutes={memory:120,daily:240,weekly:175,thesis:10}[id]
 const [,,ledgerHash,scheduleHash]=JSON.parse(before)
 const scheduleFile=path.join(center,'state/transfer/tasks/schedule.json')
 const code=[
 "$ErrorActionPreference='Stop';if([TimeZoneInfo]::Local.Id -ne 'China Standard Time'){throw 'timezone'}",
 "$a=New-ScheduledTaskAction -Execute "+q(exe)+" -Argument "+q(args)+" -WorkingDirectory "+q(id==='memory'?spec.workingDirectory:path.dirname(entry)),
 "$t=@("+time.split(',').map(t=>'New-ScheduledTaskTrigger -Daily -At '+q(t)).join(';')+")",
 "$s=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes "+minutes+")"+(mail?'':' -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)'),
 "$p=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited",
 "$handles=@();try { $paths=@("+q(ledgerPath(desktop))+(scheduleHash?","+q(scheduleFile):"")+");$hashes=@("+q(ledgerHash)+(scheduleHash?","+q(scheduleHash):"")+")",
 "for($i=0;$i -lt $paths.Count;$i++){ $h=[IO.File]::Open($paths[$i],'Open','Read','Read');$handles+=$h; if((Get-FileHash -InputStream $h -Algorithm SHA256).Hash -ne $hashes[$i]){throw 'approval changed'} }",
 scheduleHash?"$null=$null":"if(Test-Path -LiteralPath "+q(scheduleFile)+"){throw 'new schedule'}",
 "Register-ScheduledTask -TaskPath '\\' -TaskName "+q(name)+" -Action $a -Trigger $t -Settings $s -Principal $p | Out-Null } finally { foreach($h in $handles){$h.Dispose()} }"
 ].join(';')
 const absent=list=>{
  const v=list.filter(x=>x.id===id)
  check(v.length===1&&v[0].matches===0&&!v[0].state&&!v[0].observed,'存在登记或映射冲突')
 }
 absent(first)
 const verify=()=>{
  const now=status()
  absent(now)
  check(JSON.stringify(registration(id,now))===JSON.stringify(plan)&&approved(id)===before,'登记依据发生变化')
 }
 verify()
 fs.mkdirSync(path.dirname(marker),{recursive:true})
 const intent=JSON.stringify({id,time,stamp:sha(before)})
 fs.writeFileSync(marker,intent,{flag:'wx',mode:0o600})
 const release=()=>{
  check(ordinary(marker).toString()===intent,'待核记录已变化')
  fs.unlinkSync(marker)
 }
 try{verify()}catch(e){release();throw e}
 try{
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')])
  const row=status().find(x=>x.id===id)
  check(approved(id)===before&&row?.verified&&row.matches===1&&!row.issues.length&&row.time===time&&row.state==='Ready','登记结果不完整')
  note(ledgerPath(desktop),row,'恢复登记')
  release()
  return row
 }catch(e){throw Error('已请求待核，禁止自动重试。'+e.message)}
}
