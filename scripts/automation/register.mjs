import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {ledgerPath,ledgerInfo} from './ledger.mjs'
import {center,desktop,product,work,check} from '../transfer/snapshot.mjs'
import {requiredSchedule} from './dependencies.mjs'
import {tasks,status,note} from './tasks.mjs'
import {scheduledArgs,taskSpec} from './windows-schedule.mjs'
export function registration(id,list,exists=fs.existsSync){
 check(Object.hasOwn(tasks,id),'只接受本机任务')
 const [name,defaultTime]=tasks[id]
 if(list.some(x=>x.id===id&&x.state))return {id,skip:'保留已有注册'}
 const spec=taskSpec(),dir=path.join(desktop,work)
 const mem=id==='memory',mail=id==='thesis'
 const entry=mail?path.join(desktop,'本地资料库',product,'自动任务/运行端快照/reminder.py'):mem?path.join(spec.workingDirectory,'scripts/daily-memory.mjs'):path.join(dir,'run.mjs')
 const deps=mail?[entry,path.join(path.dirname(entry),'secret.env'),path.join(desktop,'smun/毕设时间表/毕设提醒表.csv')]:mem?[entry,path.join(center,'global/routes.json'),path.join(center,'global/management.json')]:['run','calendar','core','fixes','ledger','narrative','quotes','render'].map(n=>path.join(dir,n+'.mjs')).concat(path.join(dir,'tmc.py'))
 const missing=deps.filter(f=>!exists(f))
 const review=mail?'发信权限、Python、发信历史与邮箱配置':mem?'管理身份、范围和旧任务兼容':'工作网络、账号、日历、工作底稿、数据源和连接参数'
 return {id,name,time:exists===fs.existsSync?requiredSchedule(id,center)||defaultTime:defaultTime,entry,missing,review}
}
const q=s=>"'"+s.replaceAll("'","''")+"'"
export function register(id,apply,confirmed){
 const plan=registration(id,status())
 if(!apply||plan.skip)return plan
 check(confirmed&&!plan.missing.length&&ledgerInfo(desktop,true),'缺依赖、清单或授权')
 const {entry,name,time}=plan
 const spec=taskSpec(),mail=id==='thesis'
 if(!mail&&id!=='memory')check(!/app_token\s*:\s*['"]['"]/.test(fs.readFileSync(path.join(desktop,work,'ledger.mjs'),'utf8')),'业务连接待配置')
 const exe=mail?execFileSync('where.exe',['pythonw.exe'],{encoding:'utf8'}).split(/\r?\n/)[0]:spec.executable
 const args=mail?'-B "'+entry+'"':scheduledArgs(entry,id)
 const minutes={memory:120,daily:240,weekly:175,thesis:10}[id]
 const code=[
 "$ErrorActionPreference='Stop';if([TimeZoneInfo]::Local.Id -ne 'China Standard Time'){throw 'timezone'}",
 "$a=New-ScheduledTaskAction -Execute "+q(exe)+" -Argument "+q(args)+" -WorkingDirectory "+q(path.dirname(entry)),
 "$t=@("+time.split(',').map(t=>'New-ScheduledTaskTrigger -Daily -At '+q(t)).join(';')+")",
 "$s=New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes "+minutes+")"+(mail?'':' -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 15)'),
 "$p=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited",
 "Register-ScheduledTask -TaskPath '\\' -TaskName "+q(name)+" -Action $a -Trigger $t -Settings $s -Principal $p | Out-Null"
 ].join(';')
 execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')])
 const row=status().find(x=>x.id===id)
 note(ledgerPath(desktop),row,'恢复登记')
 return row
}
