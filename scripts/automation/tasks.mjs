import {createHash,randomUUID} from 'node:crypto'
import {taskClass} from './platform-tasks.mjs'
import {scheduledArgs,taskSpec} from './windows-schedule.mjs'
import {jobs} from './catalog.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {taskRoot,programRoot,ledgerPath,ledgerInfo,readLedger,replaceLedger} from './ledger.mjs'
import {checked,ordinary} from '../engine/roots.mjs'
import {desktop,work,check} from '../transfer/snapshot.mjs'
export const tasks={
 daily:['工作记录-每日21点更新','21:00','run.mjs','daily'],
 weekly:['工作记录-最后工作日18点周报','18:00','run.mjs','weekly'],
 memory:['全局规则管理-每日零点记忆巩固','00:00','daily-memory.mjs',''],
 summary:['全局规则管理-每日经验总结','00:10','experience-summary.mjs','--write'],
 thesis:['ThesisReminder','08:30,12:00,20:00','reminder.py','']
}
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;"+code,'utf16le').toString('base64')],{encoding:'utf8'}).trim()
function sameObject(file,expected,dir=false){
 try{
  if(typeof file!=='string'||!path.isAbsolute(file)||file.split(/[\\/]/).some(s=>s==='.'||s==='..')||
   path.relative(file,expected)!=='')return false
  const a=fs.statSync(file,{bigint:true}),b=fs.statSync(expected,{bigint:true})
  return (dir?a.isDirectory():a.isFile())&&a.ino>0n&&a.dev===b.dev&&a.ino===b.ino&&
   path.relative(fs.realpathSync.native(file),fs.realpathSync.native(expected))===''
 }catch{return false}
}
function summaryAction(r,spec){
 const root=spec.workingDirectory,entry=path.join(root,'scripts/briefing/experience-summary.mjs')
 if(r.count!==1||typeof r.args!=='string')return false
 try{checked(entry)}catch{return false}
 if(sameObject(r.exe,process.execPath)){
  const direct=/^(?:--no-warnings )?"([^"\r\n]+)" --write(?![\s\S])/.exec(r.args)
  return !!direct&&sameObject(direct[1],entry)&&[root,path.dirname(entry)].some(d=>sameObject(r.cwd,d,true))
 }
 if(!sameObject(r.exe,spec.executable)||!sameObject(r.cwd,root,true))return false
 // 只比较已知字面量，绝不执行、展开或转义传入文本。
 const match=/^-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command "\$ErrorActionPreference='Stop'; & '([^'"\r\n]+)' --no-warnings '([^'"\r\n]+)' --write; exit \$LASTEXITCODE"(?![\s\S])/.exec(r.args)
 return !!match&&sameObject(match[1],process.execPath)&&sameObject(match[2],entry)
}
export function verifiedAction(id,r,desk=desktop){
 const spec=taskSpec(),mail=id==='thesis',mem=id==='memory'
 const root=taskRoot(desk)
 if(root&&(id==='summary'||mem)){
  try{if(!sameObject(spec.workingDirectory,programRoot(desk),true))return false}
  catch{return false}
 }
 if(id==='summary'){
  if(!summaryAction(r,spec))return false
  try{return !root||fs.lstatSync(path.join(spec.workingDirectory,'scripts/briefing/experience-summary.mjs')).nlink===1}catch{return false}
 }
 const entry=root?(mem?path.join(spec.workingDirectory,'scripts/daily-memory.mjs'):path.join(root,'active',id,mail?'reminder.py':'run.mjs')):mem?path.join(desk,'工作积累/skill/global-rule-manager/scripts/daily-memory.mjs'):
  mail?path.basename(desk)==='工作区与记忆管家'?path.join(desk,'任务/毕设提醒/reminder.py'):(process.env.KEEPER_REMINDER||path.join(desk,'本地资料库/工作区与记忆管家/自动任务/运行端快照/reminder.py')):
  path.join(desk,work,'run.mjs')
 // 新根的调度路径只接受实际 Skill 或受管 active；旧桌面只用于无布局兼容。
 if(root){
  try{
   const st=fs.lstatSync(checked(entry))
   if(!st.isFile()||st.nlink!==1)return false
  }catch{return false}
 }
 const same=(a,b)=>typeof a==='string'&&path.isAbsolute(a)&&!a.split(/[\\/]/).some(k=>k==='.'||k==='..')&&path.relative(b,a)===''
 if(!same(r.cwd,path.dirname(entry))&&!(mem&&same(r.cwd,path.dirname(path.dirname(entry)))))return false
 if(r.count!==undefined&&r.count!==1)return false
 if(mail)return path.isAbsolute(entry)&&path.basename(entry)==='reminder.py'&&
  !!process.env.KEEPER_PYTHONW&&path.isAbsolute(process.env.KEEPER_PYTHONW)&&same(r.exe,process.env.KEEPER_PYTHONW)&&r.args==='-B "'+entry+'"'
 if(same(r.exe,spec.executable))return r.args===scheduledArgs(entry,id)
 if(!same(r.exe,process.execPath))return false
 const mode=mem?'':' '+id
 return ['"'+entry+'"',...(!/\s/.test(entry)?[entry]:[])].some(arg=>[arg+mode,'--no-warnings '+arg+mode].includes(r.args))
}
// 不按模糊任务名、脚本文件名或状态推断归属。动态标识仅用于盘点。
// 稳定标记只用于盘点。固定动作还需根路径、准确名称和完整入口。
const stableId=/^[a-z][a-z0-9_-]{0,39}(?![\s\S])/
function rootMatch(r,id,name){
 return r.name===name&&r.taskPath==='\\'&&(!('TaskPath' in r)||r.TaskPath===r.taskPath)&&
  r.endpoint==='windows'&&r.invalidMarker!==true&&
  (r.managed===true?r.id===id:r.managed===false&&r.id==null)&&
  (r.taskId==null||r.taskId===id)
}
function deployments(rows,known){
 const byId=new Map()
 for(const r of rows){
  if(r.managed!==true||r.endpoint&&r.endpoint!=='windows')continue
  const id=r.id??r.taskId
  check(typeof id==='string'&&stableId.test(id)&&(!r.taskId||r.taskId===id),'受管计划标识待核')
  const group=byId.get(id)||[]
  byId.set(id,[...group,r])
 }
 for(const [id,items] of byId){
  const base=known.find(x=>x.id===id)
  if(base&&items.every(r=>rootMatch(r,id,base.name)))continue
  const conflict=items.length!==1||!!base?.matches||items.some(r=>r.name&&rows.some(z=>z!==r&&z.name===r.name))
  const state=items.some(r=>r.state==='Running')?'Running':items[0].state
  const d={id,endpoint:'windows',host:'Windows',matches:conflict?Math.max(2,items.length):1,verified:false,
   taskPath:items.length===1?items[0].taskPath:null,taskPaths:[...new Set([...(base?.taskPaths||[]),...items.map(r=>r.taskPath)].filter(Boolean))],state,observed:true,issues:[conflict?'映射不唯一':'仅运行端证据，须核入口与计划']}
  if(base)Object.assign(base,d)
  else known.push(d)
 }
 return known
}
// 同一清单只解析一次。显示名用于核对和有限旧行映射，不能覆盖同端稳定标识。
export function ledgerRows(text,extra){
 const defs=jobs.map(([label,,id])=>({id,endpoint:Object.hasOwn(tasks,id)?'windows':id==='briefing'?'codex':'cron',
  names:[label,tasks[id]?.[0]].filter(Boolean)}))
 if(extra&&!defs.some(d=>d.names.includes(extra)))defs.push({id:'legacy',endpoint:'windows',names:[extra]})
 const groups=new Map(),unknown=[]
 const group=k=>{
  if(!groups.has(k))groups.set(k,{rows:[],issues:[]})
  return groups.get(k)
 }
 for(const [index,line] of text.split('\n').entries()){
  const s=line.trim()
  if(!s.startsWith('|'))continue
  const [name,period='',raw='',side='']=s.split('|').slice(1).map(x=>x.trim())
  const id=raw.toLowerCase(),endpoint=side.toLowerCase()
  if((!name||/^(任务(名称)?|[-:]+|编号)$/.test(name))&&!defs.some(d=>d.id===id)&&!['windows','cron','codex'].includes(endpoint))continue
  const names=defs.filter(d=>d.names.includes(name))
  const stable=stableId.test(raw)&&['windows','cron','codex'].includes(side)
  const old=!side&&(!raw||/^(手工|备注)(?:\s|[:：])/.test(raw))
  const key=stable?raw:old&&names.length===1?names[0].id:null
  if(!key){
   unknown.push(line)
   for(const d of defs)if(names.includes(d)||d.id===id)group(d.endpoint+'/'+d.id).issues.push('T01 标识或端别不明确')
   continue
  }
  const end=stable?side:names[0].endpoint,k=end+'/'+key,g=group(k)
  g.rows.push({index,name,period,id:key,endpoint:end})
  if(!name||!period)g.issues.push('T01 行不完整')
  const def=defs.find(d=>d.id===key&&d.endpoint===end)
  if(def&&!def.names.includes(name))g.issues.push('标识与任务名不符')
  for(const d of names)if(d.endpoint===end&&d.id!==key){
   group(end+'/'+d.id).issues.push('T01 同名异号')
   g.issues.push('T01 同名异号')
  }
 }
 for(const g of groups.values()){
  if(g.rows.length>1)g.issues.push('T01 重复')
  g.issues=[...new Set(g.issues)]
 }
 return {groups,unknown}
}
export function matchesPeriod(id,period,time){
 if(!Object.hasOwn(tasks,id)||!time||!period||typeof time!=='string')return false
 const list=time.split(',')
 if(list.length!==tasks[id][1].split(',').length||new Set(list).size!==list.length||
    list.some(v=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))return false
 const clock=list.join('、')
 const def=jobs.find(x=>x[2]===id)[1].replace(tasks[id][1].replaceAll(',','、'),clock)
 return [def,def.replace(/^Windows /,''),'每天 '+clock,'Windows 每天 '+clock].includes(period)
}
export function uniqueLine(text,id,name){
 const g=ledgerRows(text,name).groups.get('windows/'+id)
 check(g?.rows.length===1&&!g.issues.length,'T01 缺行、重复或标识冲突，保留原件待核')
 return g.rows[0]
}
export function audit(rows,text,desk=desktop){
 const {groups}=ledgerRows(text)
 const known=Object.entries(tasks).map(([id,[name,time,file,mode]])=>{
  const named=rows.filter(r=>typeof r.name==='string'&&r.name.toLowerCase()===name.toLowerCase())
  const a=named.filter(r=>rootMatch(r,id,name)),r=a[0]||{}
  const unique=a.length===1&&named.length===1&&rows.every(x=>x===r||x.id!==id)
  const group=groups.get('windows/'+id)
  const issues=[...group?.issues??[]]
  const line=group?.rows.length===1?group.rows[0]:null
  const expected=(line?.period.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g)||[]).map(t=>t.padStart(5,'0')).sort().join(',')
  if(!group?.rows.length)issues.push('T01 缺行')
  else if(!expected)issues.push('T01 时间缺失或重名')
  else if(!matchesPeriod(id,line.period,expected))issues.push('T01 周期或时刻未核实')
  const ledgerVerified=issues.length===0
  if(!unique)issues.push('缺失或重名')
  if(!['Asia/Shanghai','China Standard Time','UTC+08:00'].includes(r.timezone))issues.push('时区需核对')
  if(r.daily!==true)issues.push('触发器不是每日')
  if(r.time!==expected)issues.push('计划需核对')
  const verified=unique&&ledgerVerified&&verifiedAction(id,r,desk)
  if(!verified)issues.push('完整入口或参数需核对')
  if(r.state==='Disabled')issues.push('已停用')
  const proof=verified?createHash('sha256').update(JSON.stringify([id,r.id,r.managed,r.taskPath,r.name,r.endpoint,r.count,r.exe,r.cwd,r.args,r.daily,r.time,r.timezone,r.definition])).digest('hex'):null
  return {id,name,taskPath:r.taskPath,taskPaths:a.map(x=>x.taskPath),endpoint:'windows',proof,definition:r.definition,matches:a.length&&!unique?2:a.length,verified,expected,timezone:r.timezone,host:"Windows",mode,time:r.time,next:r.next,last:r.last,exit:r.exit,state:r.state,issues,source:file}
 })
 return deployments(rows,known)
}
// 仅在同一 PowerShell 调用中复核固定入口并操作该对象。不能据盘点行控制同名任务。
const taskSignature="function Get-KeeperStamp($t){$json=ConvertTo-Json -Depth 8 -Compress -InputObject @($t.TaskPath,$t.TaskName,$t.Description,$t.Actions,$t.Triggers,[TimeZoneInfo]::Local.Id);$h=[Security.Cryptography.SHA256]::Create();try{[BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($json))).Replace('-','')}finally{$h.Dispose()}};"
function controlScript(r,verb,system){
 check(!system||/^[A-F0-9]{64}(?![\s\S])/.test(r.definition),'缺实际计划摘要')
 const stamp=system?r.definition:'SIMULATION'
 return taskSignature+"$all=@(Get-ScheduledTask -ErrorAction Stop|Where-Object {$_.TaskName -eq '"+r.name+"' -or $_.Description -ceq 'keeper:windows:"+r.id+"'});$t=$all[0];if($all.Count -ne 1 -or $t.TaskPath -cne '\\' -or $t.TaskName -cne '"+r.name+"' -or [string]$t.State -cne '"+r.state+"' -or (Get-KeeperStamp $t) -cne '"+stamp+"'){throw 'task changed'};"+verb+"-ScheduledTask -InputObject $t -ErrorAction Stop|Out-Null"
}
export function status(){
 const names=Object.values(tasks).map(([n])=>"'"+n+"'").join(',')
 const rows=JSON.parse(ps(taskSignature+"$r=@(Get-ScheduledTask -ErrorAction Stop|Where-Object {($_.TaskPath -eq '\\' -and $_.TaskName -in @("+names+")) -or $_.Description -cmatch '^keeper:windows:[a-z][a-z0-9_-]{0,39}\\z'}|ForEach-Object {$managed=$_.Description -cmatch '^keeper:windows:([a-z][a-z0-9_-]{0,39})\\z';$key=$null;if($managed){$key=$Matches[1]};$i=$_|Get-ScheduledTaskInfo; [pscustomobject]@{managed=$managed;id=$key;invalidMarker=(!$managed -and $_.Description -match '^keeper:');taskPath=$_.TaskPath;definition=(Get-KeeperStamp $_);endpoint='windows';name=$_.TaskName;timezone=[TimeZoneInfo]::Local.Id;count=$_.Actions.Count;exe=$_.Actions[0].Execute;cwd=$_.Actions[0].WorkingDirectory;daily=($_.Triggers.Count -gt 0 -and @($_.Triggers|Where-Object {$_.DaysInterval -ne 1}).Count -eq 0);state=[string]$_.State;args=$_.Actions.Arguments -join ' ';time=(($_.Triggers|ForEach-Object {([datetime]$_.StartBoundary).ToString('HH:mm')}|Sort-Object)-join ',');last=if($i.LastRunTime -and $i.LastRunTime.Year -gt 2000){$i.LastRunTime.ToString('s')}else{$null};next=if($i.NextRunTime -and $i.NextRunTime.Year -gt 2000){$i.NextRunTime.ToString('s')}else{$null};exit=if($i.LastRunTime -and $i.LastRunTime.Year -gt 2000){$i.LastTaskResult}else{$null}}});ConvertTo-Json -InputObject $r -Compress"))
 const list=audit(rows,ledgerInfo(desktop,true)?readLedger(desktop).toString():'')
 const receipts=taskRoot(desktop)?path.join(taskRoot(desktop),'state/runs.jsonl'):path.join(process.env.LOCALAPPDATA||desktop,'WorkRecords/runs.jsonl')
 if(fs.existsSync(receipts)){
  const hist=(taskRoot(desktop)?ordinary(receipts).toString():fs.readFileSync(receipts,'utf8')).trim().split(/\r?\n/).reverse()
  for(const r of list.slice(0,2)){
   for(const line of hist){
    let x;try{x=JSON.parse(line)}catch{continue}
    if((x.stage||x.mode)!==r.id)continue
    r.receipt={at:x.at,status:x.status,reason:x.reason||x.tmcFailures};break
   }
  }
 }
 return list
}
export function note(file,row,action){
 check(row&&Object.hasOwn(tasks,row.id)&&!row.issues.length,'未核实，保留 T01')
 const desk=file===ledgerPath(desktop)?desktop:path.resolve(file,'../../..')
 check(file===ledgerPath(desk),'T01 路径不符')
 const text=readLedger(desk).toString()
 const next=withNote(text,row,action)
 uniqueLine(text,row.id,row.name)
 if(text!==next)replaceLedger(desk,text,next)
}
function withNote(text,row,action){
 const entry='- '+new Date(Date.now()+28800000).toISOString().slice(0,10)+' '+row.name+' '+action+' '+row.time+' '+row.state
 return !action.startsWith('同步已核实的计划')&&text.split(/\r?\n/).includes(entry)?text:text+'\n'+entry+'\n'
}
export function retime(text,name,oldTime,newTime){
 const lines=text.split('\n')
 const id=Object.keys(tasks).find(k=>tasks[k][0]===name)??jobs.find(j=>j[0]===name)?.[2]??'legacy'
 const idx=uniqueLine(text,id,name).index
 const cols=lines[idx].split('|')
 for(const [i,old] of oldTime.split(',').entries()){
  check(cols[2].includes(old),'T01 计划不同')
  cols[2]=cols[2].replace(old,'__TIME'+i+'__')
 }
 newTime.split(',').forEach((t,i)=>{cols[2]=cols[2].replace('__TIME'+i+'__',t)})
 lines[idx]=cols.join('|')
 return lines.join('\n')
}
// 同一 Windows 用户的同名注册任务共享在途请求。两个正式入口持久化到同一路径。
const requestRoots=new Map()
function requestRun(desk,id,first,row,send){
 const fallback=taskRoot(desk)?path.join(taskRoot(desk),'state/requests'):path.join(path.basename(desk)==='工作区与记忆管家'?path.dirname(desk):desk,'注意事项/全局规则管理/state/task-requests')
 const previous=requestRoots.get(id)
 const dir=taskRoot(desk)?checked(fallback):previous&&fs.existsSync(previous)?previous:fallback
 if(previous&&previous!==dir&&fs.existsSync(path.join(previous,id+'.json')))check(false,'原根仍有请求待核')
 fs.mkdirSync(dir,{recursive:true})
 requestRoots.set(id,dir)
 const file=path.join(dir,id+'.json'),lock=file+'.lock'
 fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
 try{
  const current=row()
  check(current?.verified&&current.state==='Ready'&&!current.issues.length&&current.last===first.last&&current.time===first.time,'任务状态变化')
  if(fs.existsSync(file)){
   const prior=JSON.parse(ordinary(file))
   const last=Date.parse(current.last)
   check(Number.isFinite(last)&&last>Math.max(Date.parse(prior.at),prior.last?Date.parse(prior.last):0)&&last<=Date.now(),'已有请求，未核实新运行记录')
  }
  row()
  const tmp=file+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify({last:current.last||null,at:new Date().toISOString()}),{flag:'wx',mode:0o600})
  try{row()}catch(error){
   // 不认领外部文件，原请求和暂存件均保留供复核。
   throw Error('请求状态已改变，保留暂存件待核 '+error.message)
  }
  fs.renameSync(tmp,file)
  send()
 }finally{fs.unlinkSync(lock)}
}
export function manage(id,action,confirm,read=status,execute=ps,desk=desktop){
 check(confirm===true&&Object.hasOwn(tasks,id)&&['run','enable','disable','sync'].includes(action),'需要明确指令')
 if(action!=='sync')check((!taskRoot(desk)||!fs.existsSync(path.join(taskRoot(desk),'待重接')))&&id!=='summary','须独立核验接入，禁止重放或自动启用')
 const name=tasks[id][0]
 const row=()=>{
  const list=read(),all=list.filter(x=>x.id===id)
  if(ledgerInfo(desk,true))uniqueLine(readLedger(desk).toString(),id,name)
  const a=all[0]
  check(all.length===1&&a.taskPath==='\\'&&a.name===name&&a.endpoint==='windows'&&
   a.host==='Windows'&&a.matches===1&&a.verified&&!a.observed&&a.proof,'未核实完整入口或状态')
  return {...a,issues:[...a.issues]}
 }
 const r=row()
 let effect=''
 const checkedAfter=fn=>{
  try{return fn()}catch(e){
   if(!effect)throw e
   throw Error(effect+'，保留现状待核，禁止自动重试。'+e.message)
  }
 }
 const recheck=()=>{
  const c=row()
  check(c.proof===r.proof&&c.state===r.state&&c.last===r.last&&c.expected===r.expected&&
   c.time===r.time&&JSON.stringify(c.issues)===JSON.stringify(r.issues),'任务状态变化')
  return c
 }
 recheck()
 if(action==='sync'&&r.issues.includes('计划需核对')){
  const old=r.expected
  check(r.issues.every(x=>x==='计划需核对')&&r.time.split(',').length===old.split(',').length&&r.time.split(',').every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)),'计划需人工核实')
  const original=readLedger(desk).toString(),next=retime(original,name,old,r.time)
  const current=recheck()
  check(current?.time===r.time&&current.state===r.state&&current.issues.length===1&&current.issues[0]==='计划需核对'&&readLedger(desk).toString()===original,'计划或 T01 已变化')
  const archive=taskRoot(desk)?checked(path.join(taskRoot(desk),'history')):path.join(desk,'工作积累/skill-backups')
  recheck()
  fs.mkdirSync(archive,{recursive:true})
  recheck()
  fs.writeFileSync(path.join(archive,'T01-'+Date.now()+'-'+randomUUID()+'.md'),original,{flag:'wx'})
  effect='原文已归档'
  return checkedAfter(()=>{
   recheck()
   replaceLedger(desk,original,withNote(next,r,'同步已核实的计划，原时间 '+old))
   effect='清单已写入'
   return row()
  })
 }
 check(r.issues.every(x=>x==='已停用')&&r.state!=='Running','重复或定义不一致')
 if(action==='sync')return r
 check(r.verified&&['Ready','Disabled'].includes(r.state),'未核实完整入口或状态')
 if(action==='run')check(r.state==='Ready','任务未就绪')
 const verb={run:'Start',enable:'Enable',disable:'Disable'}[action]
 const send=()=>{
  recheck()
  const code=controlScript(r,verb,execute===ps)
  effect='系统请求可能已提交'
  return checkedAfter(()=>execute(code))
 }
 if(action==='run')requestRun(desk,id,r,recheck,send)
 else send()
 return checkedAfter(()=>{
  const after=row()
  if(action==='run')return '已请求启动，完成情况以回执为准'
  check(after.proof===r.proof&&after.state===(action==='disable'?'Disabled':'Ready'),'状态未核实')
  const fresh=row()
  check(fresh.proof===after.proof&&fresh.state===after.state&&!fresh.issues.some(i=>i!=='已停用'),'状态已变化，保留清单')
  note(ledgerPath(desk),{...after,issues:after.issues.filter(x=>x!=='已停用')},action)
  return after
 })
}
export async function report(evidence={}){
 const root=taskRoot(desktop)
 if(root){
  const {windows,taskReport}=await import('./bundle.mjs')
  const local=windows(),out=taskReport(root,local,evidence)
  const current=schedule(local||[],evidence)
  for(const r of out.list)r.actual=current.find(d=>d.id===r.id&&d.host===r.host)
  return out
 }
 const {windows,taskReport}=await import('./bundle.mjs')
 const local=windows(),list=(local||[]).map(r=>({...r,checked:new Date().toISOString()}))
 const calendar=path.join(desktop,work,'calendar.mjs')
 if(list.length&&!taskRoot(desktop)&&fs.existsSync(calendar)){
  const {pathToFileURL}=await import('node:url')
  const {lastWorkday,shift}=await import(pathToFileURL(calendar))
  const now=new Date(Date.now()+28800000).toISOString()
  for(let i=0;i<15;i++){
   const day=shift(now.slice(0,10),i)
   if(lastWorkday(day)===day&&day+'T18:00:00'>now){list[1].nextReport=day+' 18:00';break}
  }
 }
 const data=taskReport(path.join(desktop,work),local,evidence,true)
 const known=schedule(list,evidence)
 const union=data.list.map(row=>{
  const match=known.find(k=>k.id===row.id&&k.host===row.host)
  return {...match,...row,actual:match}
 })
 return {...data,list:union,briefing:'08:30 由 Codex 管理，另核自动化状态',server:'服务器登记以 crontab -l 为准，不在 Windows 注册'}
}
const external={
 briefing:['Codex 自动化','Asia/Shanghai','每天 08:30','automations.peek 日程、启用、最近及下次执行'],
 slim:['服务器 cron','UTC','0 16 * * *','crontab -l 与瘦身日志'],
 compact:['服务器 cron','UTC','10 16 * * *','crontab -l 与每日截断记录'],
 biweekly:['服务器 cron','UTC','10 16 * * 6','crontab -l、codex.json 锚点与 codex.log']
}
export function schedule(windows,evidence={}){
 return jobs.map(([name,when,id,source,dependencies])=>{
  const def=external[id],row=windows.find(x=>x.id===id&&(!x.host||x.host==='Windows'))
  const [host,timezone,time,basis]=def||['Windows','Asia/Shanghai',row?.time,'Get-ScheduledTask、Get-ScheduledTaskInfo 和本地回执']
  const input=evidence[id]
  const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x))
  const trusted=input&&date(input.checked)&&Date.parse(input.checked)<=Date.now()&&Date.now()-Date.parse(input.checked)<86400000&&
    input.timezone===timezone&&input.time===time&&input.host===host&&input.source===source&&
    date(input.last)&&date(input.next)&&Date.parse(input.last)<=Date.parse(input.checked)&&Date.parse(input.next)>Date.now()
  const fact=def?trusted?{
   checked:input.checked,state:typeof input.state==='string'&&/^[\p{L} -]{1,24}$/u.test(input.state)?input.state:null,
   last:date(input.last)?input.last:null,next:date(input.next)?input.next:null,exit:Number.isInteger(input.exit)?input.exit:null
  }:null:row
  const {state,last,next,exit,issues,checked,receipt}=fact||{}
  const gaps=def?[]:[...(issues||[])]
  if(def&&input&&!trusted)gaps.push('运行端、核验时间或计划不符')
  if(!state)gaps.push('无运行端回执，待核')
  if(!last)gaps.push('末次运行待核')
  if(!next)gaps.push('下次运行待核')
  if(exit==null)gaps.push('末次结果待核')
  return {id,taskScope:taskClass(id),name:row?.name||name,host,timezone:fact?.timezone||timezone,time:fact?.time||time,source,dependencies,basis,
   definition:def?when:'每天 '+(time||'待核'),checked:checked||null,state:state||'待核',last:last||null,next:next||null,exit:exit??null,
   receipt:receipt?{at:receipt.at,status:receipt.status}:undefined,issues:gaps}
 })
}
