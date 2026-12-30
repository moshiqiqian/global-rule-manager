import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'

test('登记时间按 T01 与独立计划复核，请求后丢失回执不重发',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'plans-'))
 const real=cp.execFileSync
 const old={...process.env}
 process.env.USERPROFILE=process.env.HOME=home
 process.env.LOCALAPPDATA=path.join(home,'local')
 t.after(()=>{cp.execFileSync=real;syncBuiltinESMExports();process.env=old})
 const {desktop,center,work}=await import('../../scripts/transfer/snapshot.mjs')
 assert.equal(desktop,path.join(home,'Desktop'))
 const dir=path.join(desktop,work),ledger=path.join(desktop,'注意事项/通用/定时任务清单.md')
 const schedule=path.join(center,'state/transfer/tasks/schedule.json')
 const alias=path.join(desktop,'本地资料库/工作区与记忆管家/自动任务/定时任务清单.md')
 for(const d of [dir,alias,ledger,schedule])fs.mkdirSync(d===dir?dir:path.dirname(d),{recursive:true})
 for(const file of ['run','calendar','core','fixes','ledger','narrative','quotes','render','tmc'])
  fs.writeFileSync(path.join(dir,file+(file==='tmc'?'.py':'.mjs')),'// fixture')
 const {register}=await import('../../scripts/automation/register.mjs')
 const name='工作记录-每日21点更新',line=time=>'| '+name+' | 每天 '+time+' | daily | windows |\n人工工单'
 fs.writeFileSync(ledger,line('21:00'))
 fs.linkSync(ledger,alias)
 let registered,calls,reads,flip,offline
 cp.execFileSync=(exe,args)=>{
  assert.equal(exe,'powershell.exe')
  const script=Buffer.from(args.at(-1),'base64').toString('utf16le')
  if(script.includes('Register-ScheduledTask ')){
   calls++
   registered=script.match(/-At '([^']+)'/)[1]
   return ''
  }
  assert.match(script,/Get-ScheduledTaskInfo/)
  if(++reads===flip)fs.writeFileSync(alias,line('22:00'))
  if(offline&&registered)throw Error('EIO')
  return JSON.stringify(registered?[{name,taskPath:'\\',managed:false,endpoint:'windows',time:registered,state:'Ready',count:1,
   exe:process.execPath,cwd:dir,args:'"'+path.join(dir,'run.mjs')+'" daily',daily:true,timezone:'Asia/Shanghai'}]:[])
 }
 syncBuiltinESMExports()
 const request=()=>register('daily',true,true)
 const start=(text,when,change,extra={})=>{
  registered=null;calls=reads=0;flip=change
  fs.writeFileSync(ledger,text)
  if(when)fs.writeFileSync(schedule,JSON.stringify([{id:'daily',time:when,timezone:'Asia/Shanghai',issues:[],...extra}]))
 }
 for(const [text,time,at,extra] of [[line('22:00')],[line('未定')],[line('21:00')+'\n'+line('21:00')],
  ...[1,2,3].map(i=>[line('21:00'),null,i]),[line('21:00'),'22:00'],[line('21:00'),'21:00',0,{endpoint:'cron'}],
  [line('21:00'),'21:00',0,{timezone:'UTC'}],[line('21:00'),'21:00',0,{period:'weekly'}],[line('21:00'),'21:00,22:00'],[line('21:00'),'21:00',0,{revoked:true}],[line('21:00'),'21:00',0,{enabled:false}],
  [line('21:00'),'21:00',0,{issues:{}}],[line('21:00').replace('每天','每周'),'21:00']]){
  start(text,time,at,extra);assert.throws(request);assert.equal(calls,0)
  assert.equal(fs.readFileSync(alias,'utf8'),at?line('22:00'):text)
 }
 fs.renameSync(schedule,schedule+'.old')
 for(const when of ['21:00','22:00']){
  start(line(when),when==='22:00'?when:null)
  assert.equal(request().time,when)
  assert.ok(request().skip)
  assert.equal(calls,1)
  assert.match(fs.readFileSync(alias,'utf8'),/人工工单/)
 }
 start(line('22:00'),'22:00')
 offline=true;assert.throws(request,/已请求待核/);offline=false
 assert.throws(request,/已请求待核/);assert.equal(calls,1)
})
