import {randomUUID} from 'node:crypto'
import {scheduledArgs,taskSpec} from './windows-schedule.mjs'
import {jobs} from './catalog.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {ledgerPath,ledgerInfo,readLedger,replaceLedger} from './ledger.mjs'
import {desktop,work,check} from '../transfer/snapshot.mjs'
export const tasks={
 daily:['工作记录-每日21点更新','21:00','run.mjs','daily'],
 weekly:['工作记录-最后工作日18点周报','18:00','run.mjs','weekly'],
 memory:['全局规则管理-每日零点记忆巩固','00:00','daily-memory.mjs',''],
 thesis:['ThesisReminder','08:30,12:00,20:00','reminder.py','']
}
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;"+code,'utf16le').toString('base64')],{encoding:'utf8'}).trim()
export function verifiedAction(id,r,desk=desktop){
 const spec=taskSpec(),mail=id==='thesis',mem=id==='memory'
 const entry=mem?path.join(desk,'工作积累/skill/global-rule-manager/scripts/daily-memory.mjs'):
  mail?path.basename(desk)==='工作区与记忆管家'?path.join(desk,'任务/毕设提醒/reminder.py'):(process.env.KEEPER_REMINDER||path.join(desk,'本地资料库/工作区与记忆管家/自动任务/运行端快照/reminder.py')):
  path.join(desk,work,'run.mjs')
 const same=(a,b)=>typeof a==='string'&&path.isAbsolute(a)&&path.relative(b,a)===''
 if(!same(r.cwd,path.dirname(entry))&&!(mem&&same(r.cwd,path.dirname(path.dirname(entry)))))return false
 if(r.count!==undefined&&r.count!==1)return false
 if(mail)return path.isAbsolute(entry)&&path.basename(entry)==='reminder.py'&&
  !!process.env.KEEPER_PYTHONW&&path.isAbsolute(process.env.KEEPER_PYTHONW)&&same(r.exe,process.env.KEEPER_PYTHONW)&&r.args==='-B "'+entry+'"'
 if(same(r.exe,spec.executable))return r.args===scheduledArgs(entry,id)
 if(!same(r.exe,process.execPath))return false
 const mode=mem?'':' '+id
 return ['"'+entry+'"',...(!/\s/.test(entry)?[entry]:[])].some(arg=>[arg+mode,'--no-warnings '+arg+mode].includes(r.args))
}
export function audit(rows,text,desk=desktop){
 return Object.entries(tasks).map(([id,[name,time,file,mode]])=>{
  const a=rows.filter(r=>r.name===name),r=a[0]||{}
  const lines=text.split(/\r?\n/).filter(l=>l.startsWith('|')&&l.split('|')[1]?.trim()===name)
  const line=lines[0]
  const expected=(line?.split('|')[2]?.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g)||[]).map(t=>t.padStart(5,'0')).sort().join(',')
  const issues=[]
  if(!line)issues.push('T01 缺行')
  else if(!expected||lines.length!==1)issues.push('T01 时间缺失或重名')
  if(a.length!==1)issues.push('缺失或重名')
  if(!['Asia/Shanghai','China Standard Time','UTC+08:00'].includes(r.timezone))issues.push('时区需核对')
  if(r.daily!==true)issues.push('触发器不是每日')
  if(r.time!==expected)issues.push('计划需核对')
  const verified=verifiedAction(id,r,desk)
  if(!verified)issues.push('完整入口或参数需核对')
  if(r.state==='Disabled')issues.push('已停用')
  return {id,name,verified,expected,timezone:r.timezone,host:"Windows",mode,time:r.time,next:r.next,last:r.last,exit:r.exit,state:r.state,issues,source:file}
 })
}
export function status(){
 const names=Object.values(tasks).map(([n])=>"'"+n+"'").join(',')
 const rows=JSON.parse(ps("$r=@(Get-ScheduledTask -TaskPath '\\'|Where-Object {$_.TaskName -in @("+names+")}|ForEach-Object {$i=$_|Get-ScheduledTaskInfo; [pscustomobject]@{name=$_.TaskName;timezone=[TimeZoneInfo]::Local.Id;count=$_.Actions.Count;exe=$_.Actions[0].Execute;cwd=$_.Actions[0].WorkingDirectory;daily=($_.Triggers.Count -gt 0 -and @($_.Triggers|Where-Object {$_.DaysInterval -ne 1}).Count -eq 0);state=[string]$_.State;args=$_.Actions.Arguments -join ' ';time=(($_.Triggers|ForEach-Object {([datetime]$_.StartBoundary).ToString('HH:mm')}|Sort-Object)-join ',');last=if($i.LastRunTime -and $i.LastRunTime.Year -gt 2000){$i.LastRunTime.ToString('s')};next=if($i.NextRunTime -and $i.NextRunTime.Year -gt 2000){$i.NextRunTime.ToString('s')};exit=if($i.LastRunTime -and $i.LastRunTime.Year -gt 2000){$i.LastTaskResult}}});ConvertTo-Json -InputObject $r -Compress"))
 const list=audit(rows,ledgerInfo(desktop,true)?readLedger(desktop).toString():'')
 const receipts=path.join(process.env.LOCALAPPDATA,'WorkRecords/runs.jsonl')
 if(fs.existsSync(receipts)){
  const hist=fs.readFileSync(receipts,'utf8').trim().split(/\r?\n/).reverse()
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
 const desk=path.resolve(file,'../../..')
 check(file===ledgerPath(desk),'T01 路径不符')
 const text=readLedger(desk).toString()
 const next=withNote(text,row,action)
 if(text!==next)replaceLedger(desk,text,next)
}
function withNote(text,row,action){
 const entry='- '+new Date(Date.now()+28800000).toISOString().slice(0,10)+' '+row.name+' '+action+' '+row.time+' '+row.state
 return !action.startsWith('同步已核实的计划')&&text.split(/\r?\n/).includes(entry)?text:text+'\n'+entry+'\n'
}
export function retime(text,name,oldTime,newTime){
 const lines=text.split('\n')
 const idx=lines.findIndex(l=>l.startsWith('|')&&l.split('|')[1]?.trim()===name)
 check(idx>=0,'T01 缺行')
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
 const fallback=path.join(path.basename(desk)==='工作区与记忆管家'?path.dirname(desk):desk,'注意事项/全局规则管理/state/task-requests')
 const previous=requestRoots.get(id)
 const dir=previous&&fs.existsSync(previous)?previous:fallback
 fs.mkdirSync(dir,{recursive:true})
 requestRoots.set(id,dir)
 const file=path.join(dir,id+'.json'),lock=file+'.lock'
 fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
 try{
  const current=row()
  check(current?.verified&&current.state==='Ready'&&!current.issues.length&&current.last===first.last&&current.time===first.time,'任务状态变化')
  if(fs.existsSync(file)){
   const prior=JSON.parse(fs.readFileSync(file))
   const last=Date.parse(current.last)
   check(Number.isFinite(last)&&last>Math.max(Date.parse(prior.at),prior.last?Date.parse(prior.last):0)&&last<=Date.now(),'已有请求，未核实新运行记录')
  }
  const tmp=file+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify({last:current.last||null,at:new Date().toISOString()}),{flag:'wx',mode:0o600})
  fs.renameSync(tmp,file)
  send()
 }finally{fs.unlinkSync(lock)}
}
export function manage(id,action,confirm,read=status,execute=ps,desk=desktop){
 check(confirm===true&&Object.hasOwn(tasks,id)&&['run','enable','disable','sync'].includes(action),'需要明确指令')
 const row=()=>read().find(r=>r.id===id)
 const r=row(),name=tasks[id][0]
 if(action==='sync'&&r.issues.includes('计划需核对')){
  const old=r.expected
  check(r.issues.every(x=>x==='计划需核对')&&r.time.split(',').length===old.split(',').length&&r.time.split(',').every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)),'计划需人工核实')
  const original=readLedger(desk).toString(),next=retime(original,name,old,r.time)
  const current=row()
  check(current?.time===r.time&&current.state===r.state&&current.issues.length===1&&current.issues[0]==='计划需核对'&&readLedger(desk).toString()===original,'计划或 T01 已变化')
  fs.mkdirSync(path.join(desk,'工作积累/skill-backups'),{recursive:true})
  fs.writeFileSync(path.join(desk,'工作积累/skill-backups','T01-'+Date.now()+'-'+randomUUID()+'.md'),original,{flag:'wx'})
  replaceLedger(desk,original,withNote(next,r,'同步已核实的计划，原时间 '+old))
  return row()
 }
 check(r.issues.every(x=>x==='已停用')&&r.state!=='Running','重复或定义不一致')
 if(action==='sync')return r
 check(r.verified&&['Ready','Disabled'].includes(r.state),'未核实完整入口或状态')
 if(action==='run')check(r.state==='Ready','任务未就绪')
 const verb={run:'Start',enable:'Enable',disable:'Disable'}[action]
 const send=()=>execute(verb+"-ScheduledTask -TaskPath '\\' -TaskName '"+name+"'|Out-Null")
 if(action==='run')requestRun(desk,id,r,row,send)
 else send()
 if(action==='run')return '已请求启动，完成情况以回执为准'
 const after=row()
 check((after.state==='Disabled')===(action==='disable'),'状态未核实')
 note(ledgerPath(desk),{...after,issues:after.issues.filter(x=>x!=='已停用')},action)
 return after
}
export async function report(evidence={}){
 const list=status().map(r=>({...r,checked:new Date().toISOString()}))
 const calendar=path.join(desktop,work,'calendar.mjs')
 if(fs.existsSync(calendar)){
  const {pathToFileURL}=await import('node:url')
  const {lastWorkday,shift}=await import(pathToFileURL(calendar))
  const now=new Date(Date.now()+28800000).toISOString()
  for(let i=0;i<15;i++){
   const day=shift(now.slice(0,10),i)
   if(lastWorkday(day)===day&&day+'T18:00:00'>now){list[1].nextReport=day+' 18:00';break}
  }
 }
 return {list:schedule(list,evidence),briefing:'08:30 由 Codex 管理，另核自动化状态',server:'服务器登记以 crontab -l 为准，不在 Windows 注册'}
}
const external={
 briefing:['Codex 自动化','Asia/Shanghai','每天 08:30','automations.peek 日程、启用、最近及下次执行'],
 slim:['服务器 cron','UTC','0 16 * * *','crontab -l 与瘦身日志'],
 compact:['服务器 cron','UTC','10 16 * * *','crontab -l 与每日截断记录'],
 biweekly:['服务器 cron','UTC','10 16 * * 6','crontab -l、codex.json 锚点与 codex.log']
}
export function schedule(windows,evidence={}){
 return jobs.map(([name,when,id,source,dependencies])=>{
  const def=external[id],row=windows.find(x=>x.id===id)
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
  return {id,name:row?.name||name,host,timezone:fact?.timezone||timezone,time:fact?.time||time,source,dependencies,basis,
   definition:def?when:'每天 '+(time||'待核'),checked:checked||null,state:state||'待核',last:last||null,next:next||null,exit:exit??null,
   receipt:receipt?{at:receipt.at,status:receipt.status}:undefined,issues:gaps}
 })
}
